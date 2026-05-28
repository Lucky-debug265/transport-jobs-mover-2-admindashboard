"""
Backend tests for the new `_recalculate_driver_pending_balance` helper and all
its call sites in /app/backend/server.py.

Scenarios covered:
  1. Single-job release: pay -> pending increases; complete -> pending == 0,
     available == driver_share.
  2. Multi-job concurrent: same driver, 2 paid jobs; complete one; verify
     pending drops only by that job's share.
  3. GET /api/user/wallet self-heals stale pending_balance written directly to DB.
  4. Driver cancel: pending decremented, user credits restored.
  5. Quick regression sanity for the wallet endpoints.

Tests talk to the live backend via EXPO_BACKEND_URL and seed credits / verify
drivers via direct MongoDB writes (the API has no admin shortcut for these).
"""

import os
import time
import uuid
import pytest
import requests
from pymongo import MongoClient
from bson import ObjectId
from dotenv import load_dotenv

# Load backend .env so the test process picks up the same Mongo + URL config.
load_dotenv("/app/backend/.env")

BASE_URL = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/") if os.environ.get(
    "EXPO_PUBLIC_BACKEND_URL"
) else None

# Fallback to the frontend .env if the env var isn't already exported.
if not BASE_URL:
    load_dotenv("/app/frontend/.env")
    BASE_URL = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/")

MONGO_URL = os.environ["MONGODB_URI"]
DB_NAME = os.environ.get("DB_NAME", "test_database")

APP_COMMISSION_RATE = 0.08  # matches server.py
DRIVER_SHARE_RATIO = 1 - APP_COMMISSION_RATE  # 0.92


# ----------------------------- helpers -----------------------------

def _round2(x: float) -> float:
    return round(x, 2)


@pytest.fixture(scope="module")
def mongo():
    client = MongoClient(MONGO_URL)
    db = client[DB_NAME]
    yield db
    client.close()


@pytest.fixture(scope="module")
def session():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    return s


def _register(session, mongo, user_type: str, prefix: str) -> dict:
    """Register a fresh user/driver and return {token, id, email}."""
    email = f"TEST_{prefix}_{uuid.uuid4().hex[:8]}@test.com"
    payload = {
        "full_name": "Test",
        "surname": prefix.title(),
        "email": email,
        "physical_address": "1 Test St",
        "country": "South Africa",
        "province": "Gauteng",
        "password": "Test1234!",
        "user_type": user_type,
        "terms_accepted": True,
        "phone": "+27000000000",
    }
    # Try up to 4 times to dodge the 3/minute rate limiter.
    last = None
    for _ in range(6):
        r = session.post(f"{BASE_URL}/api/auth/register", json=payload)
        if r.status_code == 200:
            break
        if r.status_code == 429:
            time.sleep(20)
            continue
        last = r
        break
    assert r.status_code == 200, f"register failed: {r.status_code} {r.text} (last={last and last.text})"
    body = r.json()
    uid = body["user"]["id"]

    # Drivers need is_verified=True to create quotes.
    if user_type == "driver":
        mongo.users.update_one(
            {"_id": ObjectId(uid)},
            {"$set": {
                "is_verified": True,
                "verification_status": "approved",
                "vehicle_type": "truck",
            }},
        )
    return {"token": body["token"], "id": uid, "email": email}


