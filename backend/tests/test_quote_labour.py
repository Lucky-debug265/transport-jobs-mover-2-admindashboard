"""
Tests for the OPTIONAL `labour` field on quotes.

Coverage (per review_request):
  * POST /api/quotes without `labour` → persisted labour = null
  * POST /api/quotes with `labour: 2` (or 0, 5) → persisted as-is
  * POST /api/quotes with `labour: -1` → coerced to null (backend guard)
  * POST /api/quotes with `labour: "abc"` → 422
  * POST /api/quotes with `labour: 3.7` → either 422 OR coerced (no crash)
  * PUT /api/quotes/{id} with `labour: 4` → persists 4
  * PUT /api/quotes/{id} WITHOUT `labour` → previous labour value preserved
  * GET /api/jobs/{id} `quotes[]` includes `labour`
  * Legacy quote (inserted directly without `labour`) → GET returns quote with
    `labour` absent OR null (customer QuoteCard should hide the row).
  * Regression: notification created + job status flipped to `has_quote`.
"""
import os
import time
import pytest
import requests
from pymongo import MongoClient
from bson import ObjectId

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL", "").rstrip("/")
MONGODB_URI = os.environ.get("MONGODB_URI", "mongodb://localhost:27017")
DB_NAME = os.environ.get("DB_NAME", "test_database")

DRIVER_EMAIL = "james@test.com"
DRIVER_PASSWORD = "Test1234!"
USER_EMAIL = "sarah@test.com"
USER_PASSWORD = "Test1234!"


# ============== Fixtures ==============
@pytest.fixture(scope="module")
def mongo_db():
    client = MongoClient(MONGODB_URI)
    yield client[DB_NAME]
    client.close()


@pytest.fixture(scope="module")
def driver_token():
    r = requests.post(
        f"{BASE_URL}/api/auth/login",
        json={"email": DRIVER_EMAIL, "password": DRIVER_PASSWORD},
        timeout=15,
    )
    assert r.status_code == 200, f"Driver login failed: {r.text}"
    return r.json()["token"]


@pytest.fixture(scope="module")
def user_token_and_id():
    r = requests.post(
        f"{BASE_URL}/api/auth/login",
        json={"email": USER_EMAIL, "password": USER_PASSWORD},
        timeout=15,
    )
    assert r.status_code == 200, f"User login failed: {r.text}"
    data = r.json()
    return data["token"], data["user"]["id"]


def _hdr(token):
    return {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}


@pytest.fixture
def fresh_job(user_token_and_id, mongo_db):
    """Create a fresh job as the customer for isolated quote testing."""
    token, _ = user_token_and_id
    payload = {
        "item_type": "boxes",
        "pickup_location": "TEST_LABOUR pickup, Johannesburg",
        "dropoff_location": "TEST_LABOUR dropoff, Sandton",
        "pickup_date": "2030-12-01",
        "pickup_time": "10:00",
        "vehicle_type": "van",
        "additional_info": "TEST_LABOUR job — safe to delete",
        "is_fragile": False,
        "photos": [],
    }
    r = requests.post(f"{BASE_URL}/api/jobs", headers=_hdr(token), json=payload, timeout=15)
    assert r.status_code in (200, 201), f"Job create failed: {r.text}"
    job = r.json()
    job_id = job.get("id") or job.get("_id")
    assert job_id
    yield job_id
    # teardown
    try:
        mongo_db.quotes.delete_many({"job_id": job_id})
        mongo_db.jobs.delete_one({"_id": ObjectId(job_id)})
    except Exception:
        pass


