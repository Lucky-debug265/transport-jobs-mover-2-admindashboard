"""Auth endpoints: register, verify email, login, Google session, admin login, password reset.

Extracted from the server.py monolith; paths unchanged (prefix /api)."""
from routers.common import *  # noqa: F401,F403

router = APIRouter(prefix="/api")

# ============== AUTH ENDPOINTS ==============
@router.post("/auth/register")
@limiter.limit("3/minute")
async def register(request: Request, data: UserRegister):
    if not data.terms_accepted:
        raise HTTPException(status_code=400, detail="You must accept the terms and conditions")
    
    email = data.email.strip().lower()
    
    existing = await _find_by_email(email)
    if existing:
        raise HTTPException(status_code=400, detail="Email already registered")
    
    country_data = COUNTRIES_DATA.get(data.country, {"currency": "USD", "symbol": "$"})
    
    # Email verification — every new account gets a 6-digit code that must
    # be confirmed before they can log in. Sent from info@wheelymovers.org.
    import random
    verification_code = f"{random.randint(0, 999999):06d}"
    verification_expires = datetime.utcnow() + timedelta(hours=24)
    
    user_doc = {
        "full_name": data.full_name.strip(),
        "surname": data.surname.strip(),
        "email": email,
        "physical_address": data.physical_address,
        "country": data.country,
        "province": data.province,
        "password": get_password_hash(data.password),
        "user_type": data.user_type,
        "terms_accepted": data.terms_accepted,
        "currency": country_data["currency"],
        "currency_symbol": country_data["symbol"],
        "created_at": datetime.utcnow(),
        "is_verified": data.user_type == "user",  # Users are auto-verified, drivers need verification
        "verification_status": "approved" if data.user_type == "user" else "pending",
        # NEW: account-email verification fields (separate from the driver's
        # document verification). Both users AND drivers must verify their
        # email before they can log in.
        "email_verified": False,
        "email_verification_code": verification_code,
        "email_verification_expires_at": verification_expires,
        "email_verification_attempts": 0,
        "profile_photo": None,
        "phone": data.phone,
        "wallet_balance": 0.0,
        "credits": 0.0,
        "is_blocked": False,
        "blocked_until": None,
        "rating": 0.0,
        "total_ratings": 0,
        "notifications": [],
        # Session versioning — incremented by "Log out from all devices" to
        # instantly revoke every outstanding 90-day token for this account.
        "token_version": 0,
    }
    
    if data.user_type == "driver":
        user_doc.update({
            "vehicle_type": None,
            "bus_seats": None,
            "verification_docs": None,
            "available_balance": 0.0,
            "pending_balance": 0.0,
            "total_revenue": 0.0,
            "bank_details": None,
            "fleet_info": None
        })
    
    result = await _user_col(data.user_type).insert_one(user_doc)
    user_doc['id'] = str(result.inserted_id)
    
    # Send verification email FIRST. The full welcome email is sent only
    # after the user confirms their address via POST /auth/verify-email.
    verify_body = f"""
        <p>Hi {data.full_name},</p>
        <p>Welcome to Mover! To finish creating your account, please confirm
        your email address by entering this code in the app:</p>
        <div style="background:#16A34A;color:#FFFFFF;font-size:28px;
                    font-weight:700;letter-spacing:6px;text-align:center;
                    padding:18px;border-radius:8px;margin:20px 0;">
            {verification_code}
        </div>
        <p>This code expires in 24 hours. If you didn't sign up for Mover,
        you can safely ignore this email.</p>
    """
    asyncio.create_task(send_email(
        email,
        "Verify your Mover account",
        email_template("Verify your email", verify_body),
        category="transactional",
    ))
    
    # Do NOT issue an access token yet — the account must be verified first.
    return {
        "message": "Registration successful — please verify your email.",
        "requires_email_verification": True,
        "email": email,
        "user_type": data.user_type,
    }


