"""
Backend tests for the notification -> email fan-out scheduler
(`dispatch_pending_notification_emails`).

Coverage (per review request):
  1. Scheduler registration on startup: log confirms
     `Added job "dispatch_pending_notification_emails"` AND startup line
     mentions the notification fan-out.
  2. Direct invocation: seed a fresh notification onto sarah@test.com (after
     server.NOTIFICATION_EMAIL_BASELINE) -> user email is sent AND admin
     (moverinfo1@gmail.com, full_access) also receives an admin-prefixed email.
     `emailed=True` gets flipped on that notification.
  3. Idempotency: a second immediate invocation does NOT re-send.
  4. Admin exclusion: `user_registered` type -> user gets an email, but
     admins do NOT (the type is in _ADMIN_EMAIL_EXCLUDED_TYPES).
  5. Baseline exclusion: created_at < baseline -> nobody is emailed, but the
     notification is still marked emailed=True to stop future scans.

We monkeypatch `server.send_email` with an async recorder so the tests are
deterministic regardless of live SMTP state (SMTP may be up but the test
must not depend on it — the review note also asks us to fall back to
argument-capture if WRONG_VERSION_NUMBER surfaces).
"""

import os
import re
import sys
import uuid
import asyncio
from datetime import datetime, timedelta
from pathlib import Path

import pytest
from dotenv import load_dotenv
from pymongo import MongoClient

# Ensure backend module is importable
sys.path.insert(0, "/app/backend")

load_dotenv("/app/backend/.env")

MONGO_URL = os.environ["MONGODB_URI"]
DB_NAME = os.environ.get("DB_NAME", "test_database")

BACKEND_ERR_LOG = Path("/var/log/supervisor/backend.err.log")

USER_EMAIL = "sarah@test.com"
ADMIN_EMAIL = "moverinfo1@gmail.com"


# ---------------- fixtures ----------------

@pytest.fixture(scope="module")
def mongo():
    client = MongoClient(MONGO_URL)
    db = client[DB_NAME]
    yield db
    client.close()


@pytest.fixture(scope="module")
def server_mod():
    """Import the server module once. Motor client is created lazily inside."""
    import server  # noqa: WPS433
    return server


@pytest.fixture(autouse=True)
def _reset_admin_email_cache(server_mod):
    """Ensure _ADMIN_EMAILED_NOTIF_IDS is empty before each test."""
    server_mod._ADMIN_EMAILED_NOTIF_IDS.clear()
    yield
    server_mod._ADMIN_EMAILED_NOTIF_IDS.clear()


@pytest.fixture
def recorded_emails(server_mod, monkeypatch):
    """Monkeypatch server.send_email with an async recorder.

    dispatch_pending_notification_emails uses `asyncio.create_task(send_email(...))`
    so we need an async function. Returns the list that will hold every call's
    kwargs-like dict.
    """
    calls: list[dict] = []

    async def _fake_send_email(to_email, subject, html_body, category="transactional"):
        calls.append({
            "to": to_email,
            "subject": subject,
            "category": category,
            "html": html_body,
        })
        # send_email now returns bool — sweeper only flips emailed=True on True.
        return True

    monkeypatch.setattr(server_mod, "send_email", _fake_send_email)
    return calls


@pytest.fixture
def clean_notifications(mongo):
    """Remove any leftover TEST_ notifications from sarah@test.com before/after
    each test so runs are independent."""
    def _clean():
        mongo.users.update_one(
            {"email": USER_EMAIL},
            {"$pull": {"notifications": {"id": {"$regex": "^TEST_"}}}},
        )
    _clean()
    yield
    _clean()


# ---------------- helpers ----------------

# A single event loop reused across all tests. Motor's AsyncIOMotorClient
# binds to the first loop that awaits on it; using asyncio.run() per test
# closes that loop and any subsequent call raises "Event loop is closed".
_LOOP = asyncio.new_event_loop()


def _run(coro_factory):
    """Run an async coroutine to completion, then drain any created tasks
    (send_email is fire-and-forget via asyncio.create_task inside the SUT).

    Accepts either a coroutine or a zero-arg factory that returns one.
    """
    async def _wrapper():
        coro = coro_factory() if callable(coro_factory) else coro_factory
        await coro
        # allow all created tasks to complete
        pending = [t for t in asyncio.all_tasks() if t is not asyncio.current_task()]
        if pending:
            await asyncio.gather(*pending, return_exceptions=True)
    _LOOP.run_until_complete(_wrapper())


