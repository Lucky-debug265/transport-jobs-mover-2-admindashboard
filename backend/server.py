"""Mover API — slim orchestrator.

All shared utilities (db, auth, email, exchange rates, models, etc.) live in
their own modules under /app/backend/.  This file wires everything together,
mounts the APIRouter, and runs the APScheduler background jobs.
"""
from routers.common import *  # noqa: F401,F403
from routers.jobs import _complete_job_internal
from routers.auth import ADMIN_PASSWORD_MAX_AGE, ADMIN_PASSWORD_WARN_WINDOW

# ── App + router ──────────────────────────────────────────────────────────
app = FastAPI(title="Mover API")
app.state.limiter = limiter
app.add_middleware(SlowAPIMiddleware)

# ============== INITIALIZE DEFAULT ADMIN ==============
@app.on_event("startup")
async def create_default_admin():
    existing = await db.admins.find_one({"email": "moverinfo1@gmail.com"})
    if not existing:
        admin_doc = {
            "email": "moverinfo1@gmail.com",
            "password": get_password_hash(os.environ["DEFAULT_ADMIN_PASSWORD"]),
            "role": "full_access",
            "created_at": datetime.utcnow()
        }
        await db.admins.insert_one(admin_doc)
        logger.info("Default admin created")


# ============== PHASE 2: BACKGROUND SCHEDULER ==============
scheduler = AsyncIOScheduler(timezone="UTC")

async def check_not_started_jobs():
    """Every 5 min: flag jobs where pickup_date+pickup_time + 30min < now AND job_started=false."""
    try:
        now = datetime.utcnow()
        threshold = now - timedelta(minutes=30)
        # Find paid jobs not started yet, with pickup_date+pickup_time
        candidates = await db.jobs.find({
            "status": "paid",
            "job_started": {"$ne": True},
            "not_started": {"$ne": True},
        }).to_list(500)
        for job in candidates:
            pickup_date = job.get("pickup_date")
            pickup_time = job.get("pickup_time")
            if not pickup_date or not pickup_time:
                continue
            try:
                pickup_dt = datetime.fromisoformat(f"{pickup_date}T{pickup_time}")
            except Exception:
                continue
            if pickup_dt > threshold:
                continue  # not yet 30 min past pickup
            # Flag and notify driver
            await db.jobs.update_one({"_id": job["_id"]}, {"$set": {"not_started": True, "not_started_at": now}})
            driver_id = job.get("assigned_driver_id")
            if driver_id:
                try:
                    await db.drivers.update_one(
        {"_id": ObjectId(driver_id)},
                        {"$push": {"notifications": {
                            "id": str(uuid.uuid4()),
                            "type": "start_reminder",
                            "message": "Reminder: You have not started a paid job that was scheduled to begin 30+ minutes ago. Please start the job or contact support.",
                            "job_id": str(job["_id"]),
                            "created_at": now.isoformat(),
                            "read": False,
                        }}}
                    )
                except Exception as e:
                    logger.warning(f"Failed to notify driver {driver_id} for not-started: {e}")
            await db.audit_logs.insert_one({
                "actor_id": "system",
                "actor_type": "system",
                "action": "flag_not_started",
                "entity": "job",
                "entity_id": str(job["_id"]),
                "details": {"pickup_dt": pickup_dt.isoformat(), "now": now.isoformat()},
                "created_at": now,
            })
            logger.info(f"Flagged job {job['_id']} as not_started")
    except Exception as e:
        logger.exception(f"check_not_started_jobs failed: {e}")