# ─── Email verification ─────────────────────────────────────────────────
@router.post("/auth/verify-email")
@limiter.limit("10/minute")
async def verify_email(request: Request, data: EmailVerifyRequest):
    """Confirm the 6-digit code emailed to the user at registration.

    On success: flips `email_verified` to True, clears the code, issues a
    fresh auth token, and fires off the post-verification welcome email.
    """
    email = data.email.strip().lower()
    code = (data.code or "").strip()
    user = await _find_by_email(email)
    if not user:
        raise HTTPException(status_code=404, detail="Account not found")
    if user.get("email_verified"):
        # Already verified — idempotent success so the frontend can continue.
        token = await create_user_session_token(user)
        return {"message": "Email already verified", "token": token}
    
    expected = user.get("email_verification_code") or ""
    expires_at = user.get("email_verification_expires_at")
    if not expected:
        raise HTTPException(status_code=400, detail="No verification code on file. Please request a new one.")
    if isinstance(expires_at, datetime) and datetime.utcnow() > expires_at:
        raise HTTPException(status_code=400, detail="Verification code has expired. Please request a new one.")
    
    attempts = int(user.get("email_verification_attempts") or 0)
    if attempts >= 6:
        raise HTTPException(status_code=429, detail="Too many incorrect attempts. Please request a new code.")
    
    if code != expected:
        await _user_col(user["user_type"]).update_one(
            {"_id": user["_id"]},
            {"$inc": {"email_verification_attempts": 1}}
        )
        raise HTTPException(status_code=400, detail="Incorrect verification code")
    
    await _user_col(user["user_type"]).update_one(
        {"_id": user["_id"]},
        {
            "$set": {"email_verified": True, "email_verified_at": datetime.utcnow()},
            "$unset": {
                "email_verification_code": "",
                "email_verification_expires_at": "",
                "email_verification_attempts": "",
            },
        }
    )
    
    # Now (and only now) send the proper welcome email.
    welcome_body = f"""
        <p>Hi {user.get('full_name', '')},</p>
        <p>Your email is verified — welcome to Mover! Your account is ready.</p>
        <p><strong>Account Type:</strong> {'Moving Customer' if user['user_type'] == 'user' else 'Driver'}</p>
        <p><strong>Location:</strong> {user.get('province', '')}, {user.get('country', '')}</p>
        {'<p>As a driver, please complete your verification documents in the app to start receiving jobs.</p>' if user['user_type'] == 'driver' else '<p>You can now start posting jobs and getting quotes from nearby drivers!</p>'}
    """
    asyncio.create_task(send_email(
        email,
        "Welcome to Mover!",
        email_template("Welcome to Mover!", welcome_body),
        category="transactional",
    ))

    # Notify all full-access admins when a new DRIVER verifies their email
    if user['user_type'] == 'driver':
        driver_name = f"{user.get('full_name', '')} {user.get('surname', '')}".strip() or email
        now_str = datetime.utcnow().strftime("%Y-%m-%d %H:%M UTC")
        reg_body = f"""
            <p>A new driver has registered and verified their email address:</p>
            <table style="border-collapse:collapse;width:100%;margin-top:12px;">
              <tr><td style="padding:8px;border:1px solid #e5e7eb;font-weight:600;">Name</td>
                  <td style="padding:8px;border:1px solid #e5e7eb;">{driver_name}</td></tr>
              <tr><td style="padding:8px;border:1px solid #e5e7eb;font-weight:600;">Email</td>
                  <td style="padding:8px;border:1px solid #e5e7eb;">{email}</td></tr>
              <tr><td style="padding:8px;border:1px solid #e5e7eb;font-weight:600;">Location</td>
                  <td style="padding:8px;border:1px solid #e5e7eb;">{user.get('province', '')}, {user.get('country', '')}</td></tr>
              <tr><td style="padding:8px;border:1px solid #e5e7eb;font-weight:600;">Registered At</td>
                  <td style="padding:8px;border:1px solid #e5e7eb;">{now_str}</td></tr>
            </table>
            <p style="margin-top:16px;">They have not yet submitted verification documents. You will receive another email when their documents are ready for review.</p>
        """
        full_access_admins = await db.admins.find(
            {"role": {"$in": ["full_access", "superadmin"]}}
        ).to_list(None)
        for adm in full_access_admins:
            aemail = adm.get("email")
            if aemail:
                asyncio.create_task(send_email(
                    aemail,
                    f"New Driver Registered — {driver_name}",
                    email_template(
                        "New Driver Registered",
                        reg_body,
                        cta_text="View Pending Drivers",
                        cta_url="https://mover-driver-app.emergent.host/pending-drivers",
                    ),
                ))
    
    token = await create_user_session_token(user)
    return {
        "message": "Email verified successfully",
        "token": token,
        "user": {
            "id": str(user['_id']),
            "email": user['email'],
            "full_name": user['full_name'],
            "user_type": user['user_type'],
            "is_verified": user.get('is_verified', False),
            "verification_status": user.get('verification_status', 'pending'),
            "country": user.get('country'),
            "province": user.get('province'),
            "currency": user.get('currency', 'USD'),
            "currency_symbol": user.get('currency_symbol', '$'),
        },
    }


