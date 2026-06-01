"""
Backend tests for the new "Start Chat" feature (general support chats).
Covers:
 - Auth gating on POST /api/support/chats
 - User starts a general chat (response shape + system+initial messages)
 - Idempotency (same user => same active chat id)
 - Driver starts a general chat
 - Admin sees both general chats in /api/admin/support/chats?status=active
 - Resolve flow + new chat can be started after resolve
 - Regression: existing job-linked dispute creation + admin disputes list
"""

import os
import time
import pytest
import requests

BASE_URL = (os.environ.get("EXPO_PUBLIC_BACKEND_URL") or os.environ.get("EXPO_BACKEND_URL") or "").rstrip("/")
assert BASE_URL, "EXPO_PUBLIC_BACKEND_URL not set"

USER_EMAIL = "sarah@test.com"
DRIVER_EMAIL = "james@test.com"
USER_PASSWORD = "Test1234!"
ADMIN_EMAIL = "moverinfo1@gmail.com"
ADMIN_PASSWORD = "QA96LYnQizfV@NY"


# ---------- shared session + token cache (login is rate-limited) ----------
@pytest.fixture(scope="session")
def api():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    return s


def _login(api, email, password, admin=False):
    path = "/api/auth/admin/login" if admin else "/api/auth/login"
    # naive retry to absorb rate-limit / transient errors
    last = None
    for i in range(4):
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
def driver_token(api):
    return _login(api, DRIVER_EMAIL, USER_PASSWORD)


@pytest.fixture(scope="session")
def admin_token(api):
    return _login(api, ADMIN_EMAIL, ADMIN_PASSWORD, admin=True)


def _h(token):
    return {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}


# ============== 1. AUTH GATING ==============
class TestAuthGating:
    def test_anonymous_create_chat_returns_401(self, api):
        r = api.post(f"{BASE_URL}/api/support/chats", json={"subject": "x"})
        assert r.status_code in (401, 403), f"expected 401/403, got {r.status_code} {r.text}"
        # Spec says 401
        # We don't hard-fail on 403 - both indicate auth gating works, but log mismatch
        assert r.status_code == 401, f"Spec expects 401 for anonymous, got {r.status_code}: {r.text}"

    def test_admin_create_chat_returns_403(self, api, admin_token):
        r = api.post(
            f"{BASE_URL}/api/support/chats",
            headers=_h(admin_token),
            json={"subject": "Admin should be blocked"},
        )
        assert r.status_code == 403, f"expected 403, got {r.status_code} {r.text}"


# ============== Helpers to reset DB state for idempotency / resolve tests ==============
def _resolve_all_active_general_chats_for_user(api, admin_token, user_id=None, driver_id=None):
    """Best-effort cleanup: as admin, resolve any pre-existing active general chats for given party."""
    r = api.get(f"{BASE_URL}/api/admin/support/chats", params={"status": "active"}, headers=_h(admin_token), timeout=20)
    if r.status_code != 200:
        return
    for c in r.json():
        if c.get("job_id_short"):  # only general (unlinked) chats
            continue
        if user_id and c.get("user_id") == user_id:
            api.post(f"{BASE_URL}/api/support/chats/{c['id']}/resolve", headers=_h(admin_token), timeout=20)
        if driver_id and c.get("driver_id") == driver_id:
            api.post(f"{BASE_URL}/api/support/chats/{c['id']}/resolve", headers=_h(admin_token), timeout=20)


# ============== 2/3. USER CREATE + IDEMPOTENCY ==============
class TestUserChat:
    """We deliberately group these in one class so they share state via class attributes."""

    @pytest.fixture(scope="class", autouse=True)
    def _cleanup_before(self, api, admin_token):
        # Clean any pre-existing active general chat for sarah and james
        # First find their user_ids by triggering a quick lookup via admin list
        r = api.get(f"{BASE_URL}/api/admin/support/chats", headers=_h(admin_token), timeout=20)
        if r.status_code == 200:
            for c in r.json():
                if not c.get("job_id_short") and c.get("status") == "active":
                    api.post(f"{BASE_URL}/api/support/chats/{c['id']}/resolve",
                             headers=_h(admin_token), timeout=20)
        yield

    def test_user_creates_general_chat(self, api, user_token):
        payload = {"subject": "Account help", "initial_message": "Hi admin"}
        r = api.post(f"{BASE_URL}/api/support/chats", headers=_h(user_token), json=payload, timeout=20)
        assert r.status_code == 200, f"{r.status_code} {r.text}"
        body = r.json()
        # Save for later tests
        pytest.user_chat_id = body["id"]
        pytest.user_chat_user_id = body["user_id"]
        # Field validations
        assert body["status"] == "active", body
        assert body["subject"] == "Account help", body
        assert body["job_id_short"] == "", body
        assert body["dispute_id"] is None, body
        assert body["user_id"], body
        assert body["driver_id"] is None, body
        assert body["unread_admin"] == 1, body

    def test_user_chat_has_system_and_initial_message(self, api, user_token):
        chat_id = pytest.user_chat_id
        r = api.get(f"{BASE_URL}/api/support/chats/{chat_id}", headers=_h(user_token), timeout=20)
        assert r.status_code == 200, f"{r.status_code} {r.text}"
        body = r.json()
        msgs = body.get("messages", [])
        assert len(msgs) == 2, f"expected 2 messages (system+initial), got {len(msgs)}: {msgs}"
        # system first
        assert msgs[0]["sender_type"] == "system", msgs[0]
        assert "started a support chat" in msgs[0]["content"], msgs[0]
        assert "Sarah Johnson" in msgs[0]["content"] or msgs[0]["content"].lower().startswith("sarah"), msgs[0]
        # initial
        assert msgs[1]["sender_type"] == "user", msgs[1]
        assert msgs[1]["content"] == "Hi admin", msgs[1]

    def test_idempotent_returns_same_chat(self, api, user_token):
        # different subject – should still return same active chat id
        r = api.post(
            f"{BASE_URL}/api/support/chats",
            headers=_h(user_token),
            json={"subject": "Different subject", "initial_message": "second call"},
            timeout=20,
        )
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["id"] == pytest.user_chat_id, f"expected same id (idempotent), got {body['id']} vs {pytest.user_chat_id}"
        # Subject should remain the original (since we re-use)
        assert body["subject"] == "Account help", body


