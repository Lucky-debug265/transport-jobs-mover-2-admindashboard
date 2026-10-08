"""
Backend tests for:
  A) Scheduled JWT_SECRET rotation (30-day rotation + 7-day grace window).
  B) Admin password expiry (90-day) with 7-day advance-warning email.
     Applies ONLY to admins — users/drivers are exempt.

We import the `server` module directly so we can drive the module-level
`_jwt_state` and call `rotate_jwt_secret_if_due()` / `warn_admin_password_expiry()`
directly. HTTP endpoints (`/api/auth/admin/login`, `/api/auth/admin/change-password`,
`/api/auth/login`) are exercised via requests against the public EXPO backend URL.

Cleanup: moverinfo1@gmail.com's password + `password_last_changed_at` are
restored at teardown so downstream tests aren't broken.
"""

import os
import sys
import time
import asyncio
from datetime import datetime, timedelta
from pathlib import Path

import jwt as pyjwt
import pytest
import requests
from dotenv import load_dotenv
from pymongo import MongoClient
from bson import ObjectId

# Make the backend importable so we can drive rotation state directly.
sys.path.insert(0, "/app/backend")
load_dotenv("/app/backend/.env")

import server  # noqa: E402

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL", "").rstrip("/")
if not BASE_URL:
    # Fallback for local dev — /app/frontend/.env is the source of truth.
    with open("/app/frontend/.env") as f:
        for line in f:
            if line.startswith("EXPO_PUBLIC_BACKEND_URL="):
                BASE_URL = line.split("=", 1)[1].strip().strip('"').rstrip("/")
                break

ADMIN_EMAIL = "moverinfo1@gmail.com"
ADMIN_PASSWORD = "QA96LYnQizfV@NY"
USER_EMAIL = "sarah@test.com"
USER_PASSWORD = "Test1234!"

# ----- Mongo sync client for direct writes -----
MONGO_URL = os.environ["MONGODB_URI"]
DB_NAME = os.environ.get("DB_NAME", "mover_db")
_mc = MongoClient(MONGO_URL)
_sync_db = _mc[DB_NAME]


# ---- helpers ----
def _run(coro):
    """Run an async coroutine in a fresh event loop (test process only).
    NOTE: server.db is a Motor client bound to whichever loop first
    creates a Task on it. In tests we spin up a new loop each call and
    keep it around so subsequent awaits reuse the same loop."""
    if not hasattr(_run, "_loop"):
        _run._loop = asyncio.new_event_loop()
    return _run._loop.run_until_complete(coro)


@pytest.fixture(scope="module", autouse=True)
def _restore_admin_state():
    """Snapshot admin password + password_last_changed_at, restore at end."""
    admin = _sync_db.admins.find_one({"email": ADMIN_EMAIL})
    assert admin, f"Admin {ADMIN_EMAIL} must exist in db"
    original_hash = admin["password"]
    original_plc = admin.get("password_last_changed_at")
    original_warned = admin.get("password_warned_at")
    yield
    _set = {"password": original_hash}
    if original_plc is not None:
        _set["password_last_changed_at"] = original_plc
    _unset = {}
    if original_plc is None:
        _unset["password_last_changed_at"] = ""
    if original_warned is not None:
        _set["password_warned_at"] = original_warned
    else:
        _unset["password_warned_at"] = ""
    upd = {"$set": _set}
    if _unset:
        upd["$unset"] = _unset
    _sync_db.admins.update_one({"_id": admin["_id"]}, upd)

    # Also restore server._jwt_state to a clean single-secret state matching
    # what the running backend service has in memory (env value + rotated_at=now,
    # no previous, no grace). The service's own _jwt_state is unaffected by
    # our in-process mutations, but db.secrets IS shared, so we normalise it.
    now = datetime.utcnow()
    _sync_db.secrets.update_one(
        {"key": "jwt_secret"},
        {"$set": {
            "key": "jwt_secret",
            "current": os.environ["JWT_SECRET"],
            "previous": None,
            "rotated_at": now,
            "grace_until": None,
        }},
        upsert=True,
    )


# ---- SECTION 1: JWT startup hydration ----

def test_jwt_secrets_doc_exists_on_startup():
    """server startup should have inserted a `jwt_secret` doc into db.secrets."""
    doc = _sync_db.secrets.find_one({"key": "jwt_secret"})
    assert doc is not None, "db.secrets should have a jwt_secret doc after startup"
    assert doc.get("current"), "current secret must be present"
    assert isinstance(doc.get("rotated_at"), datetime), "rotated_at must be a datetime"
    # previous / grace_until may be None on a fresh install.


