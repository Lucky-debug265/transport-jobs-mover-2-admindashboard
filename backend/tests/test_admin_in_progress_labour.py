"""
Tests for the `labour` field surfaced on the admin In-Progress board.

Coverage:
  * GET /api/admin/in-progress exposes `labour` sourced from the accepted quote.
  * labour=3 → API returns labour: 3
  * labour=0 → API returns labour: 0
  * legacy accepted quote (no `labour` key) → API returns labour: null
  * Regression: existing fields (user_name, driver_name, amount_paid, checkboxes, badge) still populated.
"""
import os
import pytest
import requests
from datetime import datetime
from pymongo import MongoClient
from bson import ObjectId

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL", "").rstrip("/")
MONGODB_URI = os.environ.get("MONGODB_URI", "mongodb://localhost:27017")
DB_NAME = os.environ.get("DB_NAME", "test_database")

ADMIN_EMAIL = "moverinfo1@gmail.com"
ADMIN_PASSWORD = "QA96LYnQizfV@NY"
USER_EMAIL = "sarah@test.com"
USER_PASSWORD = "Test1234!"
DRIVER_EMAIL = "james@test.com"
DRIVER_PASSWORD = "Test1234!"


def _hdr(token):
    return {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}


@pytest.fixture(scope="module")
def mongo_db():
    client = MongoClient(MONGODB_URI)
    yield client[DB_NAME]
    client.close()


@pytest.fixture(scope="module")
def admin_token():
    r = requests.post(
        f"{BASE_URL}/api/auth/admin/login",
        json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD},
        timeout=15,
    )
    assert r.status_code == 200, f"Admin login failed: {r.text}"
    body = r.json()
    if body.get("must_change_password"):
        pytest.skip(f"Admin password expired: {body.get('reason')}")
    return body["token"]


@pytest.fixture(scope="module")
def user_id(mongo_db):
    u = mongo_db.users.find_one({"email": USER_EMAIL})
    assert u, "sarah@test.com not seeded"
    return str(u["_id"])


@pytest.fixture(scope="module")
def driver_id(mongo_db):
    d = mongo_db.users.find_one({"email": DRIVER_EMAIL})
    assert d, "james@test.com not seeded"
    return str(d["_id"])


def _seed_in_progress_job(mongo_db, user_id: str, driver_id: str, labour_value, tag: str, omit_labour_key: bool = False):
    """Create a paid+started job with an accepted quote. Returns job_id (str)."""
    now = datetime.utcnow()
    job_doc = {
        "user_id": user_id,
        "assigned_driver_id": driver_id,
        "item_type": "boxes",
        "pickup_location": f"TEST_LABOUR {tag} pickup, Johannesburg",
        "dropoff_location": f"TEST_LABOUR {tag} dropoff, Sandton",
        "pickup_date": "2030-12-01",
        "pickup_time": "10:00",
        "vehicle_type": "van",
        "additional_info": f"TEST_LABOUR_INPROG_{tag}",
        "photos": [],
        "status": "paid",
        "payment_status": "paid",
        "job_started": True,
        "job_started_at": now,
        "started_at": now,
        "pickup_photos": ["data:image/png;base64,iVBORw0KGgo="],
        "pickup_checkbox": True,
        "currency": "ZAR",
        "currency_symbol": "R",
        "created_at": now,
        "paid_at": now,
    }
    job_res = mongo_db.jobs.insert_one(job_doc)
    job_id = str(job_res.inserted_id)

    quote_doc = {
        "job_id": job_id,
        "driver_id": driver_id,
        "driver_name": "TEST_LABOUR James Mokoena",
        "amount": 750.0,
        "amount_zar": 750.0,
        "driver_currency": "ZAR",
        "driver_currency_symbol": "R",
        "commission": 60.0,
        "driver_earnings": 690.0,
        "message": f"TEST_LABOUR_INPROG_{tag}",
        "status": "paid",
        "created_at": now,
        "paid_at": now,
    }
    if not omit_labour_key:
        quote_doc["labour"] = labour_value
    quote_res = mongo_db.quotes.insert_one(quote_doc)

    # Link accepted quote id on the job (some code paths read it)
    mongo_db.jobs.update_one(
        {"_id": ObjectId(job_id)},
        {"$set": {"accepted_quote_id": str(quote_res.inserted_id)}},
    )
    return job_id


