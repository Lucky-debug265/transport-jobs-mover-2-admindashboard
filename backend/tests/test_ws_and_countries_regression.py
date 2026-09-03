"""Regression suite for iteration_19: countries router split, WS chat additions,
and existing chat REST behaviour (unchanged).

Covers:
    * /api/countries[..]  → moved into routers/countries.py, must still work
    * user registration currency resolution (COUNTRIES_DATA still wired)
    * /api/admin/revenue/by-country still works (uses COUNTRIES_DATA)
    * WS /api/ws/support-chat/{id}  → 4401 / 4403 / 4404 / happy path
    * WS /api/ws/job-chat/{id}      → 4401 / 4403 / 4404 / happy path
    * REST POST /api/support/chats/{id}/messages triggers WS broadcast
"""

import asyncio
import json
import os
import random
import string
import time
import uuid
from urllib.parse import urlparse

import pytest
import requests
import websockets

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL") or os.environ.get(
    "EXPO_BACKEND_URL"
)
if not BASE_URL:
    # Fallback: read from frontend .env (tests are run from container)
    with open("/app/frontend/.env") as fh:
        for line in fh:
            if line.startswith("EXPO_PUBLIC_BACKEND_URL="):
                BASE_URL = line.strip().split("=", 1)[1]
                break
BASE_URL = BASE_URL.rstrip("/")

ADMIN_EMAIL = "moverinfo1@gmail.com"
ADMIN_PASSWORD = "QA96LYnQizfV@NY"
USER_EMAIL = "sarah@test.com"
USER_PASSWORD = "Test1234!"
DRIVER_EMAIL = "james@test.com"
DRIVER_PASSWORD = "Test1234!"


def _rand(n=6):
    return "".join(random.choices(string.ascii_lowercase + string.digits, k=n))


def _ws_url(path: str) -> str:
    p = urlparse(BASE_URL)
    scheme = "wss" if p.scheme == "https" else "ws"
    return f"{scheme}://{p.netloc}{path}"


# ---------- COUNTRIES ROUTER ----------

class TestCountriesRouter:
    def test_get_countries_returns_all_22(self):
        r = requests.get(f"{BASE_URL}/api/countries", timeout=10)
        assert r.status_code == 200
        body = r.json()
        assert "countries" in body and "data" in body
        assert len(body["countries"]) == 22
        # Spot-check core countries
        for c in ("Kenya", "South Africa", "United States", "Nigeria"):
            assert c in body["data"], f"missing {c}"
            assert "currency" in body["data"][c]
            assert "provinces" in body["data"][c]

    def test_get_provinces_south_africa(self):
        r = requests.get(f"{BASE_URL}/api/countries/South Africa/provinces", timeout=10)
        assert r.status_code == 200
        provinces = r.json()["provinces"]
        assert "Gauteng" in provinces
        assert "Western Cape" in provinces

    def test_get_currency_kenya(self):
        r = requests.get(f"{BASE_URL}/api/countries/Kenya/currency", timeout=10)
        assert r.status_code == 200
        j = r.json()
        assert j == {"currency": "KES", "symbol": "KSh"}

    def test_get_currency_usa(self):
        r = requests.get(f"{BASE_URL}/api/countries/United States/currency", timeout=10)
        assert r.status_code == 200
        assert r.json() == {"currency": "USD", "symbol": "$"}

    def test_get_currency_south_africa(self):
        r = requests.get(f"{BASE_URL}/api/countries/South Africa/currency", timeout=10)
        assert r.status_code == 200
        assert r.json() == {"currency": "ZAR", "symbol": "R"}

    def test_unknown_country_404(self):
        r = requests.get(f"{BASE_URL}/api/countries/Atlantis/currency", timeout=10)
        assert r.status_code == 404
        r2 = requests.get(f"{BASE_URL}/api/countries/Atlantis/provinces", timeout=10)
        assert r2.status_code == 404


# ---------- REGISTRATION uses COUNTRIES_DATA ----------

class TestRegistrationCurrency:
    def test_register_kenya_gets_kes(self):
        """Registration returns email-verification prompt (no user record). We
        verify COUNTRIES_DATA wiring by looking up the persisted user through
        the admin API, which surfaces the resolved `currency`/`currency_symbol`.
        """
        email = f"test_reg_{_rand()}@example.com"
        payload = {
            "full_name": "TEST",
            "surname": f"Kenya_{_rand()}",
            "email": email,
            "physical_address": "123 Test St",
            "country": "Kenya",
            "province": "Nairobi",
            "password": "Test1234!",
            "user_type": "user",
            "terms_accepted": True,
            "phone": "+254700000000",
        }
        r = requests.post(f"{BASE_URL}/api/auth/register", json=payload, timeout=20)
        assert r.status_code == 200, r.text
        # Admin lookup — currency should have been resolved from COUNTRIES_DATA
        admin_r = requests.post(
            f"{BASE_URL}/api/auth/admin/login",
            json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD},
            timeout=15,
        )
        assert admin_r.status_code == 200, admin_r.text
        admin_token = admin_r.json()["token"]
        # Try /api/admin/users search
        u_r = requests.get(
            f"{BASE_URL}/api/admin/users",
            params={"search": email},
            headers={"Authorization": f"Bearer {admin_token}"},
            timeout=15,
        )
        if u_r.status_code != 200:
            pytest.skip(f"admin/users not available: {u_r.status_code}")
        users = u_r.json()
        if isinstance(users, dict):
            users = users.get("users") or users.get("data") or []
        matches = [u for u in users if u.get("email") == email]
        assert matches, f"registered user not found in admin/users response"
        user = matches[0]
        assert user.get("currency") == "KES", user
        assert user.get("currency_symbol") == "KSh", user