async def check_auto_complete_jobs():
    """Every 5 min: auto-complete jobs where gps_arrived_at + 3h < now AND status != completed."""
    try:
        now = datetime.utcnow()
        threshold = now - timedelta(hours=3)
        candidates = await db.jobs.find({
            "status": {"$ne": "completed"},
            "gps_arrived_at": {"$lte": threshold, "$exists": True, "$ne": None},
        }).to_list(500)
        for job in candidates:
            job_id = str(job["_id"])
            success = await _complete_job_internal(job_id, source="auto")
            if success:
                # Notify customer to confirm
                try:
                    await db.users.update_one(
                        {"_id": ObjectId(job["user_id"])},
                        {"$push": {"notifications": {
                            "id": str(uuid.uuid4()),
                            "type": "auto_completed",
                            "message": "Your job was auto-completed because the driver arrived 3+ hours ago. Please confirm and rate the move.",
                            "job_id": job_id,
                            "created_at": now.isoformat(),
                            "read": False,
                        }}}
                    )
                except Exception as e:
                    logger.warning(f"Failed to notify user for auto-complete: {e}")
                await db.audit_logs.insert_one({
                    "actor_id": "system",
                    "actor_type": "system",
                    "action": "auto_complete",
                    "entity": "job",
                    "entity_id": job_id,
                    "details": {"gps_arrived_at": job.get("gps_arrived_at").isoformat() if isinstance(job.get("gps_arrived_at"), datetime) else job.get("gps_arrived_at"), "now": now.isoformat()},
                    "created_at": now,
                })
                logger.info(f"Auto-completed job {job_id}")
    except Exception as e:
        logger.exception(f"check_auto_complete_jobs failed: {e}")


# ---------- Notification → email fan-out (every ~1 min) ----------
# Baseline: only notifications created AFTER this timestamp are ever emailed.
# Prevents historical (already-shown) notifications from spamming inboxes on
# first deploy of the feature.
NOTIFICATION_EMAIL_BASELINE = datetime.utcnow()

# Notification types that MUST NOT trigger an email to admins. The user
# explicitly excluded registrations. We keep a small allow-list-of-exclusions
# so future types default to being emailed.
_ADMIN_EMAIL_EXCLUDED_TYPES = {
    "user_registered", "driver_registered", "email_verified", "verification_code",
}

# Cache of notification IDs we've already fanned-out to admins so a delayed
# second sweep doesn't double-email them. Bounded by process lifetime; on
# restart, the baseline moves forward so the cache doesn't need to persist.
_ADMIN_EMAILED_NOTIF_IDS: set[str] = set()


def _friendly_notif_subject(ntype: str, fallback_msg: str) -> str:
    """Map an internal notification `type` to a human-friendly email subject."""
    mapping = {
        "new_job": "New job available",
        "quote_received": "You received a new quote",
        "quote_accepted": "Your quote was accepted",
        "payment_received": "Payment received",
        "payment_success": "Payment confirmed",
        "job_started": "Your job has started",
        "driver_arrived": "Your driver has arrived",
        "job_completed": "Job completed",
        "auto_completed": "Job auto-completed",
        "job_refund": "Refund issued for your job",
        "refund_processed": "Your refund has been processed",
        "credit_issued": "Wallet credit issued",
        "wallet_payment": "Wallet payment",
        "wallet_refund": "Wallet refund",
        "withdrawal": "Withdrawal update",
        "withdrawal_approved": "Withdrawal approved",
        "earning": "Payout released",
        "driver_cancelled": "Driver cancelled — action needed",
        "driver_cancelled_mid_job": "Driver cancelled during job",
        "driver_no_show": "Driver no-show reported",
        "late_report": "Late-driver report filed",
        "start_reminder": "Reminder: your job hasn't started",
        "dispute_opened": "A dispute was opened",
        "verification_approved": "You're verified!",
        "verification_declined": "Verification update",
        "account_blocked": "Account status update",
        "new_message": "New message on Mover",
        "support_message": "New support message",
        "suggestion_response": "Response to your suggestion",
    }
    subject = mapping.get(ntype)
    if subject:
        return f"Mover — {subject}"
    # Fallback: derive from first 6 words of the message
    words = (fallback_msg or "Notification").split()
    short = " ".join(words[:8])
    return f"Mover — {short[:80]}"


