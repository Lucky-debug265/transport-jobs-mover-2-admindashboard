"""
Backend tests for the new "Job Completion" contract.

Review-requested coverage:
  1. GET /api/jobs/{job_id} as the owning user exposes both
     `driver_dropoff_checkbox` and `dropoff_photos` once the driver has marked
     /arrived, so the frontend can pop the "mark complete" modal.
  2. POST /api/jobs/{job_id}/complete (called by the user, source="user")
     - succeeds when job.status == "paid"
     - sets status="completed", complete_checkbox=True, completed_at
     - dispatches a completion email to BOTH the user AND the driver
     - moves the driver's pending balance to available (regression).
  3. POST /api/admin/jobs/{job_id}/toggle-checkbox with
     checkbox="complete" value=true (source="admin" implicit)
     - sets status="completed", complete_checkbox=True
     - is also expected (per the spec) to dispatch completion emails to BOTH
       the user and the driver. We assert this from the backend log.

We assert "Email sent via transactional mailbox to <addr>" log lines for each
recipient (the exact phrasing emitted by `send_email` in server.py:205).

Test seeds:
  - Sarah (user)   sarah@test.com / Test1234!
  - James (driver) james@test.com / Test1234!  (KYC verified)
  - Admin           moverinfo1@gmail.com / QA96LYnQizfV@NY
"""

import os
import re
import time
from pathlib import Path

import pytest
import requests
from bson import ObjectId
from dotenv import load_dotenv
from pymongo import MongoClient

load_dotenv("/app/backend/.env")
load_dotenv("/app/frontend/.env")

BASE_URL = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/")
API = f"{BASE_URL}/api"

MONGO_URL = os.environ["MONGODB_URI"]
DB_NAME = os.environ.get("DB_NAME", "test_database")

BACKEND_ERR_LOG = Path("/var/log/supervisor/backend.err.log")
BACKEND_OUT_LOG = Path("/var/log/supervisor/backend.out.log")

TINY_PNG_B64 = (
    "data:image/png;base64,"
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNgAAIAAAUAAen"
    "63NgAAAAASUVORK5CYII="
)

USER_EMAIL = "sarah@test.com"
USER_PASSWORD = "Test1234!"
DRIVER_EMAIL = "james@test.com"
DRIVER_PASSWORD = "Test1234!"
ADMIN_EMAIL = "moverinfo1@gmail.com"
ADMIN_PASSWORD = "QA96LYnQizfV@NY"


# ---------------- fixtures ----------------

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


def _login(session, email, password, admin=False):
    path = "/auth/admin/login" if admin else "/auth/login"
    last = None
    for _ in range(8):
        r = session.post(f"{API}{path}", json={"email": email, "password": password}, timeout=20)
        if r.status_code == 200:
            return r.json()["token"]
        if r.status_code == 429:
            time.sleep(12)
            continue
        last = r
        break
    raise AssertionError(f"login failed for {email}: {last.status_code if last else '?'} {last.text if last else ''}")


@pytest.fixture(scope="module")
def tokens(session):
    return {
        "user": _login(session, USER_EMAIL, USER_PASSWORD),
        "driver": _login(session, DRIVER_EMAIL, DRIVER_PASSWORD),
        "admin": _login(session, ADMIN_EMAIL, ADMIN_PASSWORD, admin=True),
    }


def _auth(token):
    return {"Authorization": f"Bearer {token}"}


# ---------------- helpers ----------------

def _create_job(session, user_token):
    payload = {
        "item_type": "furniture_moving",
        "pickup_location": "1 Test Pickup, Johannesburg",
        "dropoff_location": "2 Test Dropoff, Johannesburg",
        "pickup_date": "2099-12-31",
        "pickup_time": "10:00",
        "vehicle_type": "truck",
    }
    r = session.post(f"{API}/jobs", json=payload, headers=_auth(user_token), timeout=20)
    assert r.status_code == 200, f"create_job: {r.status_code} {r.text}"
    return r.json()["id"]


def _create_quote(session, driver_token, job_id, amount=100.0):
    r = session.post(
        f"{API}/quotes",
        json={"job_id": job_id, "amount": amount, "message": "test"},
        headers=_auth(driver_token),
        timeout=20,
    )
    assert r.status_code == 200, f"create_quote: {r.status_code} {r.text}"
    return r.json()["id"]


def _accept_quote(session, user_token, quote_id):
    r = session.post(f"{API}/quotes/{quote_id}/accept", headers=_auth(user_token), timeout=20)
    assert r.status_code == 200, f"accept_quote: {r.status_code} {r.text}"