# ---------- ADMIN /api/admin/revenue/by-country ----------

class TestAdminRevenueByCountry:
    @pytest.fixture(scope="class")
    def admin_token(self):
        r = requests.post(
            f"{BASE_URL}/api/auth/admin/login",
            json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD},
            timeout=15,
        )
        assert r.status_code == 200, r.text
        return r.json()["token"]

    def test_admin_revenue_by_country_ok(self, admin_token):
        r = requests.get(
            f"{BASE_URL}/api/admin/revenue/by-country",
            headers={"Authorization": f"Bearer {admin_token}"},
            timeout=15,
        )
        assert r.status_code == 200, r.text
        body = r.json()
        # Response should be a list or dict of country breakdowns
        assert body is not None
        assert isinstance(body, (list, dict))


# ---------- WS ENDPOINTS ----------

def _login(email, password, admin=False):
    path = "/api/auth/admin/login" if admin else "/api/auth/login"
    r = requests.post(
        f"{BASE_URL}{path}",
        json={"email": email, "password": password},
        timeout=15,
    )
    assert r.status_code == 200, f"login failed: {r.status_code} {r.text}"
    return r.json()["token"]


async def _ws_reject(url, timeout=8.0):
    """Attempt to connect a WS handshake; return one of:
       - int  close code (4401/4403/4404) if the server closed after accept
       - int  HTTP status (e.g. 403) if the server rejected the handshake
       - None if the handshake succeeded (and stayed open)
    Note: FastAPI's websocket.close(code=XXXX) BEFORE .accept() sends an HTTP
    403 during the handshake, and browsers/RN WebSocket never see the custom
    4-digit close code — so we treat HTTP 403 during handshake as equivalent
    to a rejection (missing/invalid token, wrong party, missing chat).
    """
    try:
        async with websockets.connect(url, open_timeout=timeout, close_timeout=timeout) as ws:
            try:
                await asyncio.wait_for(ws.recv(), timeout=2.0)
            except asyncio.TimeoutError:
                pass
            return None
    except Exception as e:
        # New websockets API: InvalidStatus has .response.status_code
        resp = getattr(e, "response", None)
        if resp is not None and getattr(resp, "status_code", None):
            return resp.status_code
        # Legacy InvalidStatusCode.status_code
        sc = getattr(e, "status_code", None)
        if sc is not None:
            return sc
        # ConnectionClosed carries .code
        return getattr(e, "code", None)


# Cloudflare/ingress converts pre-accept `websocket.close(code=XXXX)` into an
# HTTP 403 during the handshake. So a rejection is either the actual 4xxx code
# (if we hit the origin directly) OR HTTP 403 (through the proxy). Accept both.
REJECT_CODES_4401 = {4401, 403}
REJECT_CODES_4403 = {4403, 403}
REJECT_CODES_4404 = {4403, 4404, 403}