@router.post("/auth/resend-verification")
@limiter.limit("3/minute")
async def resend_verification(request: Request, data: EmailResendRequest):
    """Generate a new verification code and email it. Rate-limited."""
    email = data.email.strip().lower()
    user = await _find_by_email(email)
    if not user:
        # Don't leak whether the email exists.
        return {"message": "If the address exists, a new code has been sent."}
    if user.get("email_verified"):
        return {"message": "This email is already verified."}
    
    import random
    new_code = f"{random.randint(0, 999999):06d}"
    await _user_col(user["user_type"]).update_one(
        {"_id": user["_id"]},
        {"$set": {
            "email_verification_code": new_code,
            "email_verification_expires_at": datetime.utcnow() + timedelta(hours=24),
            "email_verification_attempts": 0,
        }}
    )
    
    body = f"""
        <p>Hi {user.get('full_name', '')},</p>
        <p>Here's a fresh verification code for your Mover account:</p>
        <div style="background:#16A34A;color:#FFFFFF;font-size:28px;
                    font-weight:700;letter-spacing:6px;text-align:center;
                    padding:18px;border-radius:8px;margin:20px 0;">
            {new_code}
        </div>
        <p>Expires in 24 hours.</p>
    """
    asyncio.create_task(send_email(
        email,
        "Your new Mover verification code",
        email_template("Verify your email", body),
        category="transactional",
    ))
    return {"message": "A new code has been sent."}

@router.post("/auth/login")
@limiter.limit("5/minute")
async def login(request: Request, data: UserLogin):
    email = data.email.strip().lower()
    password = data.password.strip()
    
    logger.info(f"Login attempt for email: {email}")
    
    user = await _find_by_email(email)
    if not user:
        # Also check admins collection - redirect hint
        admin = await db.admins.find_one({"email": email})
        if admin:
            raise HTTPException(status_code=401, detail="This is an admin account. Please use the Admin Login page.")
        raise HTTPException(status_code=401, detail="Invalid email or password")
    
    if not verify_password(password, user['password']):
        raise HTTPException(status_code=401, detail="Invalid email or password")
    
    # Block login until the user has confirmed their email address. Existing
    # accounts that pre-date this feature (`email_verified` missing) are
    # treated as verified to avoid locking out everyone retroactively.
    if user.get("email_verified") is False:
        raise HTTPException(
            status_code=403,
            detail={
                "message": "Please verify your email before signing in.",
                "requires_email_verification": True,
                "email": user.get("email"),
            },
        )
    
    if user.get("is_blocked"):
        blocked_until = user.get("blocked_until")
        if blocked_until and datetime.utcnow() < blocked_until:
            raise HTTPException(status_code=403, detail=f"Account blocked until {blocked_until}")
        elif blocked_until and datetime.utcnow() >= blocked_until:
            await _user_col(user["user_type"]).update_one({"_id": user["_id"]}, {"$set": {"is_blocked": False, "blocked_until": None}})
    
    token = await create_user_session_token(user)
    # Increment login_count for the review-prompt cadence (every 5 logins)
    await _user_col(user["user_type"]).update_one(
        {"_id": user["_id"]},
        {"$inc": {"login_count": 1}},
    )
    return {"token": token, "user": build_session_user_payload(user)}


