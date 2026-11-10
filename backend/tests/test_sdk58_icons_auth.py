"""SDK 58 upgrade regression tests - Icons & Authentication"""
import pytest
import requests
import os

BASE_URL = os.environ.get('EXPO_BACKEND_URL', '').rstrip('/')

@pytest.fixture
def api():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    return s

class TestAuthAPIs:
    """Login endpoints for all 3 user roles"""

    def test_user_login(self, api):
        r = api.post(f"{BASE_URL}/api/auth/login", json={"email": "sarah@test.com", "password": "Test1234!"})
        assert r.status_code == 200
        data = r.json()
        assert "token" in data
        assert "user" in data
        assert data["user"]["user_type"] == "user"

    def test_driver_login(self, api):
        r = api.post(f"{BASE_URL}/api/auth/login", json={"email": "james@test.com", "password": "Test1234!"})
        assert r.status_code == 200
        data = r.json()
        assert "token" in data
        assert "user" in data
        assert data["user"]["user_type"] == "driver"

    def test_admin_login(self, api):
        r = api.post(f"{BASE_URL}/api/auth/admin/login", json={"email": "moverinfo1@gmail.com", "password": "2AfPncYo7QAsVqby5Te0qSqWTi2uzHPi"})
        assert r.status_code == 200
        data = r.json()
        assert "token" in data
        assert "admin" in data

    def test_invalid_credentials(self, api):
        r = api.post(f"{BASE_URL}/api/auth/login", json={"email": "nobody@test.com", "password": "wrong"})
        assert r.status_code in [401, 404]

    def test_user_dashboard_authenticated(self, api):
        # Login then access user dashboard data
        r = api.post(f"{BASE_URL}/api/auth/login", json={"email": "sarah@test.com", "password": "Test1234!"})
        token = r.json()["token"]
        r2 = api.get(f"{BASE_URL}/api/jobs", headers={"Authorization": f"Bearer {token}"})
        assert r2.status_code == 200

    def test_driver_available_jobs_authenticated(self, api):
        r = api.post(f"{BASE_URL}/api/auth/login", json={"email": "james@test.com", "password": "Test1234!"})
        token = r.json()["token"]
        r2 = api.get(f"{BASE_URL}/api/driver/available-jobs", headers={"Authorization": f"Bearer {token}"})
        assert r2.status_code == 200

    def test_registration_new_user(self, api):
        import random
        email = f"TEST_user_{random.randint(1000,9999)}@test.com"
        payload = {
            "email": email,
            "password": "Test1234!",
            "full_name": "TEST User",
            "surname": "Regression",
            "country": "South Africa",
            "province": "Gauteng",
            "user_type": "user",
            "physical_address": "123 Test Street",
            "terms_accepted": True
        }
        r = api.post(f"{BASE_URL}/api/auth/register", json=payload)
        assert r.status_code in [200, 201]
        data = r.json()
        # Either returns token (direct login) or requires email verification
        assert "token" in data or data.get("requires_email_verification") == True
        
        # Cleanup if user was created with token
        if "token" in data:
            token = data["token"]
            user_id = data.get("user", {}).get("id")
            # We can't easily delete, but the TEST_ prefix marks this as test data