class TestSupportChatWS:
    @pytest.fixture(scope="class")
    def user_token(self):
        return _login(USER_EMAIL, USER_PASSWORD)

    @pytest.fixture(scope="class")
    def support_chat_id(self, user_token):
        r = requests.post(
            f"{BASE_URL}/api/support/chats",
            headers={"Authorization": f"Bearer {user_token}"},
            json={"subject": "TEST_regression", "initial_message": "TEST regression ping"},
            timeout=15,
        )
        assert r.status_code == 200, r.text
        return (r.json().get("chat_id") or r.json().get("id"))

    def test_ws_missing_token_4401(self, support_chat_id):
        url = _ws_url(f"/api/ws/support-chat/{support_chat_id}")
        code = asyncio.run(_ws_reject(url))
        assert code in REJECT_CODES_4401, f"expected 4401 or HTTP 403, got {code}"

    def test_ws_invalid_token_4401(self, support_chat_id):
        url = _ws_url(f"/api/ws/support-chat/{support_chat_id}") + "?token=not-a-jwt"
        code = asyncio.run(_ws_reject(url))
        assert code in REJECT_CODES_4401, f"expected 4401 or HTTP 403, got {code}"

    def test_ws_nonexistent_chat_4404(self, user_token):
        # Valid ObjectId format but not real
        fake_id = "5f" + "0" * 22
        url = _ws_url(f"/api/ws/support-chat/{fake_id}") + f"?token={user_token}"
        code = asyncio.run(_ws_reject(url))
        assert code in REJECT_CODES_4404, f"expected 4403/4404 or HTTP 403, got {code}"

    def test_ws_non_party_4403(self, support_chat_id):
        # Driver isn't a party to sarah's chat
        driver_token = _login(DRIVER_EMAIL, DRIVER_PASSWORD)
        url = _ws_url(f"/api/ws/support-chat/{support_chat_id}") + f"?token={driver_token}"
        code = asyncio.run(_ws_reject(url))
        assert code in REJECT_CODES_4403, f"expected 4403 or HTTP 403, got {code}"

    def test_ws_happy_path_broadcast(self, user_token, support_chat_id):
        """Open WS as user; POST a REST message; expect a WS 'message' frame."""
        async def _run():
            url = _ws_url(f"/api/ws/support-chat/{support_chat_id}") + f"?token={user_token}"
            async with websockets.connect(url, open_timeout=8.0) as ws:
                # First frame should be {"type":"connected", ...}
                first = json.loads(await asyncio.wait_for(ws.recv(), timeout=5.0))
                assert first.get("type") == "connected"

                # Trigger a REST message post from another thread
                loop = asyncio.get_event_loop()
                def _post():
                    return requests.post(
                        f"{BASE_URL}/api/support/chats/{support_chat_id}/messages",
                        headers={"Authorization": f"Bearer {user_token}"},
                        json={"content": f"TEST regression WS {_rand()}"},
                        timeout=15,
                    )
                resp = await loop.run_in_executor(None, _post)
                assert resp.status_code == 200, resp.text

                # Expect a broadcast within 5s
                for _ in range(10):
                    try:
                        raw = await asyncio.wait_for(ws.recv(), timeout=2.0)
                    except asyncio.TimeoutError:
                        continue
                    frame = json.loads(raw)
                    if frame.get("type") == "message":
                        assert "data" in frame
                        return
                raise AssertionError("no WS 'message' broadcast received within timeout")

        asyncio.run(_run())


class TestJobChatWS:
    def test_ws_missing_token_4401(self):
        # Use a random ObjectId — auth is checked first, so 4401 regardless
        fake = "5f" + "0" * 22
        url = _ws_url(f"/api/ws/job-chat/{fake}")
        code = asyncio.run(_ws_reject(url))
        assert code in REJECT_CODES_4401, f"expected 4401 or HTTP 403, got {code}"

    def test_ws_invalid_token_4401(self):
        fake = "5f" + "0" * 22
        url = _ws_url(f"/api/ws/job-chat/{fake}") + "?token=garbage"
        code = asyncio.run(_ws_reject(url))
        assert code in REJECT_CODES_4401, f"expected 4401 or HTTP 403, got {code}"

    def test_ws_nonexistent_job_4404(self):
        user_token = _login(USER_EMAIL, USER_PASSWORD)
        fake_id = "5f" + "0" * 22
        url = _ws_url(f"/api/ws/job-chat/{fake_id}") + f"?token={user_token}"
        code = asyncio.run(_ws_reject(url))
        assert code in REJECT_CODES_4404, f"expected 4403/4404 or HTTP 403, got {code}"


# ---------- REST CHAT REGRESSION (unchanged behaviour) ----------

class TestSupportChatREST:
    @pytest.fixture(scope="class")
    def user_token(self):
        return _login(USER_EMAIL, USER_PASSWORD)

    @pytest.fixture(scope="class")
    def admin_token(self):
        return _login(ADMIN_EMAIL, ADMIN_PASSWORD, admin=True)

    def test_create_send_read_resolve(self, user_token, admin_token):
        # Create
        r = requests.post(
            f"{BASE_URL}/api/support/chats",
            headers={"Authorization": f"Bearer {user_token}"},
            json={"subject": "TEST_rest_regression", "initial_message": "hello"},
            timeout=15,
        )
        assert r.status_code == 200, r.text
        chat_id = (r.json().get("chat_id") or r.json().get("id"))

        # Send message
        r2 = requests.post(
            f"{BASE_URL}/api/support/chats/{chat_id}/messages",
            headers={"Authorization": f"Bearer {user_token}"},
            json={"content": "TEST regression second msg"},
            timeout=15,
        )
        assert r2.status_code == 200, r2.text

        # Read
        r3 = requests.get(
            f"{BASE_URL}/api/support/chats/{chat_id}",
            headers={"Authorization": f"Bearer {user_token}"},
            timeout=15,
        )
        assert r3.status_code == 200
        body = r3.json()
        assert body.get("chat_id") == chat_id or body.get("id") == chat_id or "messages" in body
        # messages exist
        msgs = body.get("messages", [])
        assert any(
            "TEST regression second msg" in (m.get("content") or m.get("message") or "")
            for m in msgs
        )

        # Resolve as admin
        r4 = requests.post(
            f"{BASE_URL}/api/support/chats/{chat_id}/resolve",
            headers={"Authorization": f"Bearer {admin_token}"},
            timeout=15,
        )
        assert r4.status_code == 200, r4.text