# ============== Backend model tests ==============
class TestQuoteLabourCreate:
    """POST /api/quotes labour handling."""

    def test_create_without_labour_persists_null(self, driver_token, fresh_job, mongo_db):
        r = requests.post(
            f"{BASE_URL}/api/quotes",
            headers=_hdr(driver_token),
            json={"job_id": fresh_job, "amount": 500.0, "message": "no labour field"},
            timeout=15,
        )
        assert r.status_code == 200, r.text
        body = r.json()
        assert body.get("labour") is None
        # DB check
        doc = mongo_db.quotes.find_one({"_id": ObjectId(body["id"])})
        assert doc is not None
        assert doc.get("labour") is None

    def test_create_with_labour_2(self, driver_token, fresh_job, mongo_db):
        r = requests.post(
            f"{BASE_URL}/api/quotes",
            headers=_hdr(driver_token),
            json={"job_id": fresh_job, "amount": 500.0, "labour": 2},
            timeout=15,
        )
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["labour"] == 2
        doc = mongo_db.quotes.find_one({"_id": ObjectId(body["id"])})
        assert doc["labour"] == 2

    def test_create_with_labour_zero(self, driver_token, fresh_job, mongo_db):
        r = requests.post(
            f"{BASE_URL}/api/quotes",
            headers=_hdr(driver_token),
            json={"job_id": fresh_job, "amount": 500.0, "labour": 0},
            timeout=15,
        )
        assert r.status_code == 200, r.text
        assert r.json()["labour"] == 0

    def test_create_with_labour_5(self, driver_token, fresh_job):
        r = requests.post(
            f"{BASE_URL}/api/quotes",
            headers=_hdr(driver_token),
            json={"job_id": fresh_job, "amount": 500.0, "labour": 5},
            timeout=15,
        )
        assert r.status_code == 200, r.text
        assert r.json()["labour"] == 5

    def test_create_with_negative_labour_becomes_null(self, driver_token, fresh_job):
        """Backend has `labour >= 0` guard — negatives coerce to null."""
        r = requests.post(
            f"{BASE_URL}/api/quotes",
            headers=_hdr(driver_token),
            json={"job_id": fresh_job, "amount": 500.0, "labour": -1},
            timeout=15,
        )
        assert r.status_code == 200, r.text
        assert r.json().get("labour") is None

    def test_create_with_string_labour_returns_422(self, driver_token, fresh_job):
        r = requests.post(
            f"{BASE_URL}/api/quotes",
            headers=_hdr(driver_token),
            json={"job_id": fresh_job, "amount": 500.0, "labour": "abc"},
            timeout=15,
        )
        assert r.status_code == 422, r.text

    def test_create_with_float_labour_no_crash(self, driver_token, fresh_job):
        """Pydantic Optional[int] with 3.7 — either 422 OR coerce to 3. Just no crash."""
        r = requests.post(
            f"{BASE_URL}/api/quotes",
            headers=_hdr(driver_token),
            json={"job_id": fresh_job, "amount": 500.0, "labour": 3.7},
            timeout=15,
        )
        assert r.status_code in (200, 422), r.text
        if r.status_code == 200:
            # If coerced, must remain a valid non-negative int (or null)
            v = r.json().get("labour")
            assert v is None or (isinstance(v, int) and v >= 0)


# ============== Backend PUT tests ==============
class TestQuoteLabourUpdate:
    """PUT /api/quotes/{id} labour handling."""

    def test_update_with_labour_persists(self, driver_token, fresh_job, mongo_db):
        # Create first
        r = requests.post(
            f"{BASE_URL}/api/quotes",
            headers=_hdr(driver_token),
            json={"job_id": fresh_job, "amount": 500.0, "labour": 1},
            timeout=15,
        )
        assert r.status_code == 200, r.text
        quote_id = r.json()["id"]

        # Update labour to 4
        u = requests.put(
            f"{BASE_URL}/api/quotes/{quote_id}",
            headers=_hdr(driver_token),
            json={"amount": 600.0, "message": "updated", "labour": 4},
            timeout=15,
        )
        assert u.status_code == 200, u.text
        doc = mongo_db.quotes.find_one({"_id": ObjectId(quote_id)})
        assert doc["labour"] == 4
        assert doc["amount"] == 600.0

    def test_update_without_labour_preserves_value(self, driver_token, fresh_job, mongo_db):
        """PUT without `labour` key MUST leave existing labour unchanged."""
        r = requests.post(
            f"{BASE_URL}/api/quotes",
            headers=_hdr(driver_token),
            json={"job_id": fresh_job, "amount": 500.0, "labour": 3},
            timeout=15,
        )
        assert r.status_code == 200, r.text
        quote_id = r.json()["id"]

        # PUT without labour — should preserve 3
        u = requests.put(
            f"{BASE_URL}/api/quotes/{quote_id}",
            headers=_hdr(driver_token),
            json={"amount": 700.0, "message": "no labour in body"},
            timeout=15,
        )
        assert u.status_code == 200, u.text
        doc = mongo_db.quotes.find_one({"_id": ObjectId(quote_id)})
        assert doc["labour"] == 3, "Labour should be preserved when not sent in PUT body"
        assert doc["amount"] == 700.0

    def test_update_labour_zero_persists(self, driver_token, fresh_job, mongo_db):
        r = requests.post(
            f"{BASE_URL}/api/quotes",
            headers=_hdr(driver_token),
            json={"job_id": fresh_job, "amount": 500.0, "labour": 2},
            timeout=15,
        )
        quote_id = r.json()["id"]
        u = requests.put(
            f"{BASE_URL}/api/quotes/{quote_id}",
            headers=_hdr(driver_token),
            json={"amount": 550.0, "labour": 0},
            timeout=15,
        )
        assert u.status_code == 200, u.text
        doc = mongo_db.quotes.find_one({"_id": ObjectId(quote_id)})
        assert doc["labour"] == 0, "Labour=0 must persist as 0 on update"


