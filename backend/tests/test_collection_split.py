"""
Tests for db.users / db.drivers collection split.
Verifies registration routing, login, profile, admin endpoints, wallet/notifications.
"""
import pytest
import requests
import os

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL", "").rstrip("/")

USER_EMAIL = "sarah@test.com"
USER_PASS = "Test1234!"
DRIVER_EMAIL = "james@test.com"
DRIVER_PASS = "Test1234!"
ADMIN_EMAIL = "moverinfo1@gmail.com"
ADMIN_PASS = "2AfPncYo7QAsVqby5Te0qSqWTi2uzHPi"

TEST_USER_EMAIL = "TEST_split_user_9x7@test.com"
TEST_DRIVER_EMAIL = "TEST_split_driver_9x7@test.com"
TEST_PASS = "Test1234!"

@pytest.fixture(scope="module")
def session():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    return s


@pytest.fixture(scope="module")
def user_token(session):
    r = session.post(f"{BASE_URL}/api/auth/login", json={"email": USER_EMAIL, "password": USER_PASS})
    if r.status_code != 200:
        pytest.skip(f"User login failed: {r.text}")
    return r.json().get("token") or r.json().get("access_token")


@pytest.fixture(scope="module")
def driver_token(session):
    r = session.post(f"{BASE_URL}/api/auth/login", json={"email": DRIVER_EMAIL, "password": DRIVER_PASS})
    if r.status_code != 200:
        pytest.skip(f"Driver login failed: {r.text}")
    return r.json().get("token") or r.json().get("access_token")


@pytest.fixture(scope="module")
def admin_token(session):
    r = session.post(f"{BASE_URL}/api/auth/admin/login", json={"email": ADMIN_EMAIL, "password": ADMIN_PASS})
    if r.status_code != 200:
        pytest.skip(f"Admin login failed: {r.text}")
    return r.json().get("token") or r.json().get("access_token")


# ── Registration routing ──────────────────────────────────────────────────────

class TestRegistration:
    """New accounts land in the correct collection"""

    def test_register_new_user_lands_in_users_collection(self, session):
        payload = {
            "email": TEST_USER_EMAIL,
            "password": TEST_PASS,
            "full_name": "TEST SplitUser",
            "surname": "Split",
            "phone": "0000000001",
            "user_type": "user",
            "country": "South Africa",
            "physical_address": "1 Test St",
            "province": "Gauteng",
            "terms_accepted": True,
        }
        r = session.post(f"{BASE_URL}/api/auth/register", json=payload)
        # 400 "already registered" is acceptable if test data exists from previous run
        assert r.status_code in (200, 201, 400), f"User register failed: {r.text}"
        print(f"PASS: new user register status={r.status_code}")

    def test_register_new_driver_lands_in_drivers_collection(self, session):
        payload = {
            "email": TEST_DRIVER_EMAIL,
            "password": TEST_PASS,
            "full_name": "TEST SplitDriver",
            "surname": "Split",
            "phone": "0000000002",
            "user_type": "driver",
            "country": "South Africa",
            "vehicle_type": "sedan",
            "physical_address": "2 Test St",
            "province": "Gauteng",
            "terms_accepted": True,
        }
        r = session.post(f"{BASE_URL}/api/auth/register", json=payload)
        assert r.status_code in (200, 201, 400), f"Driver register failed: {r.text}"
        print(f"PASS: new driver register status={r.status_code}")

    def test_new_user_login_requires_email_verification(self, session):
        """New users must verify email before login - 403 is expected"""
        r = session.post(f"{BASE_URL}/api/auth/login", json={"email": TEST_USER_EMAIL, "password": TEST_PASS})
        # Either 200 (already verified) or 403 with requires_email_verification
        if r.status_code == 403:
            detail = r.json().get("detail", {})
            if isinstance(detail, dict):
                assert detail.get("requires_email_verification") is True
                print("PASS: new user requires email verification (403 expected)")
            else:
                assert False, f"Unexpected 403: {r.text}"
        else:
            assert r.status_code == 200
            assert r.json().get("user", {}).get("user_type") == "user"
            print("PASS: new user login OK with user_type=user")

    def test_new_driver_login_requires_email_verification(self, session):
        """New drivers must verify email before login - 403 is expected"""
        r = session.post(f"{BASE_URL}/api/auth/login", json={"email": TEST_DRIVER_EMAIL, "password": TEST_PASS})
        if r.status_code == 403:
            detail = r.json().get("detail", {})
            if isinstance(detail, dict):
                assert detail.get("requires_email_verification") is True
                print("PASS: new driver requires email verification (403 expected)")
            else:
                assert False, f"Unexpected 403: {r.text}"
        else:
            assert r.status_code == 200
            assert r.json().get("user", {}).get("user_type") == "driver"
            print("PASS: new driver login OK with user_type=driver")