def _coerce_dt(value) -> Optional[datetime]:
    """Accept either datetime or ISO string, return a datetime or None."""
    if isinstance(value, datetime):
        return value
    if isinstance(value, str):
        try:
            return datetime.fromisoformat(value.replace("Z", ""))
        except Exception:
            return None
    return None


async def dispatch_pending_notification_emails():
    """Every minute: read fresh in-app notifications and email them out.
    - Users/drivers receive an email per notification pushed to their doc.
    - Full-access admins receive a per-event email for ANY new notification
      whose type is NOT in _ADMIN_EMAIL_EXCLUDED_TYPES.
    - A notification is stamped `emailed=True` ONLY after the user email
      succeeds (send_email retries 3× internally on transient failures).
      This gives at-least-once semantics: if SMTP is temporarily down, the
      next sweep will retry the same notification instead of silently
      dropping it. Admin fan-out is tracked separately in
      _ADMIN_EMAILED_NOTIF_IDS so a partial success (admin ok, user failed)
      doesn't double-email admins on retry.
    - Anything older than NOTIFICATION_EMAIL_BASELINE is skipped and
      marked emailed so we don't scan it forever.
    """
    try:
        # Accounts with at least one un-emailed, in-window notification.
        # Iterate both users and drivers collections.
        _notif_query = {
            "email": {"$exists": True, "$ne": None},
            "notifications": {"$elemMatch": {"emailed": {"$ne": True}}},
        }

        admins_cache: Optional[list] = None  # lazy-load

        for _acct_col in [db.users, db.drivers]:
            async for u in _acct_col.find(_notif_query):
                uid = u["_id"]
                user_email = u.get("email")
                user_name = u.get("full_name") or "there"
                notifications = u.get("notifications", []) or []

                successful_ids: list = []  # user email confirmed sent
                stale_ids: list = []       # pre-baseline — mark to skip future

                for n in notifications:
                    if n.get("emailed") is True:
                        continue
                    nid = n.get("id")
                    created_at = _coerce_dt(n.get("created_at"))
                    if not created_at or created_at < NOTIFICATION_EMAIL_BASELINE:
                        # Pre-baseline — never email, but flag so we don't scan again.
                        if nid:
                            stale_ids.append(nid)
                        continue

                    ntype = n.get("type", "notification")
                    message = n.get("message") or ""
                    subject = _friendly_notif_subject(ntype, message)

                    # --- USER/DRIVER email (blocking so we can gate the flag) ---
                    user_ok = False
                    if user_email:
                        body_html = email_template(
                            subject,
                            (
                                f"<p>Hi {user_name},</p>"
                                f"<p>{message}</p>"
                                f"<p>Open the Mover app to see the full details.</p>"
                            ),
                        )
                        user_ok = await send_email(
                            user_email, subject, body_html, category="transactional",
                        )
                    else:
                        # No email on file — nothing to send. Treat as done so we
                        # don't scan forever.
                        user_ok = True

                    # --- ADMIN fan-out (fire-and-forget, tracked separately) ---
                    if (
                        ntype not in _ADMIN_EMAIL_EXCLUDED_TYPES
                        and nid
                        and nid not in _ADMIN_EMAILED_NOTIF_IDS
                    ):
                        if admins_cache is None:
                            admins_cache = await db.admins.find({
                                "role": {"$in": ["full_access", "superadmin"]},
                            }).to_list(100)
                        if admins_cache:
                            admin_subject = f"[Mover Admin] {subject.replace('Mover — ', '')}"
                            admin_html = email_template(
                                admin_subject,
                                (
                                    f"<p>Hello admin,</p>"
                                    f"<p><strong>Event:</strong> {ntype}</p>"
                                    f"<p><strong>Recipient:</strong> {user_name} &lt;{user_email or 'n/a'}&gt;</p>"
                                    f"<p><strong>Message:</strong> {message}</p>"
                                    f"<p>Open the admin dashboard for the full context.</p>"
                                ),
                            )
                            all_admin_ok = True
                            for admin in admins_cache:
                                aemail = admin.get("email")
                                if not aemail:
                                    continue
                                ok = await send_email(
                                    aemail, admin_subject, admin_html,
                                    category="transactional",
                                )
                                all_admin_ok = all_admin_ok and ok
                            if all_admin_ok:
                                _ADMIN_EMAILED_NOTIF_IDS.add(nid)
                            # If one or more admin recipients fail this sweep,
                            # `nid` is NOT added to the cache. However, once the
                            # user email succeeds (below) the notification will
                            # be flipped `emailed=True` and won't be scanned
                            # again — so partial-admin failures are effectively
                            # a best-effort. If you need strict at-least-once
                            # semantics for admin fan-out, add a dedicated
                            # `admin_emailed` boolean per notification and
                            # widen the outer $elemMatch to include it.

                    if user_ok and nid:
                        successful_ids.append(nid)

                # Single write per user: mark confirmed-delivered + pre-baseline
                # notifications as emailed. Failed sends stay flagged unemailed
                # so the next sweep retries them.
                mark_ids = [i for i in (successful_ids + stale_ids) if i]
                if mark_ids:
                    try:
                        await _acct_col.update_one(
                            {"_id": uid},
                            {"$set": {"notifications.$[el].emailed": True}},
                            array_filters=[{"el.id": {"$in": mark_ids}}],
                        )
                    except Exception as e:
                        logger.warning(f"dispatch_pending_notification_emails: mark-emailed failed for {uid}: {e}")
    except Exception as e:
        logger.exception(f"dispatch_pending_notification_emails failed: {e}")