@pytest.fixture
def seeded_jobs(mongo_db, user_id, driver_id):
    """Seed 3 in-progress jobs with labour=3, labour=0, and legacy(no labour)."""
    job_l3 = _seed_in_progress_job(mongo_db, user_id, driver_id, 3, "L3")
    job_l0 = _seed_in_progress_job(mongo_db, user_id, driver_id, 0, "L0")
    job_legacy = _seed_in_progress_job(mongo_db, user_id, driver_id, None, "LEGACY", omit_labour_key=True)
    yield {"l3": job_l3, "l0": job_l0, "legacy": job_legacy}
    # Teardown
    for jid in (job_l3, job_l0, job_legacy):
        try:
            mongo_db.quotes.delete_many({"job_id": jid})
            mongo_db.jobs.delete_one({"_id": ObjectId(jid)})
        except Exception:
            pass


class TestAdminInProgressLabour:
    def test_labour_3_appears_in_response(self, admin_token, seeded_jobs):
        r = requests.get(f"{BASE_URL}/api/admin/in-progress", headers=_hdr(admin_token), timeout=15)
        assert r.status_code == 200, r.text
        jobs = r.json()
        target = next((j for j in jobs if j["id"] == seeded_jobs["l3"]), None)
        assert target is not None, "labour=3 seeded job not returned by /api/admin/in-progress"
        assert "labour" in target, "response missing `labour` key"
        assert target["labour"] == 3, f"expected labour=3, got {target['labour']!r}"

    def test_labour_0_appears_in_response(self, admin_token, seeded_jobs):
        r = requests.get(f"{BASE_URL}/api/admin/in-progress", headers=_hdr(admin_token), timeout=15)
        assert r.status_code == 200, r.text
        target = next((j for j in r.json() if j["id"] == seeded_jobs["l0"]), None)
        assert target is not None
        assert target["labour"] == 0, f"expected labour=0, got {target['labour']!r}"

    def test_legacy_quote_returns_labour_null(self, admin_token, seeded_jobs):
        r = requests.get(f"{BASE_URL}/api/admin/in-progress", headers=_hdr(admin_token), timeout=15)
        assert r.status_code == 200, r.text
        target = next((j for j in r.json() if j["id"] == seeded_jobs["legacy"]), None)
        assert target is not None, "legacy (no labour) seeded job not returned"
        assert target.get("labour") is None, (
            f"legacy quote must yield labour: null, got {target.get('labour')!r}"
        )

    def test_regression_other_fields_populated(self, admin_token, seeded_jobs):
        r = requests.get(f"{BASE_URL}/api/admin/in-progress", headers=_hdr(admin_token), timeout=15)
        assert r.status_code == 200, r.text
        target = next((j for j in r.json() if j["id"] == seeded_jobs["l3"]), None)
        assert target is not None
        # Existing/regression fields still present and populated
        for k in (
            "id", "job_id_short", "user_name", "driver_name", "amount_paid",
            "currency_symbol", "item_type", "status", "pickup_checkbox",
            "driver_dropoff_checkbox", "complete_checkbox", "badge",
        ):
            assert k in target, f"response missing `{k}`"
        assert target["amount_paid"] == 750.0
        assert target["user_name"], "user_name blank"
        assert target["driver_name"], "driver_name blank"
        assert target["pickup_checkbox"] is True
        assert target["status"] == "paid"
        assert target["badge"] in ("In Progress", "Completed", "Under Review", "Cancelled Mid-Job")

    def test_admin_only_access(self, seeded_jobs):
        # Non-admin (customer) should be rejected
        r_login = requests.post(
            f"{BASE_URL}/api/auth/login",
            json={"email": USER_EMAIL, "password": USER_PASSWORD},
            timeout=15,
        )
        assert r_login.status_code == 200
        user_token = r_login.json()["token"]
        r = requests.get(f"{BASE_URL}/api/admin/in-progress", headers=_hdr(user_token), timeout=15)
        assert r.status_code == 403, f"non-admin should get 403, got {r.status_code}"
