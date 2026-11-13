# Regression suite for the server.py -> routers/* split (iteration 35).
# Covers auth (user/driver/admin), users, drivers, jobs (incl. staff_transport),
# quotes (8% / 20% commission, update, accept), admin, support, misc/data endpoints.
import os
import time
import pytest
import requests
from pymongo import MongoClient
from bson import ObjectId
from dotenv import load_dotenv

load_dotenv("/app/frontend/.env")
load_dotenv("/app/backend/.env")
BASE_URL = (os.environ.get("EXPO_BACKEND_URL") or os.environ.get("EXPO_PUBLIC_BACKEND_URL")).rstrip("/")
API = f"{BASE_URL}/api"

USER = {"email": "sarah@test.com", "password": "Test1234!"}
DRIVER = {"email": "james@test.com", "password": "Test1234!"}
ADMIN = {"email": "moverinfo1@gmail.com", "password": "2AfPncYo7QAsVqby5Te0qSqWTi2uzHPi"}

_mongo = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"].strip('"')]
CREATED = {"jobs": [], "suggestion_markers": []}


def _login(path, creds):
    r = requests.post(f"{API}{path}", json=creds, timeout=30)
    return r


@pytest.fixture(scope="session")
def user_h():
    r = _login("/auth/login", USER)
    if r.status_code != 200:
        pytest.skip(f"user login failed {r.status_code} {r.text}")
    return {"Authorization": f"Bearer {r.json()['token']}"}


@pytest.fixture(scope="session")
def driver_h():
    r = _login("/auth/login", DRIVER)
    if r.status_code != 200:
        pytest.skip(f"driver login failed {r.status_code} {r.text}")
    return {"Authorization": f"Bearer {r.json()['token']}"}


@pytest.fixture(scope="session")
def admin_h():
    r = _login("/auth/admin/login", ADMIN)
    if r.status_code != 200 or "token" not in r.json():
        pytest.skip(f"admin login failed {r.status_code} {r.text[:200]}")
    return {"Authorization": f"Bearer {r.json()['token']}"}


@pytest.fixture(scope="session", autouse=True)
def cleanup():
    yield
    for jid in CREATED["jobs"]:
        _mongo.jobs.delete_one({"_id": ObjectId(jid)})
        _mongo.quotes.delete_many({"job_id": jid})
        _mongo.platform_revenue.delete_many({"job_id": jid})
        _mongo.users.update_many({}, {"$pull": {"notifications": {"job_id": jid}}})
        _mongo.drivers.update_many({}, {"$pull": {"notifications": {"job_id": jid}}})
    for marker in CREATED["suggestion_markers"]:
        _mongo.suggestions.delete_one({"message": marker})


# ---------- Auth ----------
class TestAuth:
    def test_user_login(self):
        r = _login("/auth/login", USER)
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["token"] and d["user"]["email"] == USER["email"]

    def test_driver_login(self):
        r = _login("/auth/login", DRIVER)
        assert r.status_code == 200, r.text
        assert r.json()["user"]["user_type"] == "driver"

    def test_admin_login(self, admin_h):
        assert admin_h["Authorization"].startswith("Bearer ")

    def test_bad_password_401(self):
        r = _login("/auth/login", {"email": USER["email"], "password": "wrong-pass"})
        assert r.status_code in (400, 401)


# ---------- User ----------
class TestUser:
    @pytest.mark.parametrize("path", ["/user/profile", "/user/wallet", "/user/notifications",
                                      "/jobs", "/support/my-chats", "/support/unread-count", "/refunds"])
    def test_user_gets(self, user_h, path):
        r = requests.get(f"{API}{path}", headers=user_h, timeout=30)
        assert r.status_code == 200, f"{path} -> {r.status_code} {r.text[:300]}"
        assert r.json() is not None

    def test_profile_email(self, user_h):
        r = requests.get(f"{API}/user/profile", headers=user_h, timeout=30)
        assert r.json()["email"] == USER["email"]
        assert "_id" not in r.json()