# ---- SECTION 2: JWT rotation grace-window ----

def test_jwt_rotation_grace_window_full_lifecycle():
    """Force-rotate and verify grace window semantics + audit log."""
    # Baseline: sync in-process state to db.secrets.
    _run(server._load_jwt_state_from_db())
    old_secret = server._jwt_state["current"]
    assert old_secret

    # Issue a token with the OLD secret BEFORE rotation.
    token_before = server.create_access_token(
        {"user_id": "test-user-1", "user_type": "admin", "role": "support"},
        expires_delta=timedelta(hours=1),
    )
    decoded_before = pyjwt.decode(token_before, old_secret, algorithms=[server.JWT_ALGORITHM])
    assert decoded_before["user_id"] == "test-user-1"

    # Force-backdate rotated_at so the next call rotates.
    backdated = datetime.utcnow() - timedelta(days=31)
    server._jwt_state["rotated_at"] = backdated
    _sync_db.secrets.update_one(
        {"key": "jwt_secret"}, {"$set": {"rotated_at": backdated}}
    )

    # Purge any prior audit entries so our assertion below is exact.
    _sync_db.audit_logs.delete_many({"action": "jwt_secret_rotated"})

    # Invoke rotation.
    _run(server.rotate_jwt_secret_if_due())

    new_secret = server._jwt_state["current"]
    prev_secret = server._jwt_state["previous"]
    grace_until = server._jwt_state["grace_until"]

    # (a) state assertions
    assert new_secret and new_secret != old_secret, "current secret must have rotated"
    assert prev_secret == old_secret, "previous must be the old secret"
    assert isinstance(grace_until, datetime)
    delta = grace_until - datetime.utcnow()
    assert timedelta(days=89, hours=23) <= delta <= timedelta(days=90, minutes=1), \
        f"grace_until should be ~now+90d (matches max 90-day user session), got delta={delta}"

    # db.secrets should reflect the same.
    doc = _sync_db.secrets.find_one({"key": "jwt_secret"})
    assert doc["current"] == new_secret
    assert doc["previous"] == old_secret
    assert doc["grace_until"] is not None

    # (b) OLD-secret token still verifies via get_current_user during grace.
    from fastapi.security import HTTPAuthorizationCredentials
    creds_before = HTTPAuthorizationCredentials(scheme="Bearer", credentials=token_before)
    user_ctx = _run(server.get_current_user(creds_before))
    assert user_ctx["user_id"] == "test-user-1"
    assert user_ctx["user_type"] == "admin"

    # (c) NEW tokens are signed with the new secret.
    token_after = server.create_access_token(
        {"user_id": "test-user-2", "user_type": "admin", "role": "support"},
        expires_delta=timedelta(hours=1),
    )
    decoded_after = pyjwt.decode(token_after, new_secret, algorithms=[server.JWT_ALGORITHM])
    assert decoded_after["user_id"] == "test-user-2"
    # And CANNOT be decoded with the old secret.
    with pytest.raises(pyjwt.InvalidTokenError):
        pyjwt.decode(token_after, old_secret, algorithms=[server.JWT_ALGORITHM])

    # (d) After grace expires, the old-secret token is rejected.
    server._jwt_state["grace_until"] = datetime.utcnow() - timedelta(seconds=1)
    from fastapi import HTTPException
    with pytest.raises(HTTPException) as exc:
        _run(server.get_current_user(creds_before))
    assert exc.value.status_code == 401

    # (e) audit_logs has exactly one jwt_secret_rotated entry.
    audits = list(_sync_db.audit_logs.find({"action": "jwt_secret_rotated"}))
    assert len(audits) == 1, f"expected 1 audit entry, got {len(audits)}"
    assert audits[0]["actor_type"] == "system"
    assert audits[0]["entity"] == "secret"


# ---- SECTION 3: JWT rotation no-op ----

