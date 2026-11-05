"""
SDK Upgrade Regression Tests - Tests core auth and API flows after Expo SDK 54→58 upgrade
"""
import pytest
import requests
import os

BASE_URL = os.environ.get('EXPO_PUBLIC_BACKEND_URL', '').rstrip('/')

@pytest.fixture
def session():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    return s

# Auth tests
class TestAuthFlows:
    def test_user_login(self, session):
        r = session.post(f"{BASE_URL}/api/auth/login", json={"email": "sarah@test.com", "password": "Test1234!"})
        assert r.status_code == 200, f"User login failed: {r.text}"
        data = r.json()
        assert "token" in data or "access_token" in data, "No token in response"

    def test_driver_login(self, session):
        r = session.post(f"{BASE_URL}/api/auth/login", json={"email": "james@test.com", "password": "Test1234!"})
        assert r.status_code == 200, f"Driver login failed: {r.text}"
        data = r.json()
        assert "token" in data or "access_token" in data

    def test_admin_login(self, session):
        r = session.post(f"{BASE_URL}/api/auth/admin/login", json={"email": "moverinfo1@gmail.com", "password": "2AfPncYo7QAsVqby5Te0qSqWTi2uzHPi"})
        assert r.status_code == 200, f"Admin login failed: {r.text}"

    def test_invalid_login(self, session):
        r = session.post(f"{BASE_URL}/api/auth/login", json={"email": "invalid@test.com", "password": "wrong"})
        assert r.status_code in [400, 401, 404], f"Expected error status, got {r.status_code}"

# Core API tests with auth
class TestCoreAPIs:
    @pytest.fixture(autouse=True)
    def setup(self, session):
        r = session.post(f"{BASE_URL}/api/auth/login", json={"email": "sarah@test.com", "password": "Test1234!"})
        if r.status_code != 200:
            pytest.skip("Login failed, skipping authenticated tests")
        data = r.json()
        token = data.get("token") or data.get("access_token")
        session.headers.update({"Authorization": f"Bearer {token}"})
        self.session = session

    def test_get_jobs(self):
        r = self.session.get(f"{BASE_URL}/api/jobs")
        assert r.status_code == 200, f"Get jobs failed: {r.text}"

    def test_get_profile(self):
        r = self.session.get(f"{BASE_URL}/api/user/profile")
        assert r.status_code == 200, f"Get profile failed: {r.text}"

class TestDriverAPIs:
    @pytest.fixture(autouse=True)
    def setup(self, session):
        r = session.post(f"{BASE_URL}/api/auth/login", json={"email": "james@test.com", "password": "Test1234!"})
        if r.status_code != 200:
            pytest.skip("Driver login failed")
        data = r.json()
        token = data.get("token") or data.get("access_token")
        session.headers.update({"Authorization": f"Bearer {token}"})
        self.session = session

    def test_driver_jobs(self):
        r = self.session.get(f"{BASE_URL}/api/driver/my-jobs")
        assert r.status_code in [200, 404], f"Driver jobs failed: {r.text}"

    def test_driver_profile(self):
        r = self.session.get(f"{BASE_URL}/api/driver/verification")
        assert r.status_code in [200, 404]

class TestAdminAPIs:
    @pytest.fixture(autouse=True)
    def setup(self, session):
        r = session.post(f"{BASE_URL}/api/auth/admin/login", json={"email": "moverinfo1@gmail.com", "password": "2AfPncYo7QAsVqby5Te0qSqWTi2uzHPi"})
        if r.status_code != 200:
            pytest.skip("Admin login failed")
        data = r.json()
        token = data.get("token") or data.get("access_token")
        session.headers.update({"Authorization": f"Bearer {token}"})
        self.session = session

    def test_admin_get_all_jobs(self):
        r = self.session.get(f"{BASE_URL}/api/admin/in-progress")
        assert r.status_code == 200, f"Admin in-progress failed: {r.text}"

    def test_admin_get_users(self):
        r = self.session.get(f"{BASE_URL}/api/admin/users")
        assert r.status_code == 200, f"Admin users failed: {r.text}"