async def warn_admin_password_expiry():
    """Daily: email admins whose password is within 7 days of expiring.
    Deduped via `password_warned_at` so we don't spam. Reset on password
    change (see admin_change_password $unset)."""
    try:
        now = datetime.utcnow()
        warn_threshold_low = now - (ADMIN_PASSWORD_MAX_AGE - ADMIN_PASSWORD_WARN_WINDOW)
        # Admins whose password_last_changed_at is between (max_age - 7d) and (max_age),
        # i.e. inside the warn window but not yet expired.
        cursor = db.admins.find({
            "password_last_changed_at": {"$lte": warn_threshold_low},
        })
        async for admin in cursor:
            plc = admin.get("password_last_changed_at")
            if not isinstance(plc, datetime):
                continue
            age = now - plc
            if age >= ADMIN_PASSWORD_MAX_AGE:
                continue  # Already expired — login flow forces change; no warn needed.
            last_warn = admin.get("password_warned_at")
            if isinstance(last_warn, datetime) and (now - last_warn) < timedelta(days=1):
                continue  # Warned in the last 24h.
            days_left = (ADMIN_PASSWORD_MAX_AGE - age).days
            asyncio.create_task(send_email(
                admin["email"],
                f"Mover Admin — password expires in {days_left} day(s)",
                email_template(
                    "Password expiring soon",
                    f"<p>Hi admin,</p>"
                    f"<p>Your Mover admin password will expire in "
                    f"<strong>{days_left} day(s)</strong>. "
                    f"Sign in and change it before then to avoid being locked out.</p>"
                    f"<p>You'll be prompted to change it automatically on your next "
                    f"login once it expires — but changing it early is safer.</p>"
                ),
                category="transactional",
            ))
            await db.admins.update_one(
                {"_id": admin["_id"]},
                {"$set": {"password_warned_at": now}},
            )
    except Exception as e:
        logger.exception(f"warn_admin_password_expiry failed: {e}")