# ============== 4. DRIVER CREATE ==============
class TestDriverChat:
    def test_driver_creates_general_chat(self, api, driver_token):
        payload = {"subject": "Vehicle issue", "initial_message": "Need help"}
        r = api.post(f"{BASE_URL}/api/support/chats", headers=_h(driver_token), json=payload, timeout=20)
        assert r.status_code == 200, f"{r.status_code} {r.text}"
        body = r.json()
        pytest.driver_chat_id = body["id"]
        pytest.driver_chat_driver_id = body["driver_id"]
        assert body["status"] == "active"
        assert body["subject"] == "Vehicle issue"
        assert body["driver_id"], body
        assert body["user_id"] is None, body
        assert body["job_id_short"] == "", body
        assert body["dispute_id"] is None, body


# ============== 5. ADMIN LISTS ==============
class TestAdminList:
    def test_admin_sees_both_general_chats(self, api, admin_token):
        r = api.get(
            f"{BASE_URL}/api/admin/support/chats",
            params={"status": "active"},
            headers=_h(admin_token),
            timeout=20,
        )
        assert r.status_code == 200, r.text
        items = r.json()
        ids = {c["id"] for c in items}
        assert pytest.user_chat_id in ids, f"user chat missing from admin list. ids={ids}"
        assert pytest.driver_chat_id in ids, f"driver chat missing from admin list. ids={ids}"

        user_chat = next(c for c in items if c["id"] == pytest.user_chat_id)
        driver_chat = next(c for c in items if c["id"] == pytest.driver_chat_id)

        # General chats have empty job_id_short
        assert user_chat["job_id_short"] == "", user_chat
        assert driver_chat["job_id_short"] == "", driver_chat

        # User-initiated chat -> driver_name should be "—"
        assert driver_chat["user_name"] == "—", f"driver chat user_name should be '—', got {driver_chat['user_name']!r}"
        # Driver-initiated chat -> user_name should be "—"
        assert user_chat["driver_name"] == "—", f"user chat driver_name should be '—', got {user_chat['driver_name']!r}"

    def test_admin_sees_dispute_linked_chats_have_job_id_short(self, api, admin_token):
        # not required to exist; just verify when they do, they have job_id_short set
        r = api.get(f"{BASE_URL}/api/admin/support/chats", headers=_h(admin_token), timeout=20)
        assert r.status_code == 200
        for c in r.json():
            if c.get("dispute_id"):
                assert c.get("job_id_short"), f"dispute-linked chat missing job_id_short: {c}"


# ============== 6. RESOLVE FLOW ==============
class TestResolveFlow:
    def test_admin_resolves_user_chat(self, api, admin_token):
        r = api.post(
            f"{BASE_URL}/api/support/chats/{pytest.user_chat_id}/resolve",
            headers=_h(admin_token),
            timeout=20,
        )
        assert r.status_code == 200, f"{r.status_code} {r.text}"

    def test_resolved_chat_in_resolved_list(self, api, admin_token):
        r = api.get(
            f"{BASE_URL}/api/admin/support/chats",
            params={"status": "resolved"},
            headers=_h(admin_token),
            timeout=20,
        )
        assert r.status_code == 200
        ids = {c["id"] for c in r.json()}
        assert pytest.user_chat_id in ids, f"resolved chat missing from resolved list. ids={ids}"

    def test_user_can_create_new_chat_after_resolve(self, api, user_token):
        r = api.post(
            f"{BASE_URL}/api/support/chats",
            headers=_h(user_token),
            json={"subject": "Brand new question", "initial_message": "another one"},
            timeout=20,
        )
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["id"] != pytest.user_chat_id, f"expected new chat, got same id {body['id']}"
        assert body["status"] == "active"
        assert body["subject"] == "Brand new question"
        pytest.user_chat_id_2 = body["id"]


# ============== 7. REGRESSION ==============
class TestRegression:
    def test_admin_disputes_list_open(self, api, admin_token):
        r = api.get(
            f"{BASE_URL}/api/admin/disputes",
            params={"status": "open"},
            headers=_h(admin_token),
            timeout=20,
        )
        assert r.status_code == 200, f"{r.status_code} {r.text}"
        assert isinstance(r.json(), list), r.text

    def test_job_dispute_creation_requires_job(self, api, user_token):
        """Sanity ping: hitting the dispute endpoint without a valid job should not 500.
        Full happy-path requires a completed job we can't create here without disrupting prod data."""
        r = api.post(
            f"{BASE_URL}/api/jobs/000000000000000000000000/disputes",
            headers=_h(user_token),
            json={"category": "billing", "description": "test"},
            timeout=20,
        )
        assert r.status_code in (400, 403, 404), f"unexpected status {r.status_code}: {r.text}"