def _seed_credits(mongo, user_id, amount=500.0):
    mongo.users.update_one({"_id": ObjectId(user_id)}, {"$inc": {"credits": amount}})


def _pay_wallet(session, user_token, job_id):
    r = session.post(f"{API}/payment/wallet?job_id={job_id}", headers=_auth(user_token), timeout=20)
    assert r.status_code == 200, f"pay_wallet: {r.status_code} {r.text}"


def _driver_start(session, driver_token, job_id):
    r = session.post(
        f"{API}/driver/jobs/{job_id}/start",
        json={"pickup_photos": [TINY_PNG_B64]},
        headers=_auth(driver_token),
        timeout=20,
    )
    assert r.status_code == 200, f"driver_start: {r.status_code} {r.text}"


def _driver_arrived(session, driver_token, job_id):
    r = session.post(
        f"{API}/driver/jobs/{job_id}/arrived",
        json={"dropoff_photos": [TINY_PNG_B64, TINY_PNG_B64]},
        headers=_auth(driver_token),
        timeout=20,
    )
    assert r.status_code == 200, f"driver_arrived: {r.status_code} {r.text}"


def _bring_job_to_dropoff_done(session, tokens, mongo):
    """Returns a fresh job_id paid + started + arrived (driver_dropoff_checkbox=True)."""
    user = mongo.users.find_one({"email": USER_EMAIL})
    job_id = _create_job(session, tokens["user"])
    quote_id = _create_quote(session, tokens["driver"], job_id, amount=100.0)
    _accept_quote(session, tokens["user"], quote_id)
    _seed_credits(mongo, str(user["_id"]), 500.0)
    _pay_wallet(session, tokens["user"], job_id)
    _driver_start(session, tokens["driver"], job_id)
    _driver_arrived(session, tokens["driver"], job_id)
    return job_id


def _read_log_from(offset):
    """Return ALL backend log content (err+out) after the given byte offset."""
    out = ""
    if BACKEND_ERR_LOG.exists():
        with BACKEND_ERR_LOG.open("rb") as f:
            f.seek(offset.get("err", 0))
            out += f.read().decode(errors="ignore")
    if BACKEND_OUT_LOG.exists():
        with BACKEND_OUT_LOG.open("rb") as f:
            f.seek(offset.get("out", 0))
            out += f.read().decode(errors="ignore")
    return out


def _log_offsets():
    return {
        "err": BACKEND_ERR_LOG.stat().st_size if BACKEND_ERR_LOG.exists() else 0,
        "out": BACKEND_OUT_LOG.stat().st_size if BACKEND_OUT_LOG.exists() else 0,
    }


def _wait_for_log(pattern, offset, timeout=25):
    """Poll backend logs until `pattern` (regex) appears or timeout. Returns matched lines."""
    deadline = time.time() + timeout
    matched = []
    while time.time() < deadline:
        chunk = _read_log_from(offset)
        matched = re.findall(pattern, chunk)
        if matched:
            return matched, chunk
        time.sleep(1.0)
    chunk = _read_log_from(offset)
    return re.findall(pattern, chunk), chunk


# =========================================================
# Test 1: GET /api/jobs/{job_id} surfaces dropoff fields to the user
# =========================================================

def test_user_get_job_exposes_dropoff_fields(session, tokens, mongo):
    job_id = _bring_job_to_dropoff_done(session, tokens, mongo)

    r = session.get(f"{API}/jobs/{job_id}", headers=_auth(tokens["user"]), timeout=20)
    assert r.status_code == 200, f"GET /jobs/{job_id}: {r.status_code} {r.text}"
    body = r.json()

    assert body.get("id") == job_id
    assert body.get("status") == "paid"
    # Field present and bool — frontend uses this to trigger the modal
    assert "driver_dropoff_checkbox" in body, "driver_dropoff_checkbox missing from GET /jobs/{id} payload"
    assert body["driver_dropoff_checkbox"] is True
    # dropoff_photos array surfaced so frontend can render the gallery in the modal
    assert isinstance(body.get("dropoff_photos"), list)
    assert len(body["dropoff_photos"]) >= 2


# =========================================================
# Test 2: POST /api/jobs/{job_id}/complete by USER
#   - succeeds, status=completed, sends emails to BOTH parties
# =========================================================