async def auto_resolve_stale_support():
    """Every 30 min: auto-resolve active support chats AND open disputes that
    have been idle for more than 2 days (no new messages / no activity).

    Rationale: if neither the user nor the driver has replied for >48h after
    the last admin reply, treat the case as effectively concluded so admins
    aren't left with a graveyard of forgotten threads. A system message is
    posted to the chat for traceability; the linked dispute (if any) is
    cascade-resolved with a clear resolution note.
    """
    try:
        now = datetime.utcnow()
        threshold = now - timedelta(days=2)

        # --- 1) Stale active support chats ---
        stale_chats = await db.support_chats.find({
            "status": "active",
            "last_message_at": {"$lte": threshold, "$ne": None},
        }).to_list(500)

        for chat in stale_chats:
            chat_id = str(chat["_id"])
            # Mark chat resolved (system-initiated). resolved_by_type='system'
            # so the audit log / Resolved list can distinguish auto-closes.
            await db.support_chats.update_one(
                {"_id": chat["_id"]},
                {"$set": {
                    "status": "resolved",
                    "resolved_at": now,
                    "resolved_by_id": "system",
                    "resolved_by_type": "system",
                    "last_message_at": now,
                    "last_message_preview": "Auto-resolved (no reply for 2+ days).",
                }}
            )

            # Drop a system message into the chat for trail.
            try:
                await db.support_messages.insert_one({
                    "chat_id": chat_id,
                    "sender_id": "system",
                    "sender_type": "system",
                    "sender_name": "Mover",
                    "content": "This chat was automatically resolved because there was no reply for 2 days. Please open a new chat if you still need help.",
                    "created_at": now,
                })
            except Exception:
                # Some installs keep messages inline on the chat doc — fall
                # back to $push so we never silently lose the audit trail.
                try:
                    await db.support_chats.update_one(
                        {"_id": chat["_id"]},
                        {"$push": {"messages": {
                            "id": str(uuid.uuid4()),
                            "sender_id": "system",
                            "sender_type": "system",
                            "sender_name": "Mover",
                            "content": "This chat was automatically resolved because there was no reply for 2 days.",
                            "created_at": now.isoformat(),
                        }}}
                    )
                except Exception:
                    pass

            # Cascade-resolve any linked open dispute.
            dispute_id = chat.get("dispute_id")
            if dispute_id:
                try:
                    dispute = await db.disputes.find_one({"_id": ObjectId(dispute_id)})
                    if dispute and dispute.get("status") == "open":
                        await db.disputes.update_one(
                            {"_id": ObjectId(dispute_id)},
                            {"$set": {
                                "status": "resolved",
                                "resolved_at": now,
                                "resolved_by": "system",
                                "resolution_notes": "Auto-resolved: no reply for 2+ days on the linked support chat.",
                            }}
                        )
                        # Clear has_open_dispute on the job if no other open disputes remain.
                        job_id = dispute.get("job_id")
                        if job_id:
                            other_open = await db.disputes.find_one({"job_id": job_id, "status": "open"})
                            if not other_open:
                                try:
                                    await db.jobs.update_one(
                                        {"_id": ObjectId(job_id)},
                                        {"$set": {"has_open_dispute": False}},
                                    )
                                except Exception:
                                    pass
                except Exception as e:
                    logger.warning(f"auto_resolve_stale_support: failed dispute cascade {dispute_id}: {e}")

            await db.audit_logs.insert_one({
                "actor_id": "system",
                "actor_type": "system",
                "action": "auto_resolve_support_chat",
                "entity": "support_chat",
                "entity_id": chat_id,
                "details": {"reason": "no_reply_2d", "last_message_at": chat.get("last_message_at").isoformat() if isinstance(chat.get("last_message_at"), datetime) else chat.get("last_message_at")},
                "created_at": now,
            })

        if stale_chats:
            logger.info(
                f"auto_resolve_stale_support: auto-resolved {len(stale_chats)} support chat(s) idle >2d"
            )

        # --- 2) Open disputes WITHOUT a linked chat (or whose chat we just
        # resolved already cascaded). We additionally close any orphan
        # open-dispute whose own `created_at` is older than 2 days, since
        # those have no chat activity to track. ---
        stale_disputes = await db.disputes.find({
            "status": "open",
            "$or": [
                {"chat_id": None},
                {"chat_id": {"$exists": False}},
            ],
            "created_at": {"$lte": threshold, "$ne": None},
        }).to_list(500)

        for d in stale_disputes:
            d_id = d["_id"]
            await db.disputes.update_one(
                {"_id": d_id},
                {"$set": {
                    "status": "resolved",
                    "resolved_at": now,
                    "resolved_by": "system",
                    "resolution_notes": "Auto-resolved: no activity for 2+ days.",
                }}
            )
            job_id = d.get("job_id")
            if job_id:
                other_open = await db.disputes.find_one({"job_id": job_id, "status": "open"})
                if not other_open:
                    try:
                        await db.jobs.update_one(
                            {"_id": ObjectId(job_id)},
                            {"$set": {"has_open_dispute": False}},
                        )
                    except Exception:
                        pass
            await db.audit_logs.insert_one({
                "actor_id": "system",
                "actor_type": "system",
                "action": "auto_resolve_dispute",
                "entity": "dispute",
                "entity_id": str(d_id),
                "details": {"reason": "no_activity_2d"},
                "created_at": now,
            })

        if stale_disputes:
            logger.info(
                f"auto_resolve_stale_support: auto-resolved {len(stale_disputes)} orphan open dispute(s) idle >2d"
            )
    except Exception as e:
        logger.exception(f"auto_resolve_stale_support failed: {e}")


