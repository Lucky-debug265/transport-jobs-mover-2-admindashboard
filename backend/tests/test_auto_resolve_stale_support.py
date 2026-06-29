"""
Backend tests for `auto_resolve_stale_support` (2-day stale auto-resolution job).

Covers the review-request scenarios:
 1. Active support_chat idle >2d  -> flipped to status=resolved, resolved_by_type='system',
    resolved_at set, and a system-authored message inserted in db.support_messages.
 2. Active support_chat idle <2d  -> stays active (UNTOUCHED).
 3. Cascade: stale chat with dispute_id pointing at open dispute -> dispute resolved
    with resolution_notes containing 'Auto-resolved' AND linked job's has_open_dispute
    flag cleared when no other open disputes remain on the job.
 4. Orphan open dispute (no chat_id, created_at > 2d) -> auto-resolved with
    resolution_notes 'Auto-resolved: no activity for 2+ days.'.
 5. Orphan open dispute created 1d ago -> stays open.
 6. Scheduler registration log line ('Added job "auto_resolve_stale_support"' AND
    startup '...2-day stale support auto-resolve (30 min)...').
 7. Regression: already-resolved chat is NOT re-touched (resolved_at unchanged).
 8. Regression: manual POST /api/support/chats/{id}/resolve still works.

We backdate `last_message_at` / `created_at` fields directly via motor and then
invoke the helper as `await auto_resolve_stale_support()`.
"""

import os
import sys
import time
import asyncio
import pytest
import requests
from datetime import datetime, timedelta
from bson import ObjectId

sys.path.insert(0, "/app/backend")

BASE_URL = (
    os.environ.get("EXPO_PUBLIC_BACKEND_URL")
    or os.environ.get("EXPO_BACKEND_URL")
    or ""
).rstrip("/")
assert BASE_URL, "EXPO_PUBLIC_BACKEND_URL not set"

USER_EMAIL = "sarah@test.com"
USER_PASSWORD = "Test1234!"
ADMIN_EMAIL = "moverinfo1@gmail.com"
ADMIN_PASSWORD = "QA96LYnQizfV@NY"


# ---------- shared session + login helpers ----------
@pytest.fixture(scope="session")
def api():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    return s


def _login(api, email, password, admin=False):
    path = "/api/auth/admin/login" if admin else "/api/auth/login"
    last = None
    for _ in range(4):
        r = api.post(f"{BASE_URL}{path}", json={"email": email, "password": password}, timeout=20)
        if r.status_code == 200:
            return r.json()["token"]
        last = r
        if r.status_code == 429:
            time.sleep(15)
        else:
            time.sleep(2)
    raise AssertionError(f"Login failed for {email}: {last.status_code} {last.text}")


@pytest.fixture(scope="session")
def user_token(api):
    return _login(api, USER_EMAIL, USER_PASSWORD)


@pytest.fixture(scope="session")
def admin_token(api):
    return _login(api, ADMIN_EMAIL, ADMIN_PASSWORD, admin=True)


def _h(token):
    return {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}


# ---------- direct server import (shares DB handle + helper) ----------
@pytest.fixture(scope="session")
def server_mod():
    import server  # /app/backend/server.py
    return server


def _run(coro):
    """Run an async coroutine in the current event loop (pytest-friendly)."""
    return asyncio.get_event_loop().run_until_complete(coro)