# ---------- Driver ----------
class TestDriver:
    @pytest.mark.parametrize("path", ["/driver/available-jobs", "/driver/my-jobs", "/driver/verification",
                                      "/driver/history", "/driver/transactions", "/support/my-chats"])
    def test_driver_gets(self, driver_h, path):
        r = requests.get(f"{API}{path}", headers=driver_h, timeout=30)
        assert r.status_code == 200, f"{path} -> {r.status_code} {r.text[:300]}"

    def test_available_jobs_is_list(self, driver_h):
        r = requests.get(f"{API}/driver/available-jobs", headers=driver_h, timeout=30)
        assert isinstance(r.json(), list)


# ---------- Jobs + Quotes ----------
STAFF_PAYLOAD = {
    "item_type": "staff_transport",
    "pickup_location": "TEST_ 1 Main Rd, Johannesburg",
    "pickup_locations": ["TEST_ 1 Main Rd, Johannesburg", "TEST_ 2 Oak Ave, Johannesburg", ""],
    "dropoff_location": "TEST_ Office Park, Sandton",
    "pickup_date": "2026-12-01", "pickup_time": "08:00 AM",
    "vehicle_type": "small_vehicle", "number_of_people": "3",
    "payment_frequency": "monthly", "photos": [],
    "additional_info": "TEST_router_split",
}
NORMAL_PAYLOAD = {
    "item_type": "furniture",
    "pickup_location": "TEST_ 10 Long St, Cape Town",
    "dropoff_location": "TEST_ 20 Short St, Cape Town",
    "pickup_date": "2026-12-02", "pickup_time": "10:00 AM",
    "vehicle_type": "bakkie", "photos": [], "additional_info": "TEST_router_split",
}


class TestJobsQuotes:
    state = {}

    def test_create_staff_job(self, user_h):
        r = requests.post(f"{API}/jobs", json=STAFF_PAYLOAD, headers=user_h, timeout=30)
        assert r.status_code == 200, r.text
        d = r.json()
        CREATED["jobs"].append(d["id"])
        self.state["staff"] = d["id"]
        assert d["item_type"] == "staff_transport"
        assert d["payment_frequency"] == "monthly"
        assert d["number_of_people"] == "3"

    def test_create_staff_job_weekly(self, user_h):
        p = dict(STAFF_PAYLOAD, payment_frequency="weekly")
        r = requests.post(f"{API}/jobs", json=p, headers=user_h, timeout=30)
        assert r.status_code == 200, r.text
        CREATED["jobs"].append(r.json()["id"])
        assert r.json()["payment_frequency"] == "weekly"

    def test_create_normal_job(self, user_h):
        r = requests.post(f"{API}/jobs", json=NORMAL_PAYLOAD, headers=user_h, timeout=30)
        assert r.status_code == 200, r.text
        CREATED["jobs"].append(r.json()["id"])
        self.state["normal"] = r.json()["id"]

    def test_get_staff_job_persisted(self, user_h):
        jid = self.state.get("staff") or pytest.skip("no staff job")
        r = requests.get(f"{API}/jobs/{jid}", headers=user_h, timeout=30)
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["payment_frequency"] == "monthly"
        pls = [p for p in (d.get("pickup_locations") or []) if p]
        assert "TEST_ 2 Oak Ave, Johannesburg" in pls, d.get("pickup_locations")

    def test_get_jobs_list_contains(self, user_h):
        r = requests.get(f"{API}/jobs", headers=user_h, timeout=30)
        ids = [j.get("id") for j in r.json()]
        assert self.state.get("staff") in ids

    def test_driver_job_details(self, driver_h):
        jid = self.state.get("staff") or pytest.skip("no staff job")
        r = requests.get(f"{API}/jobs/{jid}", headers=driver_h, timeout=30)
        assert r.status_code == 200, r.text

    def test_quote_staff_20pct(self, driver_h):
        jid = self.state.get("staff") or pytest.skip("no staff job")
        r = requests.post(f"{API}/quotes", json={"job_id": jid, "amount": 1000.0, "message": "TEST_"},
                          headers=driver_h, timeout=30)
        if r.status_code == 403:
            pytest.skip(f"driver not verified: {r.text}")
        assert r.status_code == 200, r.text
        d = r.json()
        self.state["staff_quote"] = d["id"]
        assert abs(d["commission"] - 200.0) < 0.01
        assert abs(d["driver_earnings"] - 800.0) < 0.01
        assert "20%" in d["commission_notice"]

    def test_quote_update_keeps_20pct(self, driver_h):
        qid = self.state.get("staff_quote") or pytest.skip("no quote")
        r = requests.put(f"{API}/quotes/{qid}", json={"amount": 500.0, "message": "TEST_upd"},
                         headers=driver_h, timeout=30)
        assert r.status_code == 200, r.text
        q = _mongo.quotes.find_one({"_id": ObjectId(qid)})
        assert abs(q["commission"] - 100.0) < 0.01 and q["amount"] == 500.0

    def test_quote_normal_8pct(self, driver_h):
        jid = self.state.get("normal") or pytest.skip("no normal job")
        r = requests.post(f"{API}/quotes", json={"job_id": jid, "amount": 1000.0, "message": "TEST_"},
                          headers=driver_h, timeout=30)
        if r.status_code == 403:
            pytest.skip(f"driver not verified: {r.text}")
        assert r.status_code == 200, r.text
        d = r.json()
        self.state["normal_quote"] = d["id"]
        assert abs(d["commission"] - 80.0) < 0.01
        assert "8%" in d["commission_notice"]

    def test_duplicate_quote_400(self, driver_h):
        jid = self.state.get("normal") or pytest.skip("no normal job")
        r = requests.post(f"{API}/quotes", json={"job_id": jid, "amount": 10.0}, headers=driver_h, timeout=30)
        assert r.status_code == 400

    def test_accept_quote(self, user_h):
        qid = self.state.get("normal_quote") or pytest.skip("no quote")
        r = requests.post(f"{API}/quotes/{qid}/accept", headers=user_h, timeout=30)
        assert r.status_code == 200, r.text
        j = requests.get(f"{API}/jobs/{self.state['normal']}", headers=user_h, timeout=30).json()
        assert j["status"] == "driver_assigned"
        assert j.get("accepted_quote_id") == qid

    def test_delete_pending_job_then_404(self, user_h):
        r = requests.post(f"{API}/jobs", json=NORMAL_PAYLOAD, headers=user_h, timeout=30)
        jid = r.json()["id"]
        CREATED["jobs"].append(jid)
        d = requests.delete(f"{API}/jobs/{jid}", headers=user_h, timeout=30)
        assert d.status_code == 200, d.text
        g = requests.get(f"{API}/jobs/{jid}", headers=user_h, timeout=30)
        assert g.status_code == 404