def _push_notification(mongo, email, ntype, message, created_at, emailed=False, nid=None):
    """Push a notification onto a user's document. Returns the id used."""
    nid = nid or f"TEST_{uuid.uuid4().hex[:10]}"
    mongo.users.update_one(
        {"email": email},
        {"$push": {
            "notifications": {
                "id": nid,
                "type": ntype,
                "message": message,
                "created_at": created_at,
                "read": False,
                "emailed": emailed,
            }
        }},
    )
    return nid


def _get_notification(mongo, email, nid):
    doc = mongo.users.find_one({"email": email}, {"notifications": 1})
    for n in (doc or {}).get("notifications", []):
        if n.get("id") == nid:
            return n
    return None


# =========================================================
# Test 1: scheduler registration (log inspection)
# =========================================================

def test_scheduler_registers_dispatch_notification_job():
    assert BACKEND_ERR_LOG.exists(), "backend.err.log missing — supervisor not running?"
    text = BACKEND_ERR_LOG.read_text(errors="ignore")
    assert 'Added job "dispatch_pending_notification_emails"' in text, (
        "APScheduler did not register the dispatch_pending_notification_emails job on startup"
    )
    # Also confirm the startup summary mentions the fan-out
    assert "notification email fan-out" in text, (
        "Startup log does NOT mention 'notification email fan-out' — scheduler start "
        "log line was not updated when the job was added."
    )


# =========================================================
# Test 2: direct invocation — user + admin both get an email;
# notification is marked emailed=True.
# =========================================================

def test_direct_invocation_emails_user_and_admin(
    server_mod, mongo, recorded_emails, clean_notifications, monkeypatch
):
    # Push baseline back to 1 minute ago so our "now" notification is in-window
    monkeypatch.setattr(server_mod, "NOTIFICATION_EMAIL_BASELINE", datetime.utcnow() - timedelta(minutes=1))

    nid = _push_notification(
        mongo, USER_EMAIL,
        ntype="quote_received",
        message="You have a new quote",
        created_at=datetime.utcnow(),
    )

    _run(server_mod.dispatch_pending_notification_emails())

    # (a) user got an email with 'quote' in subject
    user_hits = [c for c in recorded_emails if c["to"] == USER_EMAIL]
    assert user_hits, (
        f"No email captured for {USER_EMAIL}. All calls: "
        f"{[(c['to'], c['subject']) for c in recorded_emails]}"
    )
    assert any("quote" in c["subject"].lower() for c in user_hits), (
        f"user email subject does not contain 'quote'. Subjects: "
        f"{[c['subject'] for c in user_hits]}"
    )

    # (b) admin got an [Mover Admin]-prefixed email
    admin_hits = [c for c in recorded_emails if c["to"] == ADMIN_EMAIL]
    assert admin_hits, (
        f"No email captured for admin {ADMIN_EMAIL}. All calls: "
        f"{[(c['to'], c['subject']) for c in recorded_emails]}"
    )
    assert all(c["subject"].startswith("[Mover Admin]") for c in admin_hits), (
        f"admin email is missing '[Mover Admin]' subject prefix. "
        f"Subjects: {[c['subject'] for c in admin_hits]}"
    )
    # subject should reflect the type
    assert any("quote" in c["subject"].lower() for c in admin_hits), (
        f"admin subject does not reference 'quote'. Subjects: "
        f"{[c['subject'] for c in admin_hits]}"
    )

    # (c) notification is marked emailed=True after the run
    n = _get_notification(mongo, USER_EMAIL, nid)
    assert n is not None, "seeded notification vanished — should still be present"
    assert n.get("emailed") is True, (
        f"notification {nid} was NOT flipped to emailed=True after dispatch; got {n}"
    )


# =========================================================
# Test 3: idempotency — a second invocation MUST NOT re-send
# =========================================================