# ============================================================
# 1. Stale active chat -> resolved by system + system message inserted
# ============================================================
class TestStaleChatAutoResolved:
    @pytest.fixture(scope="class", autouse=True)
    def _seed(self, server_mod):
        async def _setup():
            now = datetime.utcnow()
            stale = now - timedelta(days=3)
            doc = {
                "status": "active",
                "subject": "TEST_AUTO_RESOLVE_STALE_3D",
                "user_id": "test_user_stale_3d",
                "driver_id": None,
                "dispute_id": None,
                "messages": [],
                "created_at": stale,
                "last_message_at": stale,
            }
            r = await server_mod.db.support_chats.insert_one(doc)
            return r.inserted_id

        pytest.stale_chat_id = _run(_setup())
        yield
        async def _td():
            await server_mod.db.support_chats.delete_one({"_id": pytest.stale_chat_id})
            await server_mod.db.support_messages.delete_many({"chat_id": str(pytest.stale_chat_id)})
        try:
            _run(_td())
        except Exception:
            pass

    def test_stale_chat_is_auto_resolved(self, server_mod):
        async def _run_test():
            await server_mod.auto_resolve_stale_support()
            doc = await server_mod.db.support_chats.find_one({"_id": pytest.stale_chat_id})
            inline_msg = None
            if doc and doc.get("messages"):
                inline_msg = next((m for m in doc["messages"] if m.get("sender_type") == "system"), None)
            ext_msg = await server_mod.db.support_messages.find_one({
                "chat_id": str(pytest.stale_chat_id),
                "sender_type": "system",
            })
            return doc, inline_msg, ext_msg

        doc, inline_msg, ext_msg = _run(_run_test())
        assert doc is not None
        assert doc.get("status") == "resolved", doc
        assert doc.get("resolved_by_type") == "system", doc
        assert isinstance(doc.get("resolved_at"), datetime), doc
        # system message exists either in support_messages collection or inline
        assert (ext_msg is not None) or (inline_msg is not None), \
            "Expected system-authored message in chat history (support_messages or messages[])"
        content = (ext_msg or inline_msg).get("content", "")
        assert "automatically resolved" in content.lower() or "auto-resolved" in content.lower(), content
        assert "2 days" in content or "2+ days" in content, content


# ============================================================
# 2. Active chat <2d stays active
# ============================================================
class TestRecentChatStaysActive:
    @pytest.fixture(scope="class", autouse=True)
    def _seed(self, server_mod):
        async def _setup():
            now = datetime.utcnow()
            recent = now - timedelta(days=1)
            doc = {
                "status": "active",
                "subject": "TEST_AUTO_RESOLVE_RECENT_1D",
                "user_id": "test_user_recent_1d",
                "driver_id": None,
                "dispute_id": None,
                "messages": [],
                "created_at": recent,
                "last_message_at": recent,
            }
            r = await server_mod.db.support_chats.insert_one(doc)
            return r.inserted_id

        pytest.recent_chat_id = _run(_setup())
        yield
        try:
            _run(server_mod.db.support_chats.delete_one({"_id": pytest.recent_chat_id}))
        except Exception:
            pass

    def test_recent_chat_untouched(self, server_mod):
        async def _r():
            await server_mod.auto_resolve_stale_support()
            return await server_mod.db.support_chats.find_one({"_id": pytest.recent_chat_id})

        doc = _run(_r())
        assert doc is not None
        assert doc.get("status") == "active", \
            f"Chat idle only 1d should stay active, got: {doc.get('status')}"
        assert doc.get("resolved_at") in (None,) or "resolved_at" not in doc, \
            "resolved_at should not be set on active chats"


# ============================================================
# 3. Cascade: stale chat with dispute_id -> dispute resolved + job flag cleared
# ============================================================
class TestCascadeDisputeAndJobFlag:
    @pytest.fixture(scope="class", autouse=True)
    def _seed(self, server_mod):
        async def _setup():
            now = datetime.utcnow()
            stale = now - timedelta(days=3)
            # Seed a job with has_open_dispute=True
            job = {
                "user_id": "TEST_USER_CASCADE",
                "driver_id": "TEST_DRIVER_CASCADE",
                "status": "completed",
                "has_open_dispute": True,
                "created_at": stale,
            }
            jr = await server_mod.db.jobs.insert_one(job)
            job_id = str(jr.inserted_id)

            # Seed an open dispute linked to the job
            dispute = {
                "status": "open",
                "job_id": job_id,
                "category": "billing",
                "description": "TEST_cascade dispute should auto-resolve via chat",
                "created_at": stale,
            }
            dr = await server_mod.db.disputes.insert_one(dispute)
            dispute_id = str(dr.inserted_id)

            # Seed a stale active chat linked to the dispute
            chat = {
                "status": "active",
                "subject": "TEST_AUTO_RESOLVE_CASCADE",
                "user_id": "TEST_USER_CASCADE",
                "driver_id": "TEST_DRIVER_CASCADE",
                "dispute_id": dispute_id,
                "messages": [],
                "created_at": stale,
                "last_message_at": stale,
            }
            cr = await server_mod.db.support_chats.insert_one(chat)
            return cr.inserted_id, dr.inserted_id, jr.inserted_id

        chat_id, dispute_id, job_id = _run(_setup())
        pytest.cas_chat_id = chat_id
        pytest.cas_dispute_id = dispute_id
        pytest.cas_job_id = job_id
        yield
        async def _td():
            await server_mod.db.support_chats.delete_one({"_id": chat_id})
            await server_mod.db.support_messages.delete_many({"chat_id": str(chat_id)})
            await server_mod.db.disputes.delete_one({"_id": dispute_id})
            await server_mod.db.jobs.delete_one({"_id": job_id})
        try:
            _run(_td())
        except Exception:
            pass

    def test_cascade_resolves_dispute_and_clears_job_flag(self, server_mod):
        async def _r():
            await server_mod.auto_resolve_stale_support()
            chat = await server_mod.db.support_chats.find_one({"_id": pytest.cas_chat_id})
            dispute = await server_mod.db.disputes.find_one({"_id": pytest.cas_dispute_id})
            job = await server_mod.db.jobs.find_one({"_id": pytest.cas_job_id})
            return chat, dispute, job

        chat, dispute, job = _run(_r())

        # Chat resolved
        assert chat.get("status") == "resolved", chat
        assert chat.get("resolved_by_type") == "system", chat

        # Dispute cascade-resolved
        assert dispute is not None, "dispute missing after cascade"
        assert dispute.get("status") == "resolved", dispute
        assert dispute.get("resolved_by") == "system", dispute
        assert "Auto-resolved" in (dispute.get("resolution_notes") or ""), dispute

        # Job flag cleared (no other open disputes)
        assert job is not None
        assert job.get("has_open_dispute") is False, \
            f"Expected has_open_dispute=False after cascade, got {job.get('has_open_dispute')}"