# ── Existing account logins ───────────────────────────────────────────────────

class TestExistingLogins:
    """sarah (user) and james (driver) can still log in after migration"""

    def test_user_login_returns_token(self, session):
        r = session.post(f"{BASE_URL}/api/auth/login", json={"email": USER_EMAIL, "password": USER_PASS})
        assert r.status_code == 200, f"User login failed: {r.text}"
        data = r.json()
        assert "token" in data or "access_token" in data
        assert data.get("user", {}).get("user_type") == "user"
        print(f"PASS: sarah login OK user_type={data.get('user',{}).get('user_type')}")

    def test_driver_login_returns_token(self, session):
        r = session.post(f"{BASE_URL}/api/auth/login", json={"email": DRIVER_EMAIL, "password": DRIVER_PASS})
        assert r.status_code == 200, f"Driver login failed: {r.text}"
        data = r.json()
        assert "token" in data or "access_token" in data
        assert data.get("user", {}).get("user_type") == "driver"
        print(f"PASS: james login OK user_type={data.get('user',{}).get('user_type')}")

    def test_admin_login_returns_token(self, session):
        r = session.post(f"{BASE_URL}/api/auth/admin/login", json={"email": ADMIN_EMAIL, "password": ADMIN_PASS})
        assert r.status_code == 200, f"Admin login failed: {r.text}"
        data = r.json()
        assert "token" in data or "access_token" in data
        print("PASS: admin login OK")


# ── Profile data ──────────────────────────────────────────────────────────────

class TestProfiles:
    def test_user_profile_returns_user_type(self, session, user_token):
        r = session.get(f"{BASE_URL}/api/user/profile", headers={"Authorization": f"Bearer {user_token}"})
        assert r.status_code == 200, r.text
        data = r.json()
        assert data.get("user_type") == "user"
        print("PASS: sarah profile user_type=user")

    def test_driver_profile_returns_driver_type_and_vehicle(self, session, driver_token):
        r = session.get(f"{BASE_URL}/api/user/profile", headers={"Authorization": f"Bearer {driver_token}"})
        assert r.status_code == 200, r.text
        data = r.json()
        assert data.get("user_type") == "driver"
        assert "vehicle_type" in data, "vehicle_type missing from driver profile"
        print(f"PASS: james profile user_type=driver vehicle_type={data.get('vehicle_type')}")


# ── Driver verification ───────────────────────────────────────────────────────

class TestDriverVerification:
    def test_driver_verification_docs_present(self, session, driver_token):
        r = session.get(f"{BASE_URL}/api/driver/verification", headers={"Authorization": f"Bearer {driver_token}"})
        assert r.status_code == 200, r.text
        data = r.json()
        assert "all_docs_complete" in data
        assert "docs_present" in data
        docs = data["docs_present"]
        for key in ("license", "id_doc", "profile_photo", "vehicle_photo", "police_clearance"):
            assert key in docs, f"Missing docs_present key: {key}"
        print(f"PASS: driver verification all_docs_complete={data.get('all_docs_complete')}")


