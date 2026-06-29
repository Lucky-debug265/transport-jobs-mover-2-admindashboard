"""
Backend tests for support chat: validates that timestamps are naive UTC ISO
strings (no Z suffix) — the frontend formatLocalTime helper relies on this
to correctly localise device time.

Also covers basic flow: user creates general support chat, admin lists &
replies, GET returns messages.
"""

import os
import pytest
import requests

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL", "").rstrip("/") or \
           os.environ.get("EXPO_BACKEND_URL", "").rstrip("/")

USER_EMAIL = "sarah@test.com"
USER_PW = "Test1234!"
ADMIN_EMAIL = "moverinfo1@gmail.com"
ADMIN_PW = "QA96LYnQizfV@NY"


def _login(email, pw, admin=False):
    path = "/api/auth/admin/login" if admin else "/api/auth/login"
    r = requests.post(f"{BASE_URL}{path}", json={"email": email, "password": pw}, timeout=30)
    assert r.status_code == 200, f"Login failed for {email}: {r.status_code} {r.text}"
    return r.json()["token"]


@pytest.fixture(scope="module")
def user_token():
    return _login(USER_EMAIL, USER_PW, admin=False)


@pytest.fixture(scope="module")
def admin_token():
    return _login(ADMIN_EMAIL, ADMIN_PW, admin=True)


@pytest.fixture(scope="module")
def chat_id(user_token):
    # Create or re-use existing general support chat as the user
    r = requests.post(
        f"{BASE_URL}/api/support/chats",
        headers={"Authorization": f"Bearer {user_token}"},
        json={"subject": "TEST_chat_timestamp_check", "initial_message": "TEST hello from sarah"},
        timeout=30,
    )
    assert r.status_code in (200, 201), f"Create chat failed: {r.status_code} {r.text}"
    return r.json()["id"]


# -- Support chat: timestamps --

def test_get_chat_returns_naive_utc_iso(user_token, chat_id):
    r = requests.get(
        f"{BASE_URL}/api/support/chats/{chat_id}",
        headers={"Authorization": f"Bearer {user_token}"},
        timeout=30,
    )
    assert r.status_code == 200, r.text
    data = r.json()
    assert "messages" in data
    assert len(data["messages"]) >= 1
    for m in data["messages"]:
        ts = m.get("created_at")
        assert isinstance(ts, str) and ts, f"Bad created_at: {ts}"
        # Backend should emit naive UTC ISO — no trailing Z or +HH:MM offset.
        assert not ts.endswith("Z"), f"Unexpected Z suffix in {ts}"
        assert "+" not in ts and not ts.endswith("00:00"), f"Unexpected zone in {ts}"
        # The frontend appends Z; verify the string is parseable when Z added
        from datetime import datetime
        try:
            datetime.fromisoformat(ts.replace("Z", ""))
        except Exception as e:
            pytest.fail(f"created_at not ISO-parseable: {ts} ({e})")


def test_send_message_and_persist(user_token, chat_id):
    r = requests.post(
        f"{BASE_URL}/api/support/chats/{chat_id}/messages",
        headers={"Authorization": f"Bearer {user_token}"},
        json={"content": "TEST user message for timestamp"},
        timeout=30,
    )
    assert r.status_code in (200, 201), r.text

    # GET back — verify last message is the new one and has naive UTC ts
    g = requests.get(
        f"{BASE_URL}/api/support/chats/{chat_id}",
        headers={"Authorization": f"Bearer {user_token}"},
        timeout=30,
    )
    assert g.status_code == 200
    msgs = g.json()["messages"]
    last = msgs[-1]
    assert "TEST user message for timestamp" in last["content"]
    assert not last["created_at"].endswith("Z")


# -- Admin: chat list + dispute list timestamps --

def test_admin_lists_active_chats_naive_utc(admin_token, chat_id):
    r = requests.get(
        f"{BASE_URL}/api/admin/support/chats?status=active",
        headers={"Authorization": f"Bearer {admin_token}"},
        timeout=30,
    )
    assert r.status_code == 200, r.text
    chats = r.json()
    assert any(c["id"] == chat_id for c in chats), "Created chat not in admin list"
    for c in chats:
        for f in ("created_at", "last_message_at"):
            ts = c.get(f)
            if ts:
                assert isinstance(ts, str) and not ts.endswith("Z"), f"{f} should be naive UTC: {ts}"


def test_admin_can_reply(admin_token, chat_id):
    r = requests.post(
        f"{BASE_URL}/api/support/chats/{chat_id}/messages",
        headers={"Authorization": f"Bearer {admin_token}"},
        json={"content": "TEST admin reply"},
        timeout=30,
    )
    assert r.status_code in (200, 201), r.text


def test_admin_disputes_naive_utc(admin_token):
    r = requests.get(
        f"{BASE_URL}/api/admin/disputes?status=open",
        headers={"Authorization": f"Bearer {admin_token}"},
        timeout=30,
    )
    assert r.status_code == 200, r.text
    for d in r.json():
        ts = d.get("created_at")
        if ts:
            assert isinstance(ts, str) and not ts.endswith("Z"), f"dispute created_at: {ts}"