def build_session_user_payload(user: dict) -> dict:
    """User object returned alongside a session token (password + Google login)."""
    # A driver counts as "has uploaded documents" once verification_docs exists
    # and has at least one populated field, OR verification_submitted_at is set.
    vdocs = user.get('verification_docs') or {}
    verification_docs_uploaded = bool(
        user.get('verification_submitted_at') or any((vdocs or {}).values())
    )
    return {
        "id": str(user['_id']),
        "email": user['email'],
        "full_name": user['full_name'],
        "surname": user.get('surname', ''),
        "user_type": user['user_type'],
        "is_verified": user.get('is_verified', False),
        "verification_status": user.get('verification_status', 'pending'),
        "verification_docs_uploaded": verification_docs_uploaded,
        "decline_reason": user.get('decline_reason'),
        "country": user['country'],
        "province": user['province'],
        "currency": user.get('currency', 'USD'),
        "currency_symbol": user.get('currency_symbol', '$'),
        "profile_photo": user.get('profile_photo'),
        "rating": user.get('rating', 0),
        "vehicle_type": user.get('vehicle_type'),
        "bus_seats": user.get('bus_seats')
    }


# ─── Google sign-in (Emergent managed) ──────────────────────────────────
# Flow: the app sends the one-time `session_id` from the Google redirect.
# We exchange it with Emergent exactly once, then either sign in the
# existing account (same 90-day JWT + token_version as password login) or
# hand back a short-lived `signup_ticket` so the app can collect the
# details every Mover account needs (role, country, province, terms).
EMERGENT_SESSION_DATA_URL = "https://demobackend.emergentagent.com/auth/v1/env/oauth/session-data"
GOOGLE_SIGNUP_TICKET_TTL = timedelta(minutes=30)


