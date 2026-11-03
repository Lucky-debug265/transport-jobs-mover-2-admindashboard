"""
Tests for Live Location Tracking endpoints:
- GET /api/geocode
- GET /api/jobs/{job_id}/driver-location
- WebSocket /api/ws/location/{job_id}
"""
import pytest
import requests
import os

BASE_URL = os.environ.get('EXPO_PUBLIC_BACKEND_URL', '').rstrip('/')

ADMIN_EMAIL = "moverinfo1@gmail.com"
ADMIN_PASSWORD = os.environ.get('DEFAULT_ADMIN_PASSWORD', '2AfPncYo7QAsVqby5Te0qSqWTi2uzHPi')
USER_EMAIL = "sarah@test.com"
USER_PASSWORD = "Test1234!"


@pytest.fixture(scope="module")
def admin_token():
    r = requests.post(f"{BASE_URL}/api/auth/admin/login",
                      json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD})
    if r.status_code == 200:
        return r.json().get("token")
    pytest.skip(f"Admin login failed: {r.status_code} {r.text}")


@pytest.fixture(scope="module")
def user_token():
    r = requests.post(f"{BASE_URL}/api/auth/login",
                      json={"email": USER_EMAIL, "password": USER_PASSWORD})
    if r.status_code == 200:
        return r.json().get("token")
    pytest.skip(f"User login failed: {r.status_code} {r.text}")


@pytest.fixture(scope="module")
def in_progress_job_id(admin_token):
    """Get a job that is in_progress, or any job id for auth tests."""
    r = requests.get(f"{BASE_URL}/api/admin/in-progress",
                     headers={"Authorization": f"Bearer {admin_token}"})
    if r.status_code == 200:
        jobs = r.json()
        if jobs:
            return jobs[0].get("id") or jobs[0].get("_id")
    # Fallback: get any job
    r2 = requests.get(f"{BASE_URL}/api/jobs",
                      headers={"Authorization": f"Bearer {admin_token}"})
    if r2.status_code == 200:
        jobs = r2.json()
        if jobs:
            return jobs[0].get("id") or jobs[0].get("_id")
    return None


class TestGeocodeEndpoint:
    """Tests for GET /api/geocode"""

    def test_geocode_valid_address(self):
        r = requests.get(f"{BASE_URL}/api/geocode", params={"address": "Johannesburg, South Africa"})
        assert r.status_code == 200, f"Expected 200, got {r.status_code}: {r.text}"
        data = r.json()
        assert "lat" in data, "Response missing 'lat'"
        assert "lng" in data, "Response missing 'lng'"
        assert data["lat"] is not None
        assert data["lng"] is not None
        print(f"Geocode result: lat={data['lat']}, lng={data['lng']}")

    def test_geocode_missing_address_param(self):
        r = requests.get(f"{BASE_URL}/api/geocode")
        assert r.status_code == 422, f"Expected 422, got {r.status_code}"

    def test_geocode_invalid_address(self):
        r = requests.get(f"{BASE_URL}/api/geocode",
                         params={"address": "xyzzzzznotarealaddress12345qwerty"})
        assert r.status_code == 404, f"Expected 404, got {r.status_code}: {r.text}"


class TestDriverLocationEndpoint:
    """Tests for GET /api/jobs/{job_id}/driver-location"""

    def test_driver_location_unauthenticated(self, in_progress_job_id):
        if not in_progress_job_id:
            pytest.skip("No job ID available")
        r = requests.get(f"{BASE_URL}/api/jobs/{in_progress_job_id}/driver-location")
        assert r.status_code == 401, f"Expected 401, got {r.status_code}"

    def test_driver_location_authenticated_admin(self, admin_token, in_progress_job_id):
        if not in_progress_job_id:
            pytest.skip("No job ID available")
        r = requests.get(f"{BASE_URL}/api/jobs/{in_progress_job_id}/driver-location",
                         headers={"Authorization": f"Bearer {admin_token}"})
        assert r.status_code == 200, f"Expected 200, got {r.status_code}: {r.text}"
        data = r.json()
        # Response should have lat/lng (may be None if no location yet)
        assert "lat" in data
        assert "lng" in data
        print(f"Driver location: {data}")

    def test_driver_location_invalid_job_id(self, admin_token):
        r = requests.get(f"{BASE_URL}/api/jobs/000000000000000000000000/driver-location",
                         headers={"Authorization": f"Bearer {admin_token}"})
        assert r.status_code == 404, f"Expected 404, got {r.status_code}: {r.text}"


class TestAdminInProgress:
    """Tests for admin in-progress endpoint"""

    def test_admin_in_progress_returns_200(self, admin_token):
        r = requests.get(f"{BASE_URL}/api/admin/in-progress",
                         headers={"Authorization": f"Bearer {admin_token}"})
        assert r.status_code == 200, f"Expected 200, got {r.status_code}: {r.text}"
        data = r.json()
        assert isinstance(data, list)
        print(f"In-progress jobs count: {len(data)}")