def test_user_complete_sends_emails_to_both(session, tokens, mongo):
    job_id = _bring_job_to_dropoff_done(session, tokens, mongo)

    # Capture driver balance + log offset BEFORE the complete call
    driver = mongo.users.find_one({"email": DRIVER_EMAIL})
    before_avail = float(driver.get("available_balance", 0) or 0)
    before_pending = float(driver.get("pending_balance", 0) or 0)
    offset = _log_offsets()

    r = session.post(f"{API}/jobs/{job_id}/complete", headers=_auth(tokens["user"]), timeout=30)
    assert r.status_code == 200, f"POST /jobs/{job_id}/complete: {r.status_code} {r.text}"

    # DB side-effects
    job = mongo.jobs.find_one({"_id": ObjectId(job_id)})
    assert job.get("status") == "completed"
    assert job.get("complete_checkbox") is True
    assert job.get("completed_at") is not None

    short_id = job_id[:8]

    # Wait for two email-sent log lines (one per recipient)
    pattern = re.compile(
        rf"Email sent via transactional mailbox to (\S+): Job #{re.escape(short_id)} completed[^\r\n]*"
    )
    matches, chunk = _wait_for_log(pattern, offset, timeout=30)

    recipients = set(matches)
    assert USER_EMAIL in recipients, (
        f"user email NOT dispatched. Recipients seen: {recipients}. Log excerpt:\n{chunk[-2000:]}"
    )
    assert DRIVER_EMAIL in recipients, (
        f"driver email NOT dispatched. Recipients seen: {recipients}. Log excerpt:\n{chunk[-2000:]}"
    )

    # Regression: driver balances moved pending -> available
    driver2 = mongo.users.find_one({"email": DRIVER_EMAIL})
    after_avail = float(driver2.get("available_balance", 0) or 0)
    after_pending = float(driver2.get("pending_balance", 0) or 0)
    # quote was 100, commission 0.08 -> driver_share = 92
    EXPECTED_SHARE = round(100.0 * (1 - 0.08), 2)
    assert round(after_avail - before_avail, 2) == EXPECTED_SHARE, (
        f"expected +{EXPECTED_SHARE} available (got {after_avail - before_avail}); before={before_avail} after={after_avail}"
    )
    # pending must shrink (or stay 0 if it was already 0). It must not grow.
    assert after_pending <= before_pending + 0.01, (
        f"pending should not grow after completion; before={before_pending} after={after_pending}"
    )


# =========================================================
# Test 3: User /complete rejects when job is not in 'paid' status
# =========================================================

def test_user_complete_requires_paid_status(session, tokens, mongo):
    # Pending (unpaid) job
    job_id = _create_job(session, tokens["user"])
    r = session.post(f"{API}/jobs/{job_id}/complete", headers=_auth(tokens["user"]), timeout=20)
    assert r.status_code == 400, f"expected 400 for unpaid job, got {r.status_code} {r.text}"


# =========================================================
# Test 4: Admin toggle-checkbox complete=true also sends emails to BOTH parties
# (per the spec — source='admin' implicit)
# =========================================================

def test_admin_complete_via_toggle_sends_emails_to_both(session, tokens, mongo):
    job_id = _bring_job_to_dropoff_done(session, tokens, mongo)

    driver = mongo.users.find_one({"email": DRIVER_EMAIL})
    before_avail = float(driver.get("available_balance", 0) or 0)
    offset = _log_offsets()

    r = session.post(
        f"{API}/admin/jobs/{job_id}/toggle-checkbox",
        json={"checkbox": "complete", "value": True},
        headers=_auth(tokens["admin"]),
        timeout=30,
    )
    assert r.status_code == 200, f"admin toggle complete: {r.status_code} {r.text}"

    job = mongo.jobs.find_one({"_id": ObjectId(job_id)})
    assert job.get("status") == "completed"
    assert job.get("complete_checkbox") is True

    short_id = job_id[:8]
    pattern = re.compile(
        rf"Email sent via transactional mailbox to (\S+): Job #{re.escape(short_id)} completed[^\r\n]*"
    )
    matches, chunk = _wait_for_log(pattern, offset, timeout=30)
    recipients = set(matches)

    assert USER_EMAIL in recipients, (
        f"[admin path] user email NOT dispatched. Recipients seen: {recipients}. "
        f"Log excerpt:\n{chunk[-2000:]}"
    )
    assert DRIVER_EMAIL in recipients, (
        f"[admin path] driver email NOT dispatched. Recipients seen: {recipients}. "
        f"Log excerpt:\n{chunk[-2000:]}"
    )

    # Regression: driver balance moved on admin path too
    driver2 = mongo.users.find_one({"email": DRIVER_EMAIL})
    after_avail = float(driver2.get("available_balance", 0) or 0)
    assert round(after_avail - before_avail, 2) == round(100.0 * (1 - 0.08), 2), (
        f"[admin path] expected +{round(100.0 * (1 - 0.08), 2)} available, got {after_avail - before_avail} "
        f"(before={before_avail} after={after_avail}). Admin toggle likely does not "
        f"invoke _complete_job_internal."
    )
