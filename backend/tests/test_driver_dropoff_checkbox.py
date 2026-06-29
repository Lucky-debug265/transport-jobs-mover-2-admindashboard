"""
Backend tests for the new "Driver Drop-Off" auto-tick checkbox.

Covers the contract requested in the review:
  1. POST /api/driver/jobs/{job_id}/arrived with 2+ dropoff_photos sets
     driver_dropoff_checkbox=True on the job document.
  2. POST /api/driver/jobs/{job_id}/arrived with <2 photos returns 400.
  3. GET  /api/admin/in-progress returns each job with a driver_dropoff_checkbox
     (bool) and a dropoff_photos array.
  4. POST /api/admin/jobs/{job_id}/toggle-checkbox with checkbox="dropoff"
     allows admin override (untick + re-tick) and persists.
  5. Existing pickup / complete checkbox toggles still work (regression).

The test uses the pre-seeded credentials:
  - Sarah (user)   sarah@test.com / Test1234!
  - James (driver) james@test.com / Test1234!  (already KYC verified)
  - Admin           moverinfo1@gmail.com / QA96LYnQizfV@NY

A fresh job -> quote -> paid -> started -> arrived flow is created per
session so the suite is rerunnable.
"""

import os
import time
import uuid
from datetime import datetime

import pytest
import requests
from bson import ObjectId
from dotenv import load_dotenv
from pymongo import MongoClient

# Pick up backend + frontend env so both MONGODB_URI and EXPO_PUBLIC_BACKEND_URL
# are available regardless of how pytest was invoked.
load_dotenv("/app/backend/.env")
load_dotenv("/app/frontend/.env")

BASE_URL = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/")
API = f"{BASE_URL}/api"

MONGO_URL = os.environ["MONGODB_URI"]
DB_NAME = os.environ.get("DB_NAME", "test_database")

# A 1x1 transparent PNG -- big enough to satisfy the "non-empty string" guard.
TINY_PNG_B64 = (
    "data:image/png;base64,"
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNgAAIAAAUAAen"
    "63NgAAAAASUVORK5CYII="
)


# --------------------------- fixtures ---------------------------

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


def _login(session, email: str, password: str, admin: bool = False) -> str:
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
        "user": _login(session, "sarah@test.com", "Test1234!"),
        "driver": _login(session, "james@test.com", "Test1234!"),
        "admin": _login(session, "moverinfo1@gmail.com", "QA96LYnQizfV@NY", admin=True),
    }


def _auth(token: str):
    return {"Authorization": f"Bearer {token}"}


# --------------------------- helpers ---------------------------

def _create_job(session, user_token: str) -> str:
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


def _create_quote(session, driver_token: str, job_id: str, amount: float = 100.0) -> str:
    r = session.post(
        f"{API}/quotes",
        json={"job_id": job_id, "amount": amount, "message": "test"},
        headers=_auth(driver_token),
        timeout=20,
    )
    assert r.status_code == 200, f"create_quote: {r.status_code} {r.text}"
    return r.json()["id"]


def _accept_quote(session, user_token: str, quote_id: str):
    r = session.post(f"{API}/quotes/{quote_id}/accept", headers=_auth(user_token), timeout=20)
    assert r.status_code == 200, f"accept_quote: {r.status_code} {r.text}"


def _seed_credits(mongo, user_id: str, amount: float = 500.0):
    mongo.users.update_one({"_id": ObjectId(user_id)}, {"$inc": {"credits": amount}})


def _pay_wallet(session, user_token: str, job_id: str):
    r = session.post(f"{API}/payment/wallet?job_id={job_id}", headers=_auth(user_token), timeout=20)
    assert r.status_code == 200, f"pay_wallet: {r.status_code} {r.text}"


def _driver_start(session, driver_token: str, job_id: str):
    r = session.post(
        f"{API}/driver/jobs/{job_id}/start",
        json={"pickup_photos": [TINY_PNG_B64]},
        headers=_auth(driver_token),
        timeout=20,
    )
    assert r.status_code == 200, f"driver_start: {r.status_code} {r.text}"


def _driver_arrived(session, driver_token: str, job_id: str, photos):
    return session.post(
        f"{API}/driver/jobs/{job_id}/arrived",
        json={"dropoff_photos": photos},
        headers=_auth(driver_token),
        timeout=20,
    )


def _admin_toggle(session, admin_token: str, job_id: str, checkbox: str, value: bool):
    return session.post(
        f"{API}/admin/jobs/{job_id}/toggle-checkbox",
        json={"checkbox": checkbox, "value": value},
        headers=_auth(admin_token),
        timeout=20,
    )