@router.post("/auth/session")
@limiter.limit("10/minute")
async def google_session(request: Request, data: GoogleSessionRequest):
    session_id = (data.session_id or "").strip()
    if not session_id:
        raise HTTPException(status_code=401, detail="Missing session")
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.get(EMERGENT_SESSION_DATA_URL, headers={"X-Session-ID": session_id})
    except httpx.HTTPError as e:
        logger.warning(f"Google session exchange failed: {e}")
        raise HTTPException(status_code=401, detail="Google sign-in failed. Please try again.")
    if resp.status_code != 200:
        raise HTTPException(status_code=401, detail="Google sign-in expired. Please try again.")

    try:
        profile = resp.json() or {}
    except ValueError:
        raise HTTPException(status_code=401, detail="Google sign-in failed. Please try again.")
    email = (profile.get("email") or "").strip().lower()
    if not email:
        raise HTTPException(status_code=401, detail="Google account has no email address")

    user = await _find_by_email(email)
    if not user:
        if await db.admins.find_one({"email": email}):
            raise HTTPException(status_code=403, detail="Admin accounts must sign in through the admin portal.")
        name = (profile.get("name") or "").strip()
        first, _, rest = name.partition(" ")
        ticket = secrets.token_urlsafe(32)
        now = datetime.utcnow()
        await db.google_pending_signups.insert_one({
            "ticket": ticket,
            "email": email,
            "full_name": first,
            "surname": rest,
            "picture": profile.get("picture"),
            "created_at": now,
            "expires_at": now + GOOGLE_SIGNUP_TICKET_TTL,
        })
        return {
            "requires_profile": True,
            "signup_ticket": ticket,
            "email": email,
            "full_name": first,
            "surname": rest,
            "user_type": data.user_type if data.user_type in ("user", "driver") else None,
        }

    if user.get("is_blocked"):
        blocked_until = user.get("blocked_until")
        if blocked_until and datetime.utcnow() < blocked_until:
            raise HTTPException(status_code=403, detail=f"Account blocked until {blocked_until}")
        elif blocked_until:
            await _user_col(user["user_type"]).update_one({"_id": user["_id"]}, {"$set": {"is_blocked": False, "blocked_until": None}})

    # Google has already confirmed this address, so an account still waiting
    # on its 6-digit code can be marked verified.
    updates: Dict[str, Any] = {"google_linked": True, "last_google_login_at": datetime.utcnow()}
    unset: Dict[str, Any] = {}
    if user.get("email_verified") is False:
        updates.update({"email_verified": True, "email_verified_at": datetime.utcnow()})
        unset = {"email_verification_code": "", "email_verification_expires_at": "", "email_verification_attempts": ""}
    if not user.get("profile_photo") and profile.get("picture"):
        updates["profile_photo"] = profile["picture"]
    op: Dict[str, Any] = {"$set": updates}
    if unset:
        op["$unset"] = unset
    await _user_col(user["user_type"]).update_one({"_id": user["_id"]}, op)
    user.update(updates)
    # Increment login_count for the review-prompt cadence (every 5 logins)
    await _user_col(user["user_type"]).update_one(
        {"_id": user["_id"]},
        {"$inc": {"login_count": 1}},
    )
    token = await create_user_session_token(user)
    return {"token": token, "user": build_session_user_payload(user)}


@router.post("/auth/google/complete")
@limiter.limit("10/minute")
async def google_complete_signup(request: Request, data: GoogleCompleteRequest):
    if data.user_type not in ("user", "driver"):
        raise HTTPException(status_code=400, detail="Please choose user or driver")
    if not data.terms_accepted:
        raise HTTPException(status_code=400, detail="You must accept the terms and conditions")
    if not all(v.strip() for v in (data.full_name, data.surname, data.physical_address, data.country, data.province)):
        raise HTTPException(status_code=400, detail="Please fill in all required fields")

    pending = await db.google_pending_signups.find_one_and_delete({"ticket": data.signup_ticket})
    if not pending or pending["expires_at"] < datetime.utcnow():
        raise HTTPException(status_code=401, detail="Sign-up session expired. Please continue with Google again.")
    email = pending["email"]
    if await _find_by_email(email):
        raise HTTPException(status_code=400, detail="Email already registered. Please sign in instead.")

    country_data = COUNTRIES_DATA.get(data.country, {"currency": "USD", "symbol": "$"})
    now = datetime.utcnow()
    user_doc = {
        "full_name": data.full_name.strip(),
        "surname": data.surname.strip(),
        "email": email,
        "physical_address": data.physical_address.strip(),
        "country": data.country,
        "province": data.province,
        # Random unusable password — Google users can set one via "Forgot password".
        "password": get_password_hash(secrets.token_urlsafe(32)),
        "auth_provider": "google",
        "google_linked": True,
        "user_type": data.user_type,
        "terms_accepted": True,
        "currency": country_data["currency"],
        "currency_symbol": country_data["symbol"],
        "created_at": now,
        "is_verified": data.user_type == "user",
        "verification_status": "approved" if data.user_type == "user" else "pending",
        "email_verified": True,
        "email_verified_at": now,
        "profile_photo": pending.get("picture"),
        "phone": data.phone,
        "wallet_balance": 0.0,
        "credits": 0.0,
        "is_blocked": False,
        "blocked_until": None,
        "rating": 0.0,
        "total_ratings": 0,
        "notifications": [],
        "token_version": 0,
    }
    if data.user_type == "driver":
        user_doc.update({
            "vehicle_type": None,
            "bus_seats": None,
            "verification_docs": None,
            "available_balance": 0.0,
            "pending_balance": 0.0,
            "total_revenue": 0.0,
            "bank_details": None,
            "fleet_info": None
        })
    result = await _user_col(data.user_type).insert_one(user_doc)
    user_doc["_id"] = result.inserted_id

    welcome_body = f"""
        <p>Hi {user_doc['full_name']},</p>
        <p>Welcome to Mover! Your account is ready.</p>
        <p><strong>Account Type:</strong> {'Moving Customer' if data.user_type == 'user' else 'Driver'}</p>
        <p><strong>Location:</strong> {data.province}, {data.country}</p>
        {'<p>As a driver, please complete your verification documents in the app to start receiving jobs.</p>' if data.user_type == 'driver' else '<p>You can now start posting jobs and getting quotes from nearby drivers!</p>'}
    """
    asyncio.create_task(send_email(
        email,
        "Welcome to Mover!",
        email_template("Welcome to Mover!", welcome_body),
        category="transactional",
    ))

    token = await create_user_session_token(user_doc)
    return {"token": token, "user": build_session_user_payload(user_doc)}