def test_jwt_rotation_noop_when_not_due():
    """Calling rotate_jwt_secret_if_due when rotated_at=now is a no-op."""
    now = datetime.utcnow()
    server._jwt_state["rotated_at"] = now
    _sync_db.secrets.update_one({"key": "jwt_secret"}, {"$set": {"rotated_at": now}})
    doc_before = _sync_db.secrets.find_one({"key": "jwt_secret"})
    _sync_db.audit_logs.delete_many({"action": "jwt_secret_rotated"})
    prev_current = server._jwt_state["current"]

    _run(server.rotate_jwt_secret_if_due())

    assert server._jwt_state["current"] == prev_current, "current must not change"
    doc_after = _sync_db.secrets.find_one({"key": "jwt_secret"})
    assert doc_after["current"] == doc_before["current"], "db.secrets.current must not change"
    audits = list(_sync_db.audit_logs.find({"action": "jwt_secret_rotated"}))
    assert audits == [], "no audit log should be added on no-op"


# ---- SECTION 4: Admin first-login backfill ----

def test_admin_login_backfills_password_last_changed_at():
    """An admin without password_last_changed_at should get it stamped on login,
    and receive a normal session token (no must_change_password)."""
    admin = _sync_db.admins.find_one({"email": ADMIN_EMAIL})
    _sync_db.admins.update_one(
        {"_id": admin["_id"]}, {"$unset": {"password_last_changed_at": ""}}
    )

    r = requests.post(
        f"{BASE_URL}/api/auth/admin/login",
        json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD},
        timeout=30,
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert body.get("token"), "Expected a normal session token on backfill login"
    assert "must_change_password" not in body or body["must_change_password"] is False
    # Non-blocking hint should be present.
    assert body.get("password_expires_in_days") is not None
    assert 0 <= body["password_expires_in_days"] <= 90

    refreshed = _sync_db.admins.find_one({"_id": admin["_id"]})
    assert isinstance(refreshed.get("password_last_changed_at"), datetime), \
        "password_last_changed_at should now be stamped"
    assert (datetime.utcnow() - refreshed["password_last_changed_at"]) < timedelta(minutes=2)


# ---- SECTION 5: Admin expired-path forced change ----

def test_admin_expired_path_forces_change_and_change_password_flow():
    """password_last_changed_at = now-100d => must_change_password + change_token.
    Then POST /change-password consumes it, returns fresh session token."""
    admin = _sync_db.admins.find_one({"email": ADMIN_EMAIL})
    stale = datetime.utcnow() - timedelta(days=100)
    _sync_db.admins.update_one(
        {"_id": admin["_id"]},
        {"$set": {"password_last_changed_at": stale}, "$unset": {"password_warned_at": ""}},
    )

    # 1) login returns must_change_password + change_token, NO session token.
    r = requests.post(
        f"{BASE_URL}/api/auth/admin/login",
        json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD},
        timeout=30,
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert body.get("must_change_password") is True
    assert body.get("reason") == "password_expired"
    change_token = body.get("password_change_token")
    assert change_token and isinstance(change_token, str)
    assert "token" not in body or not body["token"], "No full session token should be issued"
    assert body["admin"]["email"] == ADMIN_EMAIL

    # 2) POST /change-password with change_token + current + new
    new_password = "TempStrongP@ssw0rd!42"
    r2 = requests.post(
        f"{BASE_URL}/api/auth/admin/change-password",
        json={
            "change_token": change_token,
            "current_password": ADMIN_PASSWORD,
            "new_password": new_password,
        },
        timeout=30,
    )
    assert r2.status_code == 200, r2.text
    body2 = r2.json()
    assert body2.get("token"), "Should receive fresh session token on change"
    assert body2["admin"]["email"] == ADMIN_EMAIL

    # DB assertions
    refreshed = _sync_db.admins.find_one({"_id": admin["_id"]})
    assert refreshed["password"] != admin["password"], "hash must change"
    assert isinstance(refreshed.get("password_last_changed_at"), datetime)
    assert (datetime.utcnow() - refreshed["password_last_changed_at"]) < timedelta(minutes=2)
    assert "password_warned_at" not in refreshed or refreshed.get("password_warned_at") is None

    # 3) Old password no longer works; new one does.
    r3 = requests.post(
        f"{BASE_URL}/api/auth/admin/login",
        json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD},
        timeout=30,
    )
    assert r3.status_code == 401, "Old password should be rejected after change"

    r4 = requests.post(
        f"{BASE_URL}/api/auth/admin/login",
        json={"email": ADMIN_EMAIL, "password": new_password},
        timeout=30,
    )
    assert r4.status_code == 200, r4.text
    assert r4.json().get("token"), "Login with new password must return session token"

    # Restore admin password back to ADMIN_PASSWORD for downstream tests.
    r5 = requests.post(
        f"{BASE_URL}/api/auth/admin/change-password",
        json={
            "current_password": new_password,
            "new_password": ADMIN_PASSWORD,
        },
        headers={"Authorization": f"Bearer {r4.json()['token']}"},
        timeout=30,
    )
    assert r5.status_code == 200, f"Failed to restore admin password: {r5.text}"


