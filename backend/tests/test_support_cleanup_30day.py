"""
Backend tests for 30-day support cleanup + admin resolve flow.

Covers (per review request):
 - POST /api/support/chats/{chat_id}/resolve as ADMIN flips status=resolved,
   sets resolved_at + resolved_by_type='admin', cascade-resolves linked dispute.
 - Admin can POST a message via /api/support/chats/{chat_id}/messages (sender_type=admin).
 - cleanup_old_resolved_support deletes resolved chats > 30d, leaves chats < 30d intact.
 - Same for disputes collection.
 - Open (status != resolved) chats / disputes are unaffected.
 - Scheduler log line confirms 'cleanup_old_resolved_support' is registered.
"""

import os
import sys
import time
import asyncio
import pytest
import requests
from datetime import datetime, timedelta
from bson import ObjectId

# allow `from server import ...`
sys.path.insert(0, "/app/backend")

BASE_URL = (
    os.environ.get("EXPO_PUBLIC_BACKEND_URL")
    or os.environ.get("EXPO_BACKEND_URL")
    or ""
).rstrip("/")
assert BASE_URL, "EXPO_PUBLIC_BACKEND_URL not set"

USER_EMAIL = "sarah@test.com"
DRIVER_EMAIL = "james@test.com"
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


# ---------- direct DB handle (shares the same DB as the live server) ----------
@pytest.fixture(scope="session")
def server_db():
    """Import the live server's `db` handle so we can backdate resolved_at + call cleanup."""
    import server  # /app/backend/server.py
    return server


# ---------- helpers ----------
def _cleanup_admin_active_general(api, admin_token, user_id):
    """Resolve any pre-existing active general chat for given user_id."""
    r = api.get(f"{BASE_URL}/api/admin/support/chats", params={"status": "active"},
                headers=_h(admin_token), timeout=20)
    if r.status_code != 200:
        return
    for c in r.json():
        if c.get("user_id") == user_id and not c.get("job_id_short"):
            api.post(f"{BASE_URL}/api/support/chats/{c['id']}/resolve",
                     headers=_h(admin_token), timeout=20)


# ============================================================
# 1. ADMIN can post a message + ADMIN can resolve (resolved_by_type='admin')
# ============================================================
class TestAdminResolveFlow:
    @pytest.fixture(scope="class", autouse=True)
    def _seed_chat(self, api, user_token, admin_token):
        # Find sarah's user_id first by creating + reading a chat
        # Pre-clean any active general chat for sarah
        r = api.post(
            f"{BASE_URL}/api/support/chats",
            headers=_h(user_token),
            json={"subject": "cleanup-test", "initial_message": "hi"},
            timeout=20,
        )
        assert r.status_code == 200, f"seed failed: {r.status_code} {r.text}"
        body = r.json()
        pytest.cleanup_chat_id = body["id"]
        pytest.cleanup_chat_user_id = body["user_id"]
        # If the chat was reused & already resolved we need a fresh one - but
        # POST returns active so we're fine.
        assert body["status"] == "active", body
        yield

    def test_admin_posts_message_in_active_chat(self, api, admin_token):
        r = api.post(
            f"{BASE_URL}/api/support/chats/{pytest.cleanup_chat_id}/messages",
            headers=_h(admin_token),
            json={"content": "Admin reply for cleanup test"},
            timeout=20,
        )
        assert r.status_code == 200, f"{r.status_code} {r.text}"
        body = r.json()
        assert body["sender_type"] == "admin", body
        assert body["content"] == "Admin reply for cleanup test", body
        # verify persisted via GET
        g = api.get(f"{BASE_URL}/api/support/chats/{pytest.cleanup_chat_id}",
                    headers=_h(admin_token), timeout=20)
        assert g.status_code == 200
        msgs = g.json().get("messages", [])
        admin_msgs = [m for m in msgs if m.get("sender_type") == "admin"]
        assert any(m["content"] == "Admin reply for cleanup test" for m in admin_msgs), msgs

    def test_admin_resolves_chat(self, api, admin_token, server_db):
        r = api.post(
            f"{BASE_URL}/api/support/chats/{pytest.cleanup_chat_id}/resolve",
            headers=_h(admin_token),
            timeout=20,
        )
        assert r.status_code == 200, f"{r.status_code} {r.text}"
        # Verify mongo state: status=resolved, resolved_by_type=admin, resolved_at is set
        async def _check():
            doc = await server_db.db.support_chats.find_one(
                {"_id": ObjectId(pytest.cleanup_chat_id)}
            )
            return doc

        doc = asyncio.get_event_loop().run_until_complete(_check())
        assert doc is not None, "chat doc missing after resolve"
        assert doc.get("status") == "resolved", doc
        assert doc.get("resolved_by_type") == "admin", doc
        assert isinstance(doc.get("resolved_at"), datetime), doc

    def test_admin_cannot_post_after_resolve(self, api, admin_token):
        r = api.post(
            f"{BASE_URL}/api/support/chats/{pytest.cleanup_chat_id}/messages",
            headers=_h(admin_token),
            json={"content": "should be rejected"},
            timeout=20,
        )
        assert r.status_code == 400, f"expected 400 after resolve, got {r.status_code} {r.text}"