# ============== GET /api/jobs/{id} tests ==============
class TestGetJobQuotesLabour:
    def test_get_job_quotes_include_labour(self, driver_token, user_token_and_id, fresh_job):
        user_token, _ = user_token_and_id
        # Create a quote with labour=2
        requests.post(
            f"{BASE_URL}/api/quotes",
            headers=_hdr(driver_token),
            json={"job_id": fresh_job, "amount": 500.0, "labour": 2},
            timeout=15,
        ).raise_for_status()

        # Customer fetches job
        r = requests.get(f"{BASE_URL}/api/jobs/{fresh_job}", headers=_hdr(user_token), timeout=15)
        assert r.status_code == 200, r.text
        data = r.json()
        assert "quotes" in data and len(data["quotes"]) == 1
        assert data["quotes"][0]["labour"] == 2

    def test_get_job_legacy_quote_labour_absent_or_null(
        self, user_token_and_id, fresh_job, mongo_db, driver_token
    ):
        """Seed a legacy quote directly in Mongo without `labour` — GET must
        return it with labour = null (or absent) so QuoteCard hides the row."""
        driver_id_r = requests.get(
            f"{BASE_URL}/api/auth/me", headers=_hdr(driver_token), timeout=15
        )
        # If /auth/me isn't available, just decode from login response
        if driver_id_r.status_code != 200:
            login = requests.post(
                f"{BASE_URL}/api/auth/login",
                json={"email": DRIVER_EMAIL, "password": DRIVER_PASSWORD},
                timeout=15,
            ).json()
            driver_id = login["user"]["id"]
        else:
            driver_id = driver_id_r.json().get("id") or driver_id_r.json().get("user_id")

        legacy_doc = {
            "job_id": fresh_job,
            "driver_id": driver_id,
            "driver_name": "TEST_LEGACY James Mokoena",
            "amount": 450.0,
            "amount_zar": 450.0,
            "driver_currency": "ZAR",
            "driver_currency_symbol": "R",
            "commission": 36.0,
            "driver_earnings": 414.0,
            "message": "TEST_LEGACY quote with no labour field",
            "status": "pending",
            # NOTE: no `labour` key — mimics pre-feature data
        }
        mongo_db.quotes.insert_one(legacy_doc)

        user_token, _ = user_token_and_id
        r = requests.get(f"{BASE_URL}/api/jobs/{fresh_job}", headers=_hdr(user_token), timeout=15)
        assert r.status_code == 200, r.text
        legacy = next(
            (q for q in r.json()["quotes"] if q.get("message", "").startswith("TEST_LEGACY")),
            None,
        )
        assert legacy is not None, "Legacy seeded quote not returned"
        # Either absent or None — both are acceptable (QuoteCard uses typeof !== 'number')
        assert legacy.get("labour") is None, (
            f"Legacy quote labour must be null/absent, got {legacy.get('labour')!r}"
        )


# ============== Regression tests ==============
class TestQuoteRegression:
    def test_quote_creation_flips_job_status_and_notifies(
        self, driver_token, user_token_and_id, fresh_job, mongo_db
    ):
        _, user_id = user_token_and_id
        # Prior status of job
        before = mongo_db.jobs.find_one({"_id": ObjectId(fresh_job)})
        assert before is not None

        # Count notifications before
        u_before = mongo_db.users.find_one({"_id": ObjectId(user_id)})
        notif_before = len(u_before.get("notifications", []))

        r = requests.post(
            f"{BASE_URL}/api/quotes",
            headers=_hdr(driver_token),
            json={"job_id": fresh_job, "amount": 550.0, "labour": 2, "message": "regression"},
            timeout=15,
        )
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["amount"] == 550.0
        assert body.get("driver_currency") is not None, "driver_currency snapshot missing"
        assert body["commission"] > 0
        assert body["driver_earnings"] > 0

        # Job status flipped
        time.sleep(0.5)
        after = mongo_db.jobs.find_one({"_id": ObjectId(fresh_job)})
        assert after["status"] == "has_quote"

        # Notification added
        u_after = mongo_db.users.find_one({"_id": ObjectId(user_id)})
        assert len(u_after.get("notifications", [])) == notif_before + 1