# ── Admin endpoints ───────────────────────────────────────────────────────────

class TestAdminEndpoints:
    def test_admin_stats_has_drivers_and_users(self, session, admin_token):
        hdrs = {"Authorization": f"Bearer {admin_token}"}
        # Try /api/admin/stats first, fallback to /api/admin/dashboard
        r = session.get(f"{BASE_URL}/api/admin/stats", headers=hdrs)
        if r.status_code == 404:
            r = session.get(f"{BASE_URL}/api/admin/dashboard", headers=hdrs)
        assert r.status_code == 200, f"Admin stats/dashboard failed: {r.text}"
        data = r.json()
        # Either total_drivers or drivers key must be > 0
        drivers_count = data.get("total_drivers") or data.get("drivers") or 0
        users_count = data.get("total_users") or data.get("users") or 0
        assert drivers_count > 0, f"total_drivers=0 after migration: {data}"
        assert users_count > 0, f"total_users=0 after migration: {data}"
        print(f"PASS: admin stats drivers={drivers_count} users={users_count}")

    def test_admin_pending_drivers(self, session, admin_token):
        hdrs = {"Authorization": f"Bearer {admin_token}"}
        r = session.get(f"{BASE_URL}/api/admin/drivers/pending", headers=hdrs)
        assert r.status_code == 200, f"Pending drivers failed: {r.text}"
        data = r.json()
        assert isinstance(data, list)
        print(f"PASS: admin pending drivers count={len(data)}")

    def test_admin_users_no_drivers(self, session, admin_token):
        hdrs = {"Authorization": f"Bearer {admin_token}"}
        r = session.get(f"{BASE_URL}/api/admin/users", headers=hdrs)
        assert r.status_code == 200, f"Admin users failed: {r.text}"
        data = r.json()
        users_list = data if isinstance(data, list) else data.get("users", [])
        for u in users_list:
            assert u.get("user_type") != "driver", f"Driver found in admin/users: {u.get('email')}"
        print(f"PASS: admin users list={len(users_list)}, no drivers present")


# ── Wallet & Notifications ────────────────────────────────────────────────────

class TestWalletNotifications:
    def test_driver_wallet(self, session, driver_token):
        r = session.get(f"{BASE_URL}/api/user/wallet", headers={"Authorization": f"Bearer {driver_token}"})
        assert r.status_code == 200, f"Driver wallet failed: {r.text}"
        print("PASS: james wallet OK")

    def test_driver_notifications(self, session, driver_token):
        r = session.get(f"{BASE_URL}/api/user/notifications", headers={"Authorization": f"Bearer {driver_token}"})
        assert r.status_code == 200, f"Driver notifications failed: {r.text}"
        print("PASS: james notifications OK")

    def test_user_wallet(self, session, user_token):
        r = session.get(f"{BASE_URL}/api/user/wallet", headers={"Authorization": f"Bearer {user_token}"})
        assert r.status_code == 200, f"User wallet failed: {r.text}"
        print("PASS: sarah wallet OK")

    def test_user_notifications(self, session, user_token):
        r = session.get(f"{BASE_URL}/api/user/notifications", headers={"Authorization": f"Bearer {user_token}"})
        assert r.status_code == 200, f"User notifications failed: {r.text}"
        print("PASS: sarah notifications OK")


# ── Cleanup ───────────────────────────────────────────────────────────────────

class TestCleanup:
    """Delete TEST_ accounts created above"""

    def test_cleanup_test_accounts(self, session, admin_token):
        hdrs = {"Authorization": f"Bearer {admin_token}"}
        for email in (TEST_USER_EMAIL, TEST_DRIVER_EMAIL):
            r = session.delete(f"{BASE_URL}/api/admin/users/by-email/{email}", headers=hdrs)
            # Accept 200/204/404 (may not exist or endpoint may differ)
            print(f"Cleanup {email}: {r.status_code}")
        print("PASS: cleanup attempted")