# ---- SECTION 6: Admin change-password validation ----

def test_admin_change_password_validation_errors():
    """400 for <10 chars; 400 for new==current; 401 for wrong current; 401 for bad token."""
    # Get a valid session token for self-service flow.
    r_login = requests.post(
        f"{BASE_URL}/api/auth/admin/login",
        json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD},
        timeout=30,
    )
    assert r_login.status_code == 200
    session_token = r_login.json()["token"]
    headers = {"Authorization": f"Bearer {session_token}"}

    # (i) too short — 400
    r = requests.post(
        f"{BASE_URL}/api/auth/admin/change-password",
        json={"current_password": ADMIN_PASSWORD, "new_password": "short"},
        headers=headers, timeout=30,
    )
    assert r.status_code == 400, r.text

    # (ii) new == current — 400
    r = requests.post(
        f"{BASE_URL}/api/auth/admin/change-password",
        json={"current_password": ADMIN_PASSWORD, "new_password": ADMIN_PASSWORD},
        headers=headers, timeout=30,
    )
    assert r.status_code == 400, r.text

    # (iii) wrong current — 401
    r = requests.post(
        f"{BASE_URL}/api/auth/admin/change-password",
        json={"current_password": "NotTheRightPass!!", "new_password": "AnotherPass1234!!"},
        headers=headers, timeout=30,
    )
    assert r.status_code == 401, r.text

    # (iv) invalid change_token — 401
    r = requests.post(
        f"{BASE_URL}/api/auth/admin/change-password",
        json={
            "change_token": "clearly-not-a-jwt",
            "current_password": ADMIN_PASSWORD,
            "new_password": "AnotherPass1234!!",
        },
        timeout=30,
    )
    assert r.status_code == 401, r.text


# ---- SECTION 7: Admin self-service change ----