def test_idempotency_second_invocation_does_not_resend(
    server_mod, mongo, recorded_emails, clean_notifications, monkeypatch
):
    monkeypatch.setattr(server_mod, "NOTIFICATION_EMAIL_BASELINE", datetime.utcnow() - timedelta(minutes=1))

    _push_notification(
        mongo, USER_EMAIL,
        ntype="quote_received",
        message="You have a new quote",
        created_at=datetime.utcnow(),
    )

    # First sweep
    _run(server_mod.dispatch_pending_notification_emails())
    first_count = len(recorded_emails)
    assert first_count > 0, "first sweep should have sent at least the user email"

    # Second sweep, immediately — no additional emails should fire.
    _run(server_mod.dispatch_pending_notification_emails())
    second_count = len(recorded_emails)

    assert second_count == first_count, (
        f"idempotency violated: send_email was called {second_count - first_count} extra "
        f"times on the second sweep. Subjects: {[c['subject'] for c in recorded_emails[first_count:]]}"
    )


# =========================================================
# Test 4: admin exclusion — user_registered goes to user only
# =========================================================

def test_admin_excluded_for_user_registered(
    server_mod, mongo, recorded_emails, clean_notifications, monkeypatch
):
    monkeypatch.setattr(server_mod, "NOTIFICATION_EMAIL_BASELINE", datetime.utcnow() - timedelta(minutes=1))

    _push_notification(
        mongo, USER_EMAIL,
        ntype="user_registered",
        message="Welcome to Mover!",
        created_at=datetime.utcnow(),
    )

    _run(server_mod.dispatch_pending_notification_emails())

    # user still gets one
    user_hits = [c for c in recorded_emails if c["to"] == USER_EMAIL]
    assert user_hits, (
        f"user should still receive an email for user_registered. Calls: "
        f"{[(c['to'], c['subject']) for c in recorded_emails]}"
    )

    # admin must NOT receive anything for this notification specifically.
    # Because there are no OTHER notifications in the sweep (we cleared TEST_
    # ones), any admin hit is a bug.
    admin_hits = [c for c in recorded_emails if c["to"] == ADMIN_EMAIL]
    assert not admin_hits, (
        f"admin email leaked for excluded type 'user_registered'. Admin calls: "
        f"{[c['subject'] for c in admin_hits]}"
    )


# =========================================================
# Test 5: baseline exclusion — old notification, no email, but emailed=True
# =========================================================

def test_baseline_excludes_old_notifications_but_marks_emailed(
    server_mod, mongo, recorded_emails, clean_notifications, monkeypatch
):
    # Baseline stays at whatever the module has, but our created_at is a full
    # day in the past which is unambiguously before any recent baseline.
    monkeypatch.setattr(
        server_mod, "NOTIFICATION_EMAIL_BASELINE", datetime.utcnow() - timedelta(hours=1)
    )

    nid = _push_notification(
        mongo, USER_EMAIL,
        ntype="quote_received",
        message="Ancient quote",
        created_at=datetime.utcnow() - timedelta(days=1),
    )

    _run(server_mod.dispatch_pending_notification_emails())

    # Neither user nor admin should have received an email for THIS run.
    # (Other TEST_ notifications were cleared by the fixture, so any hit is a bug.)
    assert not recorded_emails, (
        f"Old notification should NOT have triggered any emails. Got: "
        f"{[(c['to'], c['subject']) for c in recorded_emails]}"
    )

    # But the notification MUST be marked emailed=True so it's not re-scanned forever.
    n = _get_notification(mongo, USER_EMAIL, nid)
    assert n is not None, "seeded notification vanished"
    assert n.get("emailed") is True, (
        f"pre-baseline notification was not marked emailed=True — future sweeps "
        f"will re-scan it forever. Got: {n}"
    )


# =========================================================
# Test 6: regression — the job-completion email path is
# independent of this scheduler (i.e. it still fires from
# _complete_job_internal, not from dispatch_pending_notification_emails).
# We just assert `_complete_job_internal` exists and does NOT reference
# the scheduler-only helpers.
# =========================================================

def test_regression_job_completion_email_path_is_independent(server_mod):
    import inspect
    assert hasattr(server_mod, "_complete_job_internal"), (
        "_complete_job_internal helper missing — job-completion email path broken"
    )
    src = inspect.getsource(server_mod._complete_job_internal)
    # Job completion should call send_email directly (or schedule via asyncio.create_task),
    # NOT delegate to the notification-sweep job.
    assert "dispatch_pending_notification_emails" not in src, (
        "_complete_job_internal must not depend on the notification-sweep scheduler"
    )
    assert "send_email" in src, (
        "_complete_job_internal no longer references send_email — completion emails "
        "may have been accidentally removed."
    )