# ============================================================
# 4. Orphan open dispute (no chat_id) >2d -> auto-resolved
# 5. Orphan open dispute (no chat_id) 1d  -> stays open
# ============================================================
class TestOrphanDisputeAutoResolve:
    @pytest.fixture(scope="class", autouse=True)
    def _seed(self, server_mod):
        async def _setup():
            now = datetime.utcnow()
            stale = now - timedelta(days=3)
            recent = now - timedelta(days=1)
            stale_d = {
                "status": "open",
                "job_id": "TEST_JOB_ORPHAN_STALE",
                "category": "other",
                "description": "TEST_orphan stale dispute >2d",
                "created_at": stale,
                # NB: no chat_id
            }
            recent_d = {
                "status": "open",
                "job_id": "TEST_JOB_ORPHAN_RECENT",
                "category": "other",
                "description": "TEST_orphan recent dispute 1d",
                "created_at": recent,
            }
            r1 = await server_mod.db.disputes.insert_one(stale_d)
            r2 = await server_mod.db.disputes.insert_one(recent_d)
            return r1.inserted_id, r2.inserted_id

        sid, rid = _run(_setup())
        pytest.orphan_stale_id = sid
        pytest.orphan_recent_id = rid
        yield
        try:
            _run(server_mod.db.disputes.delete_many({"_id": {"$in": [sid, rid]}}))
        except Exception:
            pass

    def test_orphan_stale_dispute_auto_resolved(self, server_mod):
        async def _r():
            await server_mod.auto_resolve_stale_support()
            return await server_mod.db.disputes.find_one({"_id": pytest.orphan_stale_id})

        d = _run(_r())
        assert d is not None
        assert d.get("status") == "resolved", d
        assert d.get("resolved_by") == "system", d
        assert d.get("resolution_notes") == "Auto-resolved: no activity for 2+ days.", d
        assert isinstance(d.get("resolved_at"), datetime)

    def test_orphan_recent_dispute_stays_open(self, server_mod):
        async def _r():
            await server_mod.auto_resolve_stale_support()
            return await server_mod.db.disputes.find_one({"_id": pytest.orphan_recent_id})

        d = _run(_r())
        assert d is not None
        assert d.get("status") == "open", \
            f"Orphan dispute only 1d old must remain open, got: {d.get('status')}"


# ============================================================
# 6. Scheduler registration log line
# ============================================================
class TestSchedulerRegistration:
    def test_scheduler_log_contains_auto_resolve_job(self):
        log_path = "/var/log/supervisor/backend.err.log"
        if not os.path.exists(log_path):
            pytest.skip("backend log not present")
        with open(log_path, "r", errors="ignore") as f:
            content = f.read()
        assert 'Added job "auto_resolve_stale_support"' in content, \
            "Scheduler did not register auto_resolve_stale_support job"
        assert "2-day stale support auto-resolve (30 min)" in content, \
            "Startup log missing 2-day stale support auto-resolve message"