@router.post("/auth/logout-everywhere")
async def logout_everywhere(current_user: dict = Depends(get_current_user)):
    """Revoke every outstanding session for the calling user/driver.

    Increments the user's `token_version`; any JWT with a `tv` claim older
    than the new version will be rejected by `get_current_user`. The
    caller's current token also stops working, which is intentional — the
    client is expected to clear local storage and send the user back to
    the login screen immediately after this call succeeds.

    Admins cannot use this endpoint because admin tokens don't carry a
    version claim; admin sessions are 7-day short-lived by design.
    """
    if current_user["user_type"] not in ("user", "driver"):
        raise HTTPException(
            status_code=403,
            detail="Only users and drivers can revoke sessions. Admins should sign out normally.",
        )
    try:
        oid = ObjectId(current_user["user_id"])
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid user id")

    now = datetime.utcnow()
    res = await _user_col(current_user["user_type"]).update_one(
        {"_id": oid},
        {
            "$inc": {"token_version": 1},
            "$set": {"token_version_bumped_at": now},
        },
    )
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Account not found")

    # Audit trail so the user (and support) can see when a global sign-out
    # happened — useful if the user is investigating a suspected hijack.
    try:
        await db.audit_logs.insert_one({
            "actor_id": current_user["user_id"],
            "actor_type": current_user["user_type"],
            "action": "logout_everywhere",
            "entity": "user",
            "entity_id": current_user["user_id"],
            "details": {},
            "created_at": now,
        })
    except Exception:
        pass

    return {
        "message": "All sessions revoked. You'll need to sign in again on every device.",
        "revoked_at": now.isoformat(),
    }


ADMIN_PASSWORD_MAX_AGE = timedelta(days=90)
ADMIN_PASSWORD_WARN_WINDOW = timedelta(days=7)


def _admin_password_age(admin: dict) -> timedelta:
    """Return the age of the admin's current password. Missing timestamp is
    treated as 'just now' so pre-existing accounts get a grace period on
    first observation (we stamp them at login time below)."""
    ts = admin.get("password_last_changed_at")
    if isinstance(ts, datetime):
        return datetime.utcnow() - ts
    # Backfill lazily on next login (in admin_login below) so we don't
    # force-expire everyone the first time the feature ships.
    return timedelta(seconds=0)