# ============================================================
# 2. cleanup_old_resolved_support — chats branch
# ============================================================
class TestCleanupChats:
    """Directly seed 2 resolved chats (one >30d old, one fresh) and call the function."""

    @pytest.fixture(scope="class", autouse=True)
    def _seed(self, server_db):
        async def _setup():
            now = datetime.utcnow()
            old = now - timedelta(days=31)
            fresh = now - timedelta(days=2)
            old_doc = {
                "status": "resolved",
                "resolved_at": old,
                "resolved_by_type": "admin",
                "subject": "TEST_OLD_CHAT_30d_cleanup",
                "user_id": "test_user_old",
                "driver_id": None,
                "dispute_id": None,
                "messages": [],
                "created_at": old,
                "last_message_at": old,
            }
            fresh_doc = {
                "status": "resolved",
                "resolved_at": fresh,
                "resolved_by_type": "admin",
                "subject": "TEST_FRESH_CHAT_30d_cleanup",
                "user_id": "test_user_fresh",
                "driver_id": None,
                "dispute_id": None,
                "messages": [],
                "created_at": fresh,
                "last_message_at": fresh,
            }
            active_doc = {
                "status": "active",
                "resolved_at": None,
                "subject": "TEST_ACTIVE_CHAT_should_survive",
                "user_id": "test_user_active",
                "driver_id": None,
                "dispute_id": None,
                "messages": [],
                "created_at": old,  # old created but never resolved
                "last_message_at": old,
            }
            r1 = await server_db.db.support_chats.insert_one(old_doc)
            r2 = await server_db.db.support_chats.insert_one(fresh_doc)
            r3 = await server_db.db.support_chats.insert_one(active_doc)
            return r1.inserted_id, r2.inserted_id, r3.inserted_id

        old_id, fresh_id, active_id = asyncio.get_event_loop().run_until_complete(_setup())
        pytest.old_chat_id = old_id
        pytest.fresh_chat_id = fresh_id
        pytest.active_chat_id = active_id
        yield
        # Teardown: remove anything still around
        async def _teardown():
            await server_db.db.support_chats.delete_many({
                "_id": {"$in": [old_id, fresh_id, active_id]}
            })
        try:
            asyncio.get_event_loop().run_until_complete(_teardown())
        except Exception:
            pass

    def test_cleanup_deletes_old_resolved_chat(self, server_db):
        async def _run():
            await server_db.cleanup_old_resolved_support()
            old = await server_db.db.support_chats.find_one({"_id": pytest.old_chat_id})
            fresh = await server_db.db.support_chats.find_one({"_id": pytest.fresh_chat_id})
            active = await server_db.db.support_chats.find_one({"_id": pytest.active_chat_id})
            return old, fresh, active

        old, fresh, active = asyncio.get_event_loop().run_until_complete(_run())
        # Soft-delete semantics: the cleanup job now flags rows via
        # `archived_at` instead of hard-deleting them. The list endpoints
        # filter archived rows out, so from the user/admin perspective
        # they still disappear after 30 days.
        assert old is not None, "old resolved chat must remain in DB (soft-delete only)"
        assert isinstance(old.get("archived_at"), datetime), (
            f"old resolved chat (>30d) should have archived_at set, got: {old}"
        )
        assert fresh is not None, "fresh resolved chat (<30d) must NOT be archived"
        assert fresh.get("archived_at") is None or "archived_at" not in fresh, (
            f"fresh resolved chat wrongly archived: {fresh}"
        )
        assert active is not None, "active chat must NOT be touched by cleanup"
        assert active.get("status") == "active"
        assert active.get("archived_at") is None or "archived_at" not in active