def test_admin_self_service_change_password_audit():
    """Authenticated admin can change password without change_token; audit log
    entry has self_service=True; a fresh session token is returned."""
    # Space out from previous tests to avoid 3/min rate-limit on admin_login.
    time.sleep(65)
    r_login = requests.post(
        f"{BASE_URL}/api/auth/admin/login",
        json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD},
        timeout=30,
    )
    assert r_login.status_code == 200
    session_token = r_login.json()["token"]

    admin = _sync_db.admins.find_one({"email": ADMIN_EMAIL})
    _sync_db.audit_logs.delete_many({
        "action": "admin_password_changed",
        "actor_id": str(admin["_id"]),
    })

    new_password = "SelfSvcPass1234!"
    r = requests.post(
        f"{BASE_URL}/api/auth/admin/change-password",
        json={"current_password": ADMIN_PASSWORD, "new_password": new_password},
        headers={"Authorization": f"Bearer {session_token}"},
        timeout=30,
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert body.get("token"), "Should return a fresh session token"

    audits = list(_sync_db.audit_logs.find({
        "action": "admin_password_changed",
        "actor_id": str(admin["_id"]),
    }))
    assert len(audits) == 1
    assert audits[0]["details"]["self_service"] is True

    # Old session token still valid until it expires (grace of pre-rotation
    # is unrelated — this token was signed with the current secret and its
    # exp is still in the future). We just call a lightweight admin endpoint
    # protected by get_current_user — if it doesn't 401, the token still
    # verifies. We tolerate 404 if the endpoint doesn't exist under this URL.
    ping = requests.get(
        f"{BASE_URL}/api/admin/dashboard",
        headers={"Authorization": f"Bearer {session_token}"},
        timeout=30,
    )
    assert ping.status_code != 401, "existing bearer token should still verify after change"

    # Restore
    restore = requests.post(
        f"{BASE_URL}/api/auth/admin/change-password",
        json={"current_password": new_password, "new_password": ADMIN_PASSWORD},
        headers={"Authorization": f"Bearer {body['token']}"},
        timeout=30,
    )
    assert restore.status_code == 200


# ---- SECTION 8: Warning email dedup ----

def test_warn_admin_password_expiry_sends_and_dedupes(monkeypatch):
    """password_last_changed_at = now-85d (inside 7-day warn window)
    => send_email called once with subject containing 'expires in' and 'days'.
       password_warned_at gets stamped. Second call within 24h is a no-op."""
    admin = _sync_db.admins.find_one({"email": ADMIN_EMAIL})
    stamp = datetime.utcnow() - timedelta(days=85)
    _sync_db.admins.update_one(
        {"_id": admin["_id"]},
        {"$set": {"password_last_changed_at": stamp}, "$unset": {"password_warned_at": ""}},
    )

    calls = []

    async def _fake_send(to, subject, html, category="transactional", **kwargs):
        calls.append({"to": to, "subject": subject, "html": html, "category": category})
        return True

    monkeypatch.setattr(server, "send_email", _fake_send)

    _run(server.warn_admin_password_expiry())
    # Because send_email is scheduled with asyncio.create_task, give it a moment.
    _run(asyncio.sleep(0.2))

    ours = [c for c in calls if c["to"] == ADMIN_EMAIL]
    assert len(ours) >= 1, f"expected an email to {ADMIN_EMAIL}, got {calls}"
    subj = ours[0]["subject"].lower()
    assert "expires in" in subj and "day" in subj, \
        f"subject should mention 'expires in ... day(s)', got: {ours[0]['subject']}"

    refreshed = _sync_db.admins.find_one({"_id": admin["_id"]})
    assert isinstance(refreshed.get("password_warned_at"), datetime)
    assert (datetime.utcnow() - refreshed["password_warned_at"]) < timedelta(minutes=2)

    # Second immediate call: no new email to this admin.
    before = len([c for c in calls if c["to"] == ADMIN_EMAIL])
    _run(server.warn_admin_password_expiry())
    _run(asyncio.sleep(0.2))
    after = len([c for c in calls if c["to"] == ADMIN_EMAIL])
    assert after == before, "second call within 24h should not re-send"


# ---- SECTION 9: Nearing-expiry banner ----

def test_admin_login_returns_password_expires_in_days_when_near_expiry():
    """password_last_changed_at = now-85d => password_expires_in_days ~= 5."""
    # Space out to clear rate-limit window from the previous test.
    time.sleep(65)
    admin = _sync_db.admins.find_one({"email": ADMIN_EMAIL})
    stamp = datetime.utcnow() - timedelta(days=85)
    _sync_db.admins.update_one(
        {"_id": admin["_id"]},
        {"$set": {"password_last_changed_at": stamp}, "$unset": {"password_warned_at": ""}},
    )

    r = requests.post(
        f"{BASE_URL}/api/auth/admin/login",
        json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD},
        timeout=30,
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert body.get("token"), "Not-yet-expired admin should still receive a session token"
    assert body.get("must_change_password") in (None, False)
    days = body.get("password_expires_in_days")
    assert days is not None, "password_expires_in_days must be present"
    # 85d old → ~5 days left; tolerate 4-6 for clock skew.
    assert 4 <= days <= 6, f"expected ~5 days left, got {days}"


# ---- SECTION 10: Regression — user login unaffected + scheduler jobs ----

def test_user_login_unaffected_by_admin_expiry_policy():
    r = requests.post(
        f"{BASE_URL}/api/auth/login",
        json={"email": USER_EMAIL, "password": USER_PASSWORD},
        timeout=30,
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert body.get("token"), "user login must return a session token"
    # User payload must NOT contain any password-expiry keys.
    assert "must_change_password" not in body
    assert "password_expires_in_days" not in body
    assert "password_change_token" not in body


def test_scheduler_has_seven_jobs_registered():
    """Verify all 7 jobs from `Added job "…"` log lines are present."""
    log_path = "/var/log/supervisor/backend.err.log"
    assert Path(log_path).exists(), f"missing log: {log_path}"
    with open(log_path, "r", errors="ignore") as f:
        content = f.read()

    expected = [
        "check_not_started_jobs",
        "check_auto_complete_jobs",
        "dispatch_pending_notification_emails",
        "rotate_jwt_secret_if_due",
        "warn_admin_password_expiry",
        "auto_resolve_stale_support",
        "cleanup_old_resolved_support",
    ]
    for name in expected:
        assert f'Added job "{name}"' in content, f"scheduler missing job: {name}"