# Per-class job created and brought to "in-progress, not arrived" state.
@pytest.fixture(scope="module")
def in_progress_job(session, tokens, mongo):
    """Return a {job_id, driver_id, user_id} for a job that is paid + started
    but has NOT yet been marked as arrived. Caller will exercise /arrived."""
    user_id = mongo.users.find_one({"email": "sarah@test.com"})["_id"]
    driver_id = mongo.users.find_one({"email": "james@test.com"})["_id"]

    job_id = _create_job(session, tokens["user"])
    quote_id = _create_quote(session, tokens["driver"], job_id, amount=100.0)
    _accept_quote(session, tokens["user"], quote_id)
    _seed_credits(mongo, str(user_id), 500.0)
    _pay_wallet(session, tokens["user"], job_id)
    _driver_start(session, tokens["driver"], job_id)

    # Confirm baseline before /arrived
    job = mongo.jobs.find_one({"_id": ObjectId(job_id)})
    assert job["status"] == "paid"
    assert job.get("job_started") is True
    assert job.get("driver_dropoff_checkbox", False) is False, (
        "driver_dropoff_checkbox should default to False before /arrived"
    )
    return {"job_id": job_id, "user_id": str(user_id), "driver_id": str(driver_id)}


# =========================================================
# 1) Arrival with fewer than 2 photos -> 400
#    (do this BEFORE the success path so /arrived hasn't been called yet)
# =========================================================

def test_arrived_requires_two_photos(session, tokens, in_progress_job, mongo):
    job_id = in_progress_job["job_id"]

    # zero photos
    r0 = _driver_arrived(session, tokens["driver"], job_id, [])
    assert r0.status_code == 400, f"empty photos should 400, got {r0.status_code} {r0.text}"

    # one photo
    r1 = _driver_arrived(session, tokens["driver"], job_id, [TINY_PNG_B64])
    assert r1.status_code == 400, f"single photo should 400, got {r1.status_code} {r1.text}"

    # photos containing only whitespace also rejected
    r_blank = _driver_arrived(session, tokens["driver"], job_id, ["   ", "  "])
    assert r_blank.status_code == 400, f"blank photos should 400, got {r_blank.status_code} {r_blank.text}"

    # And driver_dropoff_checkbox MUST still be False in DB after the rejections
    job = mongo.jobs.find_one({"_id": ObjectId(job_id)})
    assert bool(job.get("driver_dropoff_checkbox", False)) is False
    assert job.get("gps_arrived_at") is None


# =========================================================
# 2) Arrival with 2+ photos auto-ticks the checkbox in DB
# =========================================================

def test_arrived_with_two_photos_auto_ticks_checkbox(session, tokens, in_progress_job, mongo):
    job_id = in_progress_job["job_id"]

    photos = [TINY_PNG_B64, TINY_PNG_B64]
    r = _driver_arrived(session, tokens["driver"], job_id, photos)
    assert r.status_code == 200, f"arrived should succeed: {r.status_code} {r.text}"
    body = r.json()
    assert "gps_arrived_at" in body

    job = mongo.jobs.find_one({"_id": ObjectId(job_id)})
    assert job.get("driver_dropoff_checkbox") is True, "driver_dropoff_checkbox must be True after /arrived"
    assert isinstance(job.get("dropoff_photos"), list)
    assert len(job["dropoff_photos"]) == 2
    assert job.get("gps_arrived_at") is not None
    assert job.get("driver_dropoff_at") is not None


# =========================================================
# 3) GET /api/admin/in-progress exposes driver_dropoff_checkbox + dropoff_photos
# =========================================================

def test_admin_in_progress_returns_dropoff_fields(session, tokens, in_progress_job):
    job_id = in_progress_job["job_id"]

    r = session.get(f"{API}/admin/in-progress", headers=_auth(tokens["admin"]), timeout=20)
    assert r.status_code == 200, f"admin in-progress: {r.status_code} {r.text}"
    jobs = r.json()
    assert isinstance(jobs, list)

    match = next((j for j in jobs if j.get("id") == job_id), None)
    assert match is not None, f"job {job_id} not in /admin/in-progress (received {len(jobs)} jobs)"

    # contract: field present, bool, and True after /arrived was called above
    assert "driver_dropoff_checkbox" in match
    assert isinstance(match["driver_dropoff_checkbox"], bool)
    assert match["driver_dropoff_checkbox"] is True, "auto-tick must be reflected in admin response"

    # pickup also auto-ticked when job started
    assert match.get("pickup_checkbox") is True
    # complete still false (no admin/user confirmation yet)
    assert match.get("complete_checkbox") is False

    # dropoff_photos array surfaced (>=2)
    assert isinstance(match.get("dropoff_photos"), list)
    assert len(match["dropoff_photos"]) >= 2