# ============================================================
# 3. cleanup_old_resolved_support — disputes branch
# ============================================================
class TestCleanupDisputes:
    @pytest.fixture(scope="class", autouse=True)
    def _seed(self, server_db):
        async def _setup():
            now = datetime.utcnow()
            old = now - timedelta(days=45)
            fresh = now - timedelta(days=5)
            old_d = {
                "status": "resolved",
                "resolved_at": old,
                "resolved_by": "admin_test",
                "job_id": "TEST_JOB_OLD",
                "category": "billing",
                "description": "TEST_old dispute >30d",
                "created_at": old,
            }
            fresh_d = {
                "status": "resolved",
                "resolved_at": fresh,
                "resolved_by": "admin_test",
                "job_id": "TEST_JOB_FRESH",
                "category": "billing",
                "description": "TEST_fresh dispute <30d",
                "created_at": fresh,
            }
            open_d = {
                "status": "open",
                "resolved_at": None,
                "job_id": "TEST_JOB_OPEN",
                "category": "billing",
                "description": "TEST_open dispute should survive",
                "created_at": old,
            }
            r1 = await server_db.db.disputes.insert_one(old_d)
            r2 = await server_db.db.disputes.insert_one(fresh_d)
            r3 = await server_db.db.disputes.insert_one(open_d)
            return r1.inserted_id, r2.inserted_id, r3.inserted_id

        old_id, fresh_id, open_id = asyncio.get_event_loop().run_until_complete(_setup())
        pytest.old_dispute_id = old_id
        pytest.fresh_dispute_id = fresh_id
        pytest.open_dispute_id = open_id
        yield
        async def _teardown():
            await server_db.db.disputes.delete_many({
                "_id": {"$in": [old_id, fresh_id, open_id]}
            })
        try:
            asyncio.get_event_loop().run_until_complete(_teardown())
        except Exception:
            pass

    def test_cleanup_deletes_old_resolved_dispute(self, server_db):
        async def _run():
            await server_db.cleanup_old_resolved_support()
            old = await server_db.db.disputes.find_one({"_id": pytest.old_dispute_id})
            fresh = await server_db.db.disputes.find_one({"_id": pytest.fresh_dispute_id})
            open_d = await server_db.db.disputes.find_one({"_id": pytest.open_dispute_id})
            return old, fresh, open_d

        old, fresh, open_d = asyncio.get_event_loop().run_until_complete(_run())
        # Soft-delete: rows remain in DB but are stamped `archived_at`.
        assert old is not None, "old resolved dispute must remain (soft-delete only)"
        assert isinstance(old.get("archived_at"), datetime), (
            f"old resolved dispute (>30d) should have archived_at set: {old}"
        )
        assert fresh is not None, "fresh resolved dispute (<30d) must remain unarchived"
        assert fresh.get("archived_at") is None or "archived_at" not in fresh
        assert open_d is not None, "open dispute (status=open) must NOT be archived"
        assert open_d.get("status") == "open"
        assert open_d.get("archived_at") is None or "archived_at" not in open_d


# ============================================================
# 4. Scheduler registration log line
# ============================================================
class TestSchedulerRegistration:
    def test_scheduler_log_contains_cleanup_job(self):
        log_path = "/var/log/supervisor/backend.err.log"
        if not os.path.exists(log_path):
            pytest.skip("backend log not present")
        with open(log_path, "r", errors="ignore") as f:
            content = f.read()
        assert (
            'Added job "cleanup_old_resolved_support"' in content
            or "+ 30-day support cleanup (hourly)" in content
        ), "Scheduler did not register cleanup_old_resolved_support job"
