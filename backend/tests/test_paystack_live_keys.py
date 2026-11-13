"""Live-key sanity test for Paystack integration.

Verifies:
(a) Backend loads the LIVE Paystack keys correctly from .env
    (server.PAYSTACK_SECRET_KEY startswith 'sk_live_' and PAYSTACK_PUBLIC_KEY startswith 'pk_live_')
(b) POST /api/payment/initialize returns 200 + valid authorization_url containing 'paystack.com'
    when called end-to-end (sarah login → create job → james quote → sarah accept → initialize).
    We STOP short of actually consuming the authorization_url (no real card charge).
(c) Webhook signature verifier still uses PAYSTACK_SECRET_KEY (asserted by reading the code path).
(d) Regression: auth/login, /admin/dashboard, /support/chats, /driver/available-jobs all return 200.

Cleans up any test-created job/quote after the run.
"""

import os
import sys
import time
import importlib
import pytest
import requests

BASE_URL = os.environ.get(
    "EXPO_BACKEND_URL",
    os.environ.get(
        "EXPO_PUBLIC_BACKEND_URL",
        "https://transport-jobs-2--51k6g4le.preview.emergentagent.com",
    ),
).rstrip("/")

SARAH_EMAIL = "sarah@test.com"
SARAH_PASSWORD = "Test1234!"
JAMES_EMAIL = "james@test.com"
JAMES_PASSWORD = "Test1234!"
ADMIN_EMAIL = "moverinfo1@gmail.com"
ADMIN_PASSWORD = "QA96LYnQizfV@NY"


def _hdrs(token: str) -> dict:
    return {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}


@pytest.fixture(scope="module")
def sarah_token():
    r = requests.post(
        f"{BASE_URL}/api/auth/login",
        json={"email": SARAH_EMAIL, "password": SARAH_PASSWORD},
        timeout=30,
    )
    assert r.status_code == 200, f"Sarah login failed: {r.status_code} {r.text}"
    return r.json()["token"]


@pytest.fixture(scope="module")
def james_token():
    r = requests.post(
        f"{BASE_URL}/api/auth/login",
        json={"email": JAMES_EMAIL, "password": JAMES_PASSWORD},
        timeout=30,
    )
    assert r.status_code == 200, f"James login failed: {r.status_code} {r.text}"
    return r.json()["token"]


@pytest.fixture(scope="module")
def admin_token():
    r = requests.post(
        f"{BASE_URL}/api/auth/admin/login",
        json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD},
        timeout=30,
    )
    if r.status_code != 200:
        pytest.skip(f"Admin login failed: {r.status_code} {r.text}")
    return r.json()["token"]


# ------------------------------------------------------------------
# (a) Env verification — server module loads the live keys correctly
# ------------------------------------------------------------------
def test_backend_loads_live_paystack_keys():
    """Import the running server module and confirm both keys start with the live prefix."""
    sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))
    # Force fresh import so we pick up the current .env
    if "server" in sys.modules:
        importlib.reload(sys.modules["server"])
    import server  # noqa: E402

    assert server.PAYSTACK_SECRET_KEY, "PAYSTACK_SECRET_KEY missing from server module"
    assert server.PAYSTACK_PUBLIC_KEY, "PAYSTACK_PUBLIC_KEY missing from server module"
    assert server.PAYSTACK_SECRET_KEY.startswith("sk_live_"), (
        f"Expected live secret key. Got prefix: {server.PAYSTACK_SECRET_KEY[:8]}"
    )
    assert server.PAYSTACK_PUBLIC_KEY.startswith("pk_live_"), (
        f"Expected live public key. Got prefix: {server.PAYSTACK_PUBLIC_KEY[:8]}"
    )


# ------------------------------------------------------------------
# (c) Webhook signature verifier still uses PAYSTACK_SECRET_KEY
# ------------------------------------------------------------------
def test_webhook_uses_paystack_secret_key():
    """Source-level assertion: paystack_webhook() computes HMAC with PAYSTACK_SECRET_KEY."""
    server_path = os.path.abspath(
        os.path.join(os.path.dirname(__file__), "..", "server.py")
    )
    with open(server_path, "r") as f:
        src = f.read()
    # locate the paystack_webhook function block
    marker = "async def paystack_webhook"
    idx = src.find(marker)
    assert idx > 0, "paystack_webhook function not found"
    snippet = src[idx : idx + 800]
    assert "PAYSTACK_SECRET_KEY.encode" in snippet, (
        "Webhook must HMAC using PAYSTACK_SECRET_KEY"
    )
    assert "hashlib.sha512" in snippet, "Webhook must use SHA-512 (Paystack spec)"
    assert "hmac.compare_digest" in snippet, "Webhook must use constant-time compare"