# =========================================================
# 4) Admin override: untick + re-tick the dropoff checkbox
# =========================================================

def test_admin_can_toggle_dropoff_checkbox(session, tokens, in_progress_job, mongo):
    job_id = in_progress_job["job_id"]

    # untick
    r1 = _admin_toggle(session, tokens["admin"], job_id, "dropoff", False)
    assert r1.status_code == 200, f"toggle dropoff False: {r1.status_code} {r1.text}"
    body1 = r1.json()
    assert body1["checkbox"] == "dropoff"
    assert body1["value"] is False

    j = mongo.jobs.find_one({"_id": ObjectId(job_id)})
    assert j.get("driver_dropoff_checkbox") is False

    # confirm via admin GET as well
    rg = session.get(f"{API}/admin/in-progress", headers=_auth(tokens["admin"]), timeout=20)
    assert rg.status_code == 200
    match = next((x for x in rg.json() if x.get("id") == job_id), None)
    assert match and match["driver_dropoff_checkbox"] is False

    # re-tick
    r2 = _admin_toggle(session, tokens["admin"], job_id, "dropoff", True)
    assert r2.status_code == 200, f"toggle dropoff True: {r2.status_code} {r2.text}"
    assert r2.json()["value"] is True

    j2 = mongo.jobs.find_one({"_id": ObjectId(job_id)})
    assert j2.get("driver_dropoff_checkbox") is True

    # audit log written for at least one of these toggles
    log = mongo.audit_logs.find_one(
        {"entity_id": job_id, "action": "toggle_checkbox", "details.checkbox": "dropoff"},
    )
    assert log is not None, "expected an audit_log entry for dropoff toggle"


# =========================================================
# 5) Regression: pickup + complete toggles still work
# =========================================================

def test_admin_pickup_and_complete_toggles_regression(session, tokens, in_progress_job, mongo):
    job_id = in_progress_job["job_id"]

    # untick pickup
    rp_off = _admin_toggle(session, tokens["admin"], job_id, "pickup", False)
    assert rp_off.status_code == 200, f"toggle pickup False: {rp_off.status_code} {rp_off.text}"
    assert mongo.jobs.find_one({"_id": ObjectId(job_id)}).get("pickup_checkbox") is False

    # re-tick pickup
    rp_on = _admin_toggle(session, tokens["admin"], job_id, "pickup", True)
    assert rp_on.status_code == 200
    assert mongo.jobs.find_one({"_id": ObjectId(job_id)}).get("pickup_checkbox") is True

    # tick complete -> job becomes completed
    rc = _admin_toggle(session, tokens["admin"], job_id, "complete", True)
    assert rc.status_code == 200, f"toggle complete True: {rc.status_code} {rc.text}"
    j = mongo.jobs.find_one({"_id": ObjectId(job_id)})
    assert j.get("complete_checkbox") is True
    assert j.get("status") == "completed"
    assert j.get("completed_at") is not None


# =========================================================
# 6) Bad payloads on toggle endpoint
# =========================================================

def test_admin_toggle_rejects_bad_payload(session, tokens, in_progress_job):
    job_id = in_progress_job["job_id"]

    # invalid checkbox name
    rbad = session.post(
        f"{API}/admin/jobs/{job_id}/toggle-checkbox",
        json={"checkbox": "bogus", "value": True},
        headers=_auth(tokens["admin"]),
        timeout=20,
    )
    assert rbad.status_code == 400

    # non-bool value
    rbad2 = session.post(
        f"{API}/admin/jobs/{job_id}/toggle-checkbox",
        json={"checkbox": "dropoff", "value": "yes"},
        headers=_auth(tokens["admin"]),
        timeout=20,
    )
    assert rbad2.status_code == 400


# =========================================================
# 7) Cleanup-friendly: ensure no second /arrived succeeds
# =========================================================

def test_arrived_is_idempotent_after_first_success(session, tokens, in_progress_job):
    job_id = in_progress_job["job_id"]
    r = _driver_arrived(session, tokens["driver"], job_id, [TINY_PNG_B64, TINY_PNG_B64])
    # After the success in test 2, calling again should be rejected (already
    # marked OR job already completed by the regression test).
    assert r.status_code == 400, f"second /arrived should 400, got {r.status_code} {r.text}"