# ============================================================
# 7. Regression: already-resolved chat is NOT re-touched
# ============================================================
class TestAlreadyResolvedNotRetouched:
    @pytest.fixture(scope="class", autouse=True)
    def _seed(self, server_mod):
        async def _setup():
            old_resolved_at = datetime.utcnow() - timedelta(days=5)
            old_lm = datetime.utcnow() - timedelta(days=10)
            doc = {
                "status": "resolved",
                "subject": "TEST_ALREADY_RESOLVED_NOT_RETOUCHED",
                "user_id": "test_user_already_resolved",
                "driver_id": None,
                "dispute_id": None,
                "messages": [],
                "created_at": old_lm,
                "last_message_at": old_lm,
                "resolved_at": old_resolved_at,
                "resolved_by_type": "admin",
                "resolved_by_id": "TEST_ADMIN_PRIOR",
            }
            r = await server_mod.db.support_chats.insert_one(doc)
            return r.inserted_id, old_resolved_at

        cid, ts = _run(_setup())
        pytest.already_resolved_id = cid
        pytest.original_resolved_at = ts
        yield
        try:
            _run(server_mod.db.support_chats.delete_one({"_id": cid}))
        except Exception:
            pass

    def test_already_resolved_not_retouched(self, server_mod):
        async def _r():
            await server_mod.auto_resolve_stale_support()
            return await server_mod.db.support_chats.find_one({"_id": pytest.already_resolved_id})

        doc = _run(_r())
        assert doc is not None
        assert doc.get("status") == "resolved"
        # resolved_by_type must still say admin (not overwritten to 'system')
        assert doc.get("resolved_by_type") == "admin", \
            f"resolved_by_type should remain 'admin', got {doc.get('resolved_by_type')}"
        # resolved_at unchanged
        ra = doc.get("resolved_at")
        assert isinstance(ra, datetime)
        # Allow microsecond-level equality (Mongo stores ms precision)
        diff = abs((ra - pytest.original_resolved_at).total_seconds())
        assert diff < 1, f"resolved_at was bumped: {ra} vs original {pytest.original_resolved_at}"


# ============================================================
# 8. Regression: manual /api/support/chats/{id}/resolve still works
# ============================================================
class TestManualResolveStillWorks:
    @pytest.fixture(scope="class", autouse=True)
    def _seed(self, api, user_token, admin_token, server_mod):
        # Ensure no pre-existing active general chat for sarah
        r = api.get(f"{BASE_URL}/api/admin/support/chats", params={"status": "active"},
                    headers=_h(admin_token), timeout=20)
        if r.status_code == 200:
            for c in r.json():
                if c.get("user_id_email") == USER_EMAIL or c.get("user_email") == USER_EMAIL:
                    api.post(f"{BASE_URL}/api/support/chats/{c['id']}/resolve",
                             headers=_h(admin_token), timeout=20)

        # Create a fresh active chat as sarah
        r = api.post(
            f"{BASE_URL}/api/support/chats",
            headers=_h(user_token),
            json={"subject": "TEST_MANUAL_RESOLVE_REGRESSION", "initial_message": "hello"},
            timeout=20,
        )
        assert r.status_code == 200, f"seed chat creation failed: {r.status_code} {r.text}"
        body = r.json()
        pytest.manual_resolve_chat_id = body["id"]
        assert body["status"] == "active", body
        yield
        # Teardown
        try:
            _run(server_mod.db.support_chats.delete_one(
                {"_id": ObjectId(pytest.manual_resolve_chat_id)}
            ))
        except Exception:
            pass

    def test_manual_resolve_endpoint(self, api, admin_token, server_mod):
        r = api.post(
            f"{BASE_URL}/api/support/chats/{pytest.manual_resolve_chat_id}/resolve",
            headers=_h(admin_token),
            timeout=20,
        )
        assert r.status_code == 200, f"manual resolve failed: {r.status_code} {r.text}"

        async def _check():
            return await server_mod.db.support_chats.find_one(
                {"_id": ObjectId(pytest.manual_resolve_chat_id)}
            )

        doc = _run(_check())
        assert doc is not None
        assert doc.get("status") == "resolved"
        assert doc.get("resolved_by_type") == "admin", \
            f"manual resolve should set resolved_by_type='admin', got {doc.get('resolved_by_type')}"
        assert isinstance(doc.get("resolved_at"), datetime)