@router.post("/auth/admin/login")
@limiter.limit("3/minute")
async def admin_login(request: Request, data: UserLogin):
    email = data.email.strip().lower()
    password = data.password.strip()
    
    email = email.lower().strip()
    logger.info(f"Admin login attempt for email: {email}")
    
    admin = await db.admins.find_one({"email": email})
    
    if not admin or not verify_password(password, admin['password']):
        raise HTTPException(status_code=401, detail="Invalid admin credentials")

    # Lazy back-fill: if the account has no `password_last_changed_at`
    # (pre-feature account), stamp it now so the 90-day clock starts fresh
    # instead of instantly expiring the account.
    if not isinstance(admin.get("password_last_changed_at"), datetime):
        await db.admins.update_one(
            {"_id": admin["_id"]},
            {"$set": {"password_last_changed_at": datetime.utcnow()}},
        )
        admin["password_last_changed_at"] = datetime.utcnow()

    # If the password is older than the max age, force a change before we
    # hand out a full session token. We return a short-lived
    # `password_change_token` scoped to the change endpoint.
    age = _admin_password_age(admin)
    if age >= ADMIN_PASSWORD_MAX_AGE:
        change_token = create_access_token(
            {
                "user_id": str(admin["_id"]),
                "user_type": "admin_pw_change",
                "role": admin.get("role", "support"),
                "scope": "password_change",
            },
            expires_delta=timedelta(minutes=15),
        )
        return {
            "must_change_password": True,
            "reason": "password_expired",
            "password_change_token": change_token,
            "admin": {
                "id": str(admin["_id"]),
                "email": admin["email"],
                "role": admin["role"],
            },
        }

    token = create_access_token({"user_id": str(admin['_id']), "user_type": "admin", "role": admin['role']})
    
    days_until_expiry = max(0, (ADMIN_PASSWORD_MAX_AGE - age).days)
    return {
        "token": token,
        "admin": {
            "id": str(admin['_id']),
            "email": admin['email'],
            "role": admin['role']
        },
        # Non-blocking hint the frontend can render as a banner when the
        # password is nearing expiry.
        "password_expires_in_days": days_until_expiry,
    }


@router.post("/auth/admin/change-password")
async def admin_change_password(data: AdminChangePasswordRequest, credentials: HTTPAuthorizationCredentials = Depends(security)):
    """Change an admin's password. Two flows are supported:
    1. Post-expiry: caller has a `password_change_token` from admin_login,
       does NOT yet have a full session. `admin_id + change_token` in body.
    2. Self-service: caller is already authenticated as admin and passes
       their bearer token in Authorization; body has current+new password.
    Rejects reused passwords and passwords shorter than 10 chars.
    """
    if len(data.new_password) < 10:
        raise HTTPException(status_code=400, detail="Password must be at least 10 characters")
    if data.new_password == data.current_password:
        raise HTTPException(status_code=400, detail="New password must differ from the current password")

    admin: Optional[dict] = None
    # Flow 1 — bring your own change_token (post-expiry).
    if data.change_token:
        for secret in _iter_jwt_verification_secrets():
            try:
                payload = jwt.decode(data.change_token, secret, algorithms=[JWT_ALGORITHM])
                if payload.get("scope") != "password_change":
                    continue
                admin = await db.admins.find_one({"_id": ObjectId(payload["user_id"])})
                if admin:
                    break
            except jwt.InvalidTokenError:
                continue
        if not admin:
            raise HTTPException(status_code=401, detail="Invalid or expired change token")
    else:
        # Flow 2 — regular admin session.
        if not credentials:
            raise HTTPException(status_code=401, detail="Not authenticated")
        current_user = await get_current_user(credentials)
        if current_user["user_type"] != "admin":
            raise HTTPException(status_code=403, detail="Admin access required")
        admin = await db.admins.find_one({"_id": ObjectId(current_user["user_id"])})
        if not admin:
            raise HTTPException(status_code=404, detail="Admin not found")

    if not verify_password(data.current_password, admin["password"]):
        raise HTTPException(status_code=401, detail="Current password is incorrect")

    now = datetime.utcnow()
    await db.admins.update_one(
        {"_id": admin["_id"]},
        {"$set": {
            "password": get_password_hash(data.new_password),
            "password_last_changed_at": now,
        }, "$unset": {"password_warned_at": ""}},
    )
    await db.audit_logs.insert_one({
        "actor_id": str(admin["_id"]),
        "actor_type": "admin",
        "action": "admin_password_changed",
        "entity": "admin",
        "entity_id": str(admin["_id"]),
        "details": {"self_service": data.change_token is None},
        "created_at": now,
    })
    # Notify the admin that the password was changed.
    try:
        asyncio.create_task(send_email(
            admin["email"],
            "Mover Admin — password changed",
            email_template(
                "Password changed",
                f"<p>Hi,</p><p>Your Mover admin password was just changed. "
                f"If this wasn't you, contact the Mover security team immediately.</p>"
                f"<p><em>Time:</em> {now.isoformat()} UTC</p>"
            ),
            category="transactional",
        ))
    except Exception:
        pass

    # Hand back a fresh full session token so the caller doesn't need a
    # second round-trip.
    new_token = create_access_token(
        {"user_id": str(admin["_id"]), "user_type": "admin", "role": admin["role"]},
    )
    return {
        "message": "Password changed successfully",
        "token": new_token,
        "admin": {
            "id": str(admin["_id"]),
            "email": admin["email"],
            "role": admin["role"],
        },
    }