async def cleanup_old_resolved_support():
    """Hourly cleanup: delete support chats AND linked dispute records that
    were resolved more than 30 days ago. Messages stored inline in chats are
    removed as part of the chat deletion. Also purges any orphaned messages
    collection rows that reference now-deleted chats."""
    try:
        now = datetime.utcnow()
        threshold = now - timedelta(days=30)

        # SOFT-DELETE strategy: instead of hard-deleting historical support
        # records on startup (which is destructive and disallowed by
        # deployment policy), we mark them archived via `archived_at` and
        # the read endpoints/queries filter them out. This preserves the
        # user's 30-day cleanup contract from the UI perspective while
        # keeping the underlying rows available for audit / recovery.

        # 1) Archive resolved chats older than 30 days (idempotent).
        chat_update = await db.support_chats.update_many(
            {
                "status": "resolved",
                "resolved_at": {"$lte": threshold, "$ne": None},
                "archived_at": {"$exists": False},
            },
            {"$set": {"archived_at": now}},
        )
        if getattr(chat_update, "modified_count", 0):
            logger.info(
                f"cleanup_old_resolved_support: archived {chat_update.modified_count} resolved support chat(s) older than 30 days"
            )

        # 2) Archive resolved disputes older than 30 days (idempotent).
        dispute_update = await db.disputes.update_many(
            {
                "status": "resolved",
                "resolved_at": {"$lte": threshold, "$ne": None},
                "archived_at": {"$exists": False},
            },
            {"$set": {"archived_at": now}},
        )
        if getattr(dispute_update, "modified_count", 0):
            logger.info(
                f"cleanup_old_resolved_support: archived {dispute_update.modified_count} resolved dispute record(s) older than 30 days"
            )
    except Exception as e:
        logger.exception(f"cleanup_old_resolved_support failed: {e}")