# ---------- Admin ----------
class TestAdmin:
    @pytest.mark.parametrize("path", ["/admin/dashboard", "/admin/revenue", "/admin/accepted-quotes",
                                      "/admin/in-progress", "/admin/disputes", "/admin/support/chats",
                                      "/admin/suggestions", "/admin/revenue/by-country", "/admin/jobs-started",
                                      "/admin/audit-logs"])
    def test_admin_gets(self, admin_h, path):
        r = requests.get(f"{API}{path}", headers=admin_h, timeout=30)
        assert r.status_code == 200, f"{path} -> {r.status_code} {r.text[:300]}"

    def test_admin_requires_auth(self, user_h):
        r = requests.get(f"{API}/admin/dashboard", headers=user_h, timeout=30)
        assert r.status_code in (401, 403)


# ---------- Misc / data ----------
class TestMisc:
    def test_geocode(self):
        r = requests.get(f"{API}/geocode", params={"address": "Sandton, Johannesburg"}, timeout=30)
        assert r.status_code in (200, 404), r.text
        if r.status_code == 200:
            assert "lat" in r.json() and "lng" in r.json()

    def test_exchange_rates(self):
        r = requests.get(f"{API}/exchange-rates", timeout=30)
        assert r.status_code == 200, r.text
        assert r.json()

    def test_countries(self):
        r = requests.get(f"{API}/countries", timeout=30)
        assert r.status_code == 200
        assert len(r.json()) > 0

    def test_country_provinces(self):
        r = requests.get(f"{API}/countries/South Africa/provinces", timeout=30)
        assert r.status_code == 200, r.text

    def test_suggestion(self, user_h):
        marker = f"TEST_router_split_{int(time.time())}"
        CREATED["suggestion_markers"].append(marker)
        r = requests.post(f"{API}/suggestions", json={"message": marker, "suggestion_type": "suggestion"},
                          headers=user_h, timeout=30)
        assert r.status_code == 200, r.text
        assert _mongo.suggestions.find_one({"message": marker}) is not None