# ------------------------------------------------------------------
# (b) Live-key sanity: end-to-end initialize should return authorization_url
# ------------------------------------------------------------------
def test_payment_initialize_live_key_sanity(sarah_token, james_token):
    """sarah creates job → james quotes → sarah accepts → sarah calls initialize.
    Assert Paystack returns 200 + authorization_url containing paystack.com.
    Do NOT consume the authorization_url.
    """
    created_job_id = None
    created_quote_id = None
    try:
        # 1) sarah creates a small ZAR job (van, Gauteng ZA — matches james's profile)
        job_payload = {
            "item_type": "boxes",
            "pickup_location": "TEST_PAYSTACK_LIVE Pickup, Sandton, Gauteng",
            "pickup_lat": -26.1076,
            "pickup_lng": 28.0567,
            "dropoff_location": "TEST_PAYSTACK_LIVE Dropoff, Rosebank, Gauteng",
            "dropoff_lat": -26.1467,
            "dropoff_lng": 28.0436,
            "pickup_date": "2026-12-31",
            "pickup_time": "10:00",
            "vehicle_type": "van",
            "additional_info": "TEST_PAYSTACK_LIVE — do not fulfil",
            "is_fragile": False,
            "photos": [],
        }
        r = requests.post(
            f"{BASE_URL}/api/jobs",
            headers=_hdrs(sarah_token),
            json=job_payload,
            timeout=30,
        )
        assert r.status_code == 200, f"Job create failed: {r.status_code} {r.text}"
        created_job_id = r.json().get("id")
        assert created_job_id, f"Job create missing id: {r.text}"

        # 2) james quotes R100 (ZAR — james is South African)
        r = requests.post(
            f"{BASE_URL}/api/quotes",
            headers=_hdrs(james_token),
            json={"job_id": created_job_id, "amount": 100.0, "message": "TEST_PAYSTACK_LIVE"},
            timeout=30,
        )
        assert r.status_code == 200, f"Quote create failed: {r.status_code} {r.text}"
        created_quote_id = r.json().get("id")
        assert created_quote_id, f"Quote create missing id: {r.text}"

        # 3) sarah accepts
        r = requests.post(
            f"{BASE_URL}/api/quotes/{created_quote_id}/accept",
            headers=_hdrs(sarah_token),
            timeout=30,
        )
        assert r.status_code == 200, f"Accept quote failed: {r.status_code} {r.text}"

        # 4) sarah calls /payment/initialize — job_id is a QUERY param, not body
        r = requests.post(
            f"{BASE_URL}/api/payment/initialize",
            headers=_hdrs(sarah_token),
            params={"job_id": created_job_id},
            timeout=60,
        )
        # Any 4xx here that surfaces "Invalid key" is a real integration failure.
        body_text = r.text or ""
        assert "Invalid key" not in body_text, (
            f"Paystack REJECTED live key with 'Invalid key': {r.status_code} {body_text}"
        )
        assert "unauthorized" not in body_text.lower() or r.status_code == 200, (
            f"Paystack rejected as unauthorized: {r.status_code} {body_text}"
        )
        assert r.status_code == 200, (
            f"Payment initialize failed: {r.status_code} {body_text}"
        )

        data = r.json()
        auth_url = data.get("authorization_url", "")
        assert auth_url, f"authorization_url missing from response: {data}"
        assert "paystack.com" in auth_url, (
            f"authorization_url does not contain paystack.com: {auth_url}"
        )
        assert data.get("reference"), f"reference missing from response: {data}"
        assert data.get("access_code"), f"access_code missing from response: {data}"
        print(f"[OK] Paystack live authorization_url received: {auth_url[:80]}...")

    finally:
        # Cleanup — delete the test job (best-effort)
        if created_job_id:
            try:
                requests.delete(
                    f"{BASE_URL}/api/jobs/{created_job_id}",
                    headers=_hdrs(sarah_token),
                    timeout=15,
                )
            except Exception as e:
                print(f"[warn] cleanup failed for job {created_job_id}: {e}")


# ------------------------------------------------------------------
# (d) Regression checks — existing flows still return 200
# ------------------------------------------------------------------
def test_regression_auth_login_returns_200():
    r = requests.post(
        f"{BASE_URL}/api/auth/login",
        json={"email": SARAH_EMAIL, "password": SARAH_PASSWORD},
        timeout=30,
    )
    assert r.status_code == 200, f"auth/login regression failed: {r.status_code} {r.text}"
    assert "token" in r.json()


def test_regression_admin_dashboard_returns_200(admin_token):
    r = requests.get(
        f"{BASE_URL}/api/admin/dashboard",
        headers=_hdrs(admin_token),
        timeout=30,
    )
    assert r.status_code == 200, (
        f"admin/dashboard regression failed: {r.status_code} {r.text}"
    )


def test_regression_support_chats_returns_200(sarah_token):
    # /api/support/my-chats is the user-facing list
    r = requests.get(
        f"{BASE_URL}/api/support/my-chats",
        headers=_hdrs(sarah_token),
        timeout=30,
    )
    assert r.status_code == 200, (
        f"support/my-chats regression failed: {r.status_code} {r.text}"
    )


def test_regression_admin_support_chats_returns_200(admin_token):
    r = requests.get(
        f"{BASE_URL}/api/admin/support/chats",
        headers=_hdrs(admin_token),
        timeout=30,
    )
    assert r.status_code == 200, (
        f"admin/support/chats regression failed: {r.status_code} {r.text}"
    )


def test_regression_driver_available_jobs_returns_200(james_token):
    r = requests.get(
        f"{BASE_URL}/api/driver/available-jobs",
        headers=_hdrs(james_token),
        timeout=30,
    )
    assert r.status_code == 200, (
        f"driver/available-jobs regression failed: {r.status_code} {r.text}"
    )
