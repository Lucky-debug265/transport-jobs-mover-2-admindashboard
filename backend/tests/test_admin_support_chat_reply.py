"""
Regression: Admin must be able to reply on a support chat.

Root cause matrix:
  1) Axios interceptor previously only sent admin token when URL contained
     '/admin'.  So POST /api/support/chats/{id}/messages went out
     unauthenticated (or with a stale user token) -> 401.
  2) useAuthStore.user was not hydrated on admin login, so support-chat.tsx
     read myType='user' by default -> isMine computed against the wrong id.

This test only covers layer (1) — the backend must accept an admin's
bearer token on the shared /support/* endpoints. Layer (2) is verified via
Playwright.
"""
import os
import time
import pytest
import requests

BASE_URL = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/")
API = f"{BASE_URL}/api"

ADMIN_EMAIL = "moverinfo1@gmail.com"
ADMIN_PASSWORD = "QA96LYnQizfV@NY"
USER_EMAIL = "sarah@test.com"
USER_PASSWORD = "Test1234!"


# ---------- fixtures ----------
@pytest.fixture(scope="module")
def user_token():
    r = requests.post(f"{API}/auth/login",
                      json={"email": USER_EMAIL, "password": USER_PASSWORD}, timeout=20)
    assert r.status_code == 200, r.text
    return r.json()["token"]


@pytest.fixture(scope="module")
def admin_token():
    r = requests.post(f"{API}/auth/admin/login",
                      json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD}, timeout=20)
    assert r.status_code == 200, r.text
    data = r.json()
    assert "token" in data
    assert data["admin"]["email"] == ADMIN_EMAIL
    return data["token"]


@pytest.fixture(scope="module")
def seeded_chat(user_token):
    """A support chat opened by the user, so admin can reply into it."""
    subject = f"TEST_admin_reply_{int(time.time())}"
    r = requests.post(
        f"{API}/support/chats",
        json={"subject": subject, "initial_message": "TEST seed message from user"},
        headers={"Authorization": f"Bearer {user_token}"},
        timeout=20,
    )
    assert r.status_code in (200, 201), r.text
    chat = r.json()
    assert "id" in chat
    return chat


# ---------- auth ----------
class TestAdminAuth:
    def test_admin_login_returns_token_and_admin(self, admin_token):
        # covered by fixture; add a smoke assertion
        assert isinstance(admin_token, str) and len(admin_token) > 20


# ---------- support chat cross-role ----------
class TestAdminSupportReply:
    def test_admin_can_list_support_chats(self, admin_token):
        r = requests.get(f"{API}/admin/support/chats",
                         params={"status": "active"},
                         headers={"Authorization": f"Bearer {admin_token}"},
                         timeout=20)
        assert r.status_code == 200, r.text
        assert isinstance(r.json(), list)

    def test_admin_can_get_support_chat_detail(self, admin_token, seeded_chat):
        r = requests.get(f"{API}/support/chats/{seeded_chat['id']}",
                         headers={"Authorization": f"Bearer {admin_token}"},
                         timeout=20)
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["id"] == seeded_chat["id"]
        assert isinstance(body.get("messages"), list)

    def test_admin_posts_reply_returns_200_not_401(self, admin_token, seeded_chat):
        """THE regression: previously this returned 401 because the axios
        interceptor stripped the admin token for non-/admin URLs."""
        content = f"TEST_admin_reply_{int(time.time())}"
        r = requests.post(
            f"{API}/support/chats/{seeded_chat['id']}/messages",
            json={"content": content, "photos": []},
            headers={"Authorization": f"Bearer {admin_token}"},
            timeout=20,
        )
        assert r.status_code == 200, f"expected 200, got {r.status_code}: {r.text}"

        # Persistence check: GET chat and ensure our message + admin sender_type
        g = requests.get(f"{API}/support/chats/{seeded_chat['id']}",
                         headers={"Authorization": f"Bearer {admin_token}"},
                         timeout=20)
        assert g.status_code == 200, g.text
        msgs = g.json().get("messages", [])
        mine = [m for m in msgs if m.get("content") == content]
        assert mine, f"admin reply not persisted; messages={msgs}"
        assert mine[0]["sender_type"] == "admin", mine[0]

    def test_user_still_receives_admin_reply(self, user_token, admin_token, seeded_chat):
        """Regression from the interceptor change — user's own token should
        still work on /support/*."""
        r = requests.get(f"{API}/support/chats/{seeded_chat['id']}",
                         headers={"Authorization": f"Bearer {user_token}"},
                         timeout=20)
        assert r.status_code == 200, r.text
        msgs = r.json().get("messages", [])
        assert any(m.get("sender_type") == "admin" for m in msgs), \
            "user should see admin reply in the same chat"

    def test_user_can_still_send_message(self, user_token, seeded_chat):
        content = f"TEST_user_reply_{int(time.time())}"
        r = requests.post(
            f"{API}/support/chats/{seeded_chat['id']}/messages",
            json={"content": content, "photos": []},
            headers={"Authorization": f"Bearer {user_token}"},
            timeout=20,
        )
        assert r.status_code == 200, r.text


class TestUnauthorizedIsStill401:
    """Sanity: /support/* still requires auth (regression guard)."""
    def test_no_token_returns_401(self, seeded_chat):
        r = requests.post(
            f"{API}/support/chats/{seeded_chat['id']}/messages",
            json={"content": "no auth", "photos": []},
            timeout=20,
        )
        assert r.status_code in (401, 403), r.text