@router.post("/auth/forgot-password")
@limiter.limit("3/15minutes")
async def forgot_password(request: Request, data: ForgotPasswordRequest):
    """Send a 6-digit reset code to user's email."""
    user = await _find_by_email(data.email.lower().strip())
    if not user:
        # Don't reveal if email exists or not for security
        return {"message": "If the email is registered, a reset code has been sent."}
    
    # Generate 6-digit code
    import random
    code = str(random.randint(100000, 999999))
    expires_at = datetime.utcnow() + timedelta(minutes=15)
    
    # Store the reset code
    await db.password_resets.delete_many({"email": data.email.lower().strip()})
    await db.password_resets.insert_one({
        "email": data.email.lower().strip(),
        "code": code,
        "expires_at": expires_at,
        "created_at": datetime.utcnow()
    })
    
    logger.info(f"Password reset code for {data.email}: {code}")
    
    # Try to send email (may fail silently if SMTP not configured)
    asyncio.create_task(send_email(
        data.email,
        "Mover - Password Reset Code",
        f"""
        <h2>Password Reset</h2>
        <p>Your password reset code is:</p>
        <h1 style='color: #16A34A; letter-spacing: 4px;'>{code}</h1>
        <p>This code expires in 15 minutes.</p>
        <p>If you didn't request this, please ignore this email.</p>
        """
    ))
    
    return {"message": "If the email is registered, a reset code has been sent."}

@router.post("/auth/reset-password")
async def reset_password(data: ResetPasswordRequest):
    """Verify reset code and set new password."""
    reset_doc = await db.password_resets.find_one({
        "email": data.email.lower().strip(),
        "code": data.code
    })
    
    if not reset_doc:
        raise HTTPException(status_code=400, detail="Invalid reset code")
    
    if reset_doc["expires_at"] < datetime.utcnow():
        await db.password_resets.delete_one({"_id": reset_doc["_id"]})
        raise HTTPException(status_code=400, detail="Reset code has expired. Please request a new one.")
    
    if len(data.new_password) < 6:
        raise HTTPException(status_code=400, detail="Password must be at least 6 characters")
    
    hashed = bcrypt.hashpw(data.new_password.encode('utf-8'), bcrypt.gensalt())

    _acct = await _find_by_email(data.email.lower().strip())
    if _acct:
        await _user_col(_acct["user_type"]).update_one(
            {"_id": _acct["_id"]},
            {"$set": {"password": hashed.decode('utf-8')}}
        )
    
    # Clean up used code
    await db.password_resets.delete_many({"email": data.email.lower().strip()})
    
    return {"message": "Password has been reset successfully. You can now sign in with your new password."}


# ============== USER ENDPOINTS ==============
