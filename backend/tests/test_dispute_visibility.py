"""Regression: when a user (or driver) clicks Report a Problem on a job, the
resulting dispute support chat must be visible ONLY to the opener + admin.
The OTHER party of the job must not see the chat in their list, must not be
able to fetch it directly, and must not receive bell notifications for its
messages.
"""

import os
import time
import uuid
import pytest
import requests
from datetime import datetime

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL", "").rstrip("/")
assert BASE_URL, "EXPO_PUBLIC_BACKEND_URL not set"
API = f"{BASE_URL}/api"


def login_user(email: str, password: str, admin: bool = False) -> str:
    path = "/auth/admin/login" if admin else "/auth/login"
    for _ in range(6):
        r = requests.post(f"{API}{path}", json={"email": email, "password": password}, timeout=15)
        if r.status_code == 200:
            return r.json()["token"]
        if r.status_code == 429:
            time.sleep(12)
            continue
        raise AssertionError(f"login failed {r.status_code}: {r.text}")
    raise AssertionError("rate-limited too long")


@pytest.fixture(scope="module")
def tokens():
    return {
        "user": login_user("sarah@test.com", "Test1234!"),
        "driver": login_user("james@test.com", "Test1234!"),
        "admin": login_user("moverinfo1@gmail.com", "QA96LYnQizfV@NY", admin=True),
    }


def auth(token: str):
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture(scope="module")
def accepted_paid_job(tokens):
    """Find a job with an assigned driver, then resolve any open dispute on it
    so the test can open a fresh one. This keeps the test isolated and rerunnable."""
    r = requests.get(f"{API}/jobs", headers=auth(tokens["user"]), timeout=15)
    assert r.status_code == 200
    jobs = r.json()
    candidate = None
    for j in jobs:
        if j.get("assigned_driver_id"):
            candidate = j
            break
    if not candidate:
        pytest.skip("No job with assigned driver available — seed data needed.")

    # Resolve any open dispute on this job so we can open a fresh one
    job_id = candidate["id"]
    disputes = requests.get(
        f"{API}/admin/disputes?status=open",
        headers=auth(tokens["admin"]),
        timeout=15,
    ).json()
    for d in disputes:
        if d.get("job_id") == job_id:
            requests.post(
                f"{API}/admin/disputes/{d['id']}/resolve",
                headers=auth(tokens["admin"]),
                json={"resolution_notes": "auto-resolved for test"},
                timeout=15,
            )
    return candidate


class TestDisputeChatPrivacy:
    def test_user_reports_problem_creates_private_chat(self, tokens, accepted_paid_job):
        job_id = accepted_paid_job["id"]
        desc = f"Privacy test {uuid.uuid4().hex[:6]}"
        r = requests.post(
            f"{API}/jobs/{job_id}/disputes",
            headers=auth(tokens["user"]),
            json={"description": desc, "photos": []},
            timeout=20,
        )
        assert r.status_code in (200, 201), r.text
        body = r.json()
        chat_id = body.get("chat_id") or body.get("id")
        # The endpoint returns a dispute payload; fetch the linked chat via the
        # user's my-chats list.
        my = requests.get(f"{API}/support/my-chats?status=active", headers=auth(tokens["user"]), timeout=15)
        assert my.status_code == 200
        mine = [c for c in my.json() if c.get("subject", "").startswith("Privacy test")]
        assert mine, "User who opened the dispute should see the chat in their list"
        chat = mine[0]
        chat_id = chat["id"]
        assert chat["user_id"], "user_id set on chat"
        assert chat["driver_id"] in (None, ""), f"driver_id MUST be empty for a user-opened dispute, got {chat['driver_id']!r}"
        # Persist for follow-up tests
        TestDisputeChatPrivacy.user_chat_id = chat_id

    def test_driver_does_not_see_chat_in_their_list(self, tokens):
        my = requests.get(f"{API}/support/my-chats?status=active", headers=auth(tokens["driver"]), timeout=15)
        assert my.status_code == 200
        ids = [c["id"] for c in my.json()]
        assert TestDisputeChatPrivacy.user_chat_id not in ids, (
            "Driver MUST NOT see the user-opened dispute chat in their support list"
        )

    def test_driver_cannot_open_chat_directly(self, tokens):
        r = requests.get(
            f"{API}/support/chats/{TestDisputeChatPrivacy.user_chat_id}",
            headers=auth(tokens["driver"]),
            timeout=15,
        )
        assert r.status_code == 403, f"Expected 403 forbidden for non-opener, got {r.status_code}: {r.text}"

    def test_driver_cannot_post_to_chat(self, tokens):
        r = requests.post(
            f"{API}/support/chats/{TestDisputeChatPrivacy.user_chat_id}/messages",
            headers=auth(tokens["driver"]),
            json={"content": "should be blocked", "photos": []},
            timeout=15,
        )
        assert r.status_code == 403

    def test_admin_can_see_and_reply(self, tokens):
        r = requests.get(
            f"{API}/support/chats/{TestDisputeChatPrivacy.user_chat_id}",
            headers=auth(tokens["admin"]),
            timeout=15,
        )
        assert r.status_code == 200
        # Admin reply works
        r2 = requests.post(
            f"{API}/support/chats/{TestDisputeChatPrivacy.user_chat_id}/messages",
            headers=auth(tokens["admin"]),
            json={"content": "Admin reply for privacy test", "photos": []},
            timeout=15,
        )
        assert r2.status_code in (200, 201)

    def test_driver_does_not_get_bell_notification(self, tokens):
        """Admin just replied. Driver's notifications must not include this chat."""
        r = requests.get(f"{API}/user/notifications", headers=auth(tokens["driver"]), timeout=15)
        assert r.status_code == 200
        notifs = r.json() if isinstance(r.json(), list) else r.json().get("notifications", [])
        offending = [n for n in notifs if n.get("chat_id") == TestDisputeChatPrivacy.user_chat_id]
        assert not offending, (
            f"Driver received bell notifications for a chat they aren't party to: {offending}"
        )