def _auth(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


def _create_job(session, user_token: str) -> str:
    payload = {
        "item_type": "furniture_moving",
        "pickup_location": "Pickup A",
        "dropoff_location": "Dropoff B",
        "pickup_date": "2099-12-31",
        "pickup_time": "10:00",
        "vehicle_type": "truck",
    }
    r = session.post(f"{BASE_URL}/api/jobs", json=payload, headers=_auth(user_token))
    assert r.status_code == 200, f"create_job: {r.status_code} {r.text}"
    return r.json()["id"]


def _create_quote(session, driver_token: str, job_id: str, amount: float) -> str:
    r = session.post(
        f"{BASE_URL}/api/quotes",
        json={"job_id": job_id, "amount": amount, "message": "test"},
        headers=_auth(driver_token),
    )
    assert r.status_code == 200, f"create_quote: {r.status_code} {r.text}"
    return r.json()["id"]


def _accept_quote(session, user_token: str, quote_id: str):
    r = session.post(
        f"{BASE_URL}/api/quotes/{quote_id}/accept", headers=_auth(user_token)
    )
    assert r.status_code == 200, f"accept_quote: {r.status_code} {r.text}"


def _seed_credits(mongo, user_id: str, amount: float):
    mongo.users.update_one(
        {"_id": ObjectId(user_id)},
        {"$set": {"credits": amount}},
    )


def _pay_wallet(session, user_token: str, job_id: str):
    r = session.post(
        f"{BASE_URL}/api/payment/wallet?job_id={job_id}", headers=_auth(user_token)
    )
    assert r.status_code == 200, f"pay_wallet: {r.status_code} {r.text}"
    return r.json()


def _complete_job(session, user_token: str, job_id: str):
    r = session.post(
        f"{BASE_URL}/api/jobs/{job_id}/complete", headers=_auth(user_token)
    )
    assert r.status_code == 200, f"complete_job: {r.status_code} {r.text}"


def _get_wallet(session, driver_token: str) -> dict:
    r = session.get(f"{BASE_URL}/api/user/wallet", headers=_auth(driver_token))
    assert r.status_code == 200, f"get_wallet: {r.status_code} {r.text}"
    return r.json()


# --------------------------- sanity ---------------------------

def test_backend_health_and_commission_rate():
    # quick liveness ping
    r = requests.get(f"{BASE_URL}/api/countries", timeout=15)
    assert r.status_code == 200
    # confirm the rate the user mentioned (0.15) is NOT what server.py uses
    with open("/app/backend/server.py") as fh:
        src = fh.read()
    assert "APP_COMMISSION_RATE = 0.08" in src, (
        "server.py commission rate changed — update DRIVER_SHARE_RATIO in this test"
    )


# --------------------------- scenario 1 ---------------------------

def test_single_job_release(session, mongo):
    """Pay -> pending = amount*0.92, available = 0.
    Complete -> pending = 0, available = amount*0.92."""
    user = _register(session, mongo, "user", "u1")
    driver = _register(session, mongo, "driver", "d1")

    job_id = _create_job(session, user["token"])
    quote_id = _create_quote(session, driver["token"], job_id, 100.0)
    _accept_quote(session, user["token"], quote_id)

    _seed_credits(mongo, user["id"], 1000.0)
    _pay_wallet(session, user["token"], job_id)

    expected_share = _round2(100.0 * DRIVER_SHARE_RATIO)  # 92.0

    w = _get_wallet(session, driver["token"])
    assert _round2(w["pending_balance"]) == expected_share, w
    assert _round2(w["available_balance"]) == 0.0, w

    _complete_job(session, user["token"], job_id)

    w2 = _get_wallet(session, driver["token"])
    assert _round2(w2["pending_balance"]) == 0.0, f"pending should be 0 after complete: {w2}"
    assert _round2(w2["available_balance"]) == expected_share, w2


# --------------------------- scenario 2 ---------------------------

def test_multi_job_concurrent(session, mongo):
    """Two paid jobs on same driver; completing one drops pending by only that
    job's share."""
    user = _register(session, mongo, "user", "u2")
    driver = _register(session, mongo, "driver", "d2")

    # Job A: $100
    jobA = _create_job(session, user["token"])
    qA = _create_quote(session, driver["token"], jobA, 100.0)
    _accept_quote(session, user["token"], qA)

    # Job B: $200
    jobB = _create_job(session, user["token"])
    qB = _create_quote(session, driver["token"], jobB, 200.0)
    _accept_quote(session, user["token"], qB)

    _seed_credits(mongo, user["id"], 1000.0)
    _pay_wallet(session, user["token"], jobA)
    _pay_wallet(session, user["token"], jobB)

    shareA = _round2(100.0 * DRIVER_SHARE_RATIO)   # 92.0
    shareB = _round2(200.0 * DRIVER_SHARE_RATIO)   # 184.0
    total = _round2(shareA + shareB)               # 276.0

    w = _get_wallet(session, driver["token"])
    assert _round2(w["pending_balance"]) == total, f"after pay both: {w}"
    assert _round2(w["available_balance"]) == 0.0, w

    # Complete A only.
    _complete_job(session, user["token"], jobA)
    w = _get_wallet(session, driver["token"])
    assert _round2(w["pending_balance"]) == shareB, (
        f"after complete A, pending should be only B's share ({shareB}); got {w}"
    )
    assert _round2(w["available_balance"]) == shareA, w

    # Complete B.
    _complete_job(session, user["token"], jobB)
    w = _get_wallet(session, driver["token"])
    assert _round2(w["pending_balance"]) == 0.0, w
    assert _round2(w["available_balance"]) == total, w


# --------------------------- scenario 3 ---------------------------

def test_wallet_self_heals_stale_pending(session, mongo):
    """If DB pending is corrupted, GET /api/user/wallet recomputes and persists
    the correct value."""
    user = _register(session, mongo, "user", "u3")
    driver = _register(session, mongo, "driver", "d3")

    job_id = _create_job(session, user["token"])
    qid = _create_quote(session, driver["token"], job_id, 100.0)
    _accept_quote(session, user["token"], qid)
    _seed_credits(mongo, user["id"], 1000.0)
    _pay_wallet(session, user["token"], job_id)

    expected_share = _round2(100.0 * DRIVER_SHARE_RATIO)

    # Corrupt the value directly.
    mongo.users.update_one(
        {"_id": ObjectId(driver["id"])},
        {"$set": {"pending_balance": 9999.99}},
    )

    w = _get_wallet(session, driver["token"])
    assert _round2(w["pending_balance"]) == expected_share, (
        f"self-heal failed, expected {expected_share}, got {w}"
    )
    # And confirm DB was actually corrected.
    doc = mongo.users.find_one({"_id": ObjectId(driver["id"])})
    assert _round2(doc["pending_balance"]) == expected_share, doc

    # Bonus: corrupt while NO in-flight jobs exist (after completing).
    _complete_job(session, user["token"], job_id)
    mongo.users.update_one(
        {"_id": ObjectId(driver["id"])},
        {"$set": {"pending_balance": 1234.56}},
    )
    w = _get_wallet(session, driver["token"])
    assert _round2(w["pending_balance"]) == 0.0, (
        f"self-heal to zero failed: {w}"
    )


# --------------------------- scenario 4 ---------------------------

def test_driver_cancel_drops_pending_and_refunds(session, mongo):
    """Driver cancels assigned job -> driver pending decremented by that job's
    share, customer credits restored by full amount."""
    user = _register(session, mongo, "user", "u4")
    driver = _register(session, mongo, "driver", "d4")

    # Two paid jobs, driver cancels one (Job A), Job B should still contribute
    # to pending after cancellation.
    jobA = _create_job(session, user["token"])
    qA = _create_quote(session, driver["token"], jobA, 100.0)
    _accept_quote(session, user["token"], qA)

    jobB = _create_job(session, user["token"])
    qB = _create_quote(session, driver["token"], jobB, 200.0)
    _accept_quote(session, user["token"], qB)

    _seed_credits(mongo, user["id"], 1000.0)
    _pay_wallet(session, user["token"], jobA)
    _pay_wallet(session, user["token"], jobB)

    # Customer credits should be 1000 - 100 - 200 = 700 now.
    udoc = mongo.users.find_one({"_id": ObjectId(user["id"])})
    assert _round2(udoc["credits"]) == 700.0, udoc

    # Driver cancels Job A (pickup_date is 2099, so >2 days, should be allowed).
    r = session.post(
        f"{BASE_URL}/api/driver/jobs/{jobA}/cancel", headers=_auth(driver["token"])
    )
    assert r.status_code == 200, f"driver cancel: {r.status_code} {r.text}"

    shareB = _round2(200.0 * DRIVER_SHARE_RATIO)
    w = _get_wallet(session, driver["token"])
    assert _round2(w["pending_balance"]) == shareB, (
        f"after cancel A, pending should equal share of B only: {w}"
    )

    # Customer credits restored by Job A's full amount: 700 + 100 = 800.
    udoc2 = mongo.users.find_one({"_id": ObjectId(user["id"])})
    assert _round2(udoc2["credits"]) == 800.0, udoc2


# --------------------------- scenario 5: regression ---------------------------

def test_wallet_pay_returns_remaining_credits(session, mongo):
    """Smoke check on the wallet pay endpoint response shape."""
    user = _register(session, mongo, "user", "u5")
    driver = _register(session, mongo, "driver", "d5")

    job_id = _create_job(session, user["token"])
    qid = _create_quote(session, driver["token"], job_id, 50.0)
    _accept_quote(session, user["token"], qid)

    _seed_credits(mongo, user["id"], 200.0)
    body = _pay_wallet(session, user["token"], job_id)
    assert body.get("status") == "success", body
    assert _round2(body.get("remaining_credits", -1)) == 150.0, body


def test_complete_job_idempotent(session, mongo):
    """Completing an already-completed job should not double-credit available."""
    user = _register(session, mongo, "user", "u6")
    driver = _register(session, mongo, "driver", "d6")

    job_id = _create_job(session, user["token"])
    qid = _create_quote(session, driver["token"], job_id, 80.0)
    _accept_quote(session, user["token"], qid)
    _seed_credits(mongo, user["id"], 500.0)
    _pay_wallet(session, user["token"], job_id)
    _complete_job(session, user["token"], job_id)

    expected = _round2(80.0 * DRIVER_SHARE_RATIO)  # 73.60

    # Call complete twice more — should not double-credit.
    session.post(f"{BASE_URL}/api/jobs/{job_id}/complete", headers=_auth(user["token"]))
    session.post(f"{BASE_URL}/api/jobs/{job_id}/complete", headers=_auth(user["token"]))

    w = _get_wallet(session, driver["token"])
    assert _round2(w["available_balance"]) == expected, w
    assert _round2(w["pending_balance"]) == 0.0, w