@app.on_event("startup")
async def start_scheduler():
    """Phase 2: launch background scheduler for reminder & auto-complete jobs (every 5 min)."""
    if scheduler.running:
        return
    # Run the one-time users/drivers collection split migration
    await _migrate_drivers_to_separate_collection()
    # Hydrate JWT rotation state before we start signing any tokens so a
    # container restart doesn't invalidate existing sessions.
    await _load_jwt_state_from_db()
    try:
        await db.google_pending_signups.create_index("ticket", unique=True)
        await db.google_pending_signups.create_index("expires_at", expireAfterSeconds=0)
    except Exception as e:
        logger.warning(f"google_pending_signups index setup skipped: {e}")

    # ── Performance indexes ────────────────────────────────────────────────
    try:
        # jobs — most common query patterns
        await db.jobs.create_index("status")
        await db.jobs.create_index("user_id")
        await db.jobs.create_index("driver_id")
        await db.jobs.create_index("item_type")
        await db.jobs.create_index([("status", 1), ("item_type", 1)])
        await db.jobs.create_index([("status", 1), ("vehicle_type", 1)])
        await db.jobs.create_index([("created_at", -1)])
        # quotes — joined with jobs on every job-details load
        await db.quotes.create_index("job_id")
        await db.quotes.create_index("driver_id")
        await db.quotes.create_index([("job_id", 1), ("status", 1)])
        # users / drivers
        await db.users.create_index("email", unique=True, sparse=True)
        await db.drivers.create_index("email", unique=True, sparse=True)
        await db.drivers.create_index("vehicle_type")
        await db.drivers.create_index("verification_status")
        # notifications
        await db.notifications.create_index([("user_id", 1), ("read", 1)])
        await db.notifications.create_index([("driver_id", 1), ("read", 1)])
        logger.info("MongoDB performance indexes created / verified")
    except Exception as e:
        logger.warning(f"Performance index setup skipped (non-fatal): {e}")

    scheduler.add_job(check_not_started_jobs, "interval", minutes=5, id="check_not_started", replace_existing=True)
    scheduler.add_job(check_auto_complete_jobs, "interval", minutes=5, id="check_auto_complete", replace_existing=True)
    # Notification → email fan-out. Every minute, sweep fresh in-app
    # notifications and email users/drivers (per-notification) and admins
    # (per-event, excluding registration types).
    scheduler.add_job(
        dispatch_pending_notification_emails,
        "interval",
        minutes=1,
        id="dispatch_pending_notification_emails",
        replace_existing=True,
    )
    # JWT secret rotation — evaluate daily; only rotates when >=30 days
    # since the last rotation. Grace of 7 days for the previous secret.
    scheduler.add_job(
        rotate_jwt_secret_if_due,
        "interval",
        hours=24,
        id="rotate_jwt_secret_if_due",
        replace_existing=True,
    )
    # Admin password expiry warnings — daily.
    scheduler.add_job(
        warn_admin_password_expiry,
        "interval",
        hours=24,
        id="warn_admin_password_expiry",
        replace_existing=True,
    )
    # Auto-resolve support chats / disputes that have been idle for >2 days.
    # Runs every 30 min so the lag is at most that.
    scheduler.add_job(
        auto_resolve_stale_support,
        "interval",
        minutes=30,
        id="auto_resolve_stale_support",
        replace_existing=True,
    )
    # 30-day retention sweep for resolved support chats + disputes. Runs once
    # an hour; cheap because it only inspects already-resolved rows.
    scheduler.add_job(
        cleanup_old_resolved_support,
        "interval",
        hours=1,
        id="cleanup_old_resolved_support",
        replace_existing=True,
    )
    scheduler.start()
    logger.info("Phase 2 scheduler started: not-started reminder + auto-complete (5 min) + notification email fan-out (1 min) + 2-day stale support auto-resolve (30 min) + 30-day support cleanup (hourly)")

# Include routers (order preserved from the original monolith)
import importlib  # noqa: E402
_ROUTER_MODULES = (
    "auth", "users", "drivers", "jobs", "quotes", "payments", "chat", "refunds",
    "misc", "admin_jobs", "admin", "disputes", "support", "tracking", "admin_manage", "admin_wallet", "countries",
)
for _name in _ROUTER_MODULES:
    app.include_router(importlib.import_module(f"routers.{_name}").router)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=os.environ.get("CORS_ORIGINS", "*").split(","),
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.on_event("shutdown")
async def shutdown_db_client():
    try:
        if scheduler.running:
            scheduler.shutdown(wait=False)
    except Exception:
        pass
    client.close()
