"""Tests for Staff Transport feature: item type, 20% commission rate, vehicle restrictions, per-person pickup_locations"""
import pytest
import requests
import os

BASE_URL = os.environ.get('EXPO_BACKEND_URL', '').rstrip('/')

@pytest.fixture
def api_client():
    session = requests.Session()
    session.headers.update({"Content-Type": "application/json"})
    return session

@pytest.fixture
def user_token(api_client):
    r = api_client.post(f"{BASE_URL}/api/auth/login", json={"email": "sarah@test.com", "password": "Test1234!"})
    if r.status_code != 200:
        pytest.skip("User login failed")
    return r.json().get("token")

@pytest.fixture
def driver_token(api_client):
    r = api_client.post(f"{BASE_URL}/api/auth/login", json={"email": "james@test.com", "password": "Test1234!"})
    if r.status_code != 200:
        pytest.skip("Driver login failed")
    return r.json().get("token")

class TestHealthAndConfig:
    """Backend health and configuration"""

    def test_backend_reachable(self, api_client):
        """Verify backend is running (no health endpoint, use auth endpoint)"""
        r = api_client.post(f"{BASE_URL}/api/auth/login", json={"email": "noop@test.com", "password": "noop"})
        assert r.status_code in [401, 400, 404], f"Backend unreachable or crashed: {r.status_code} {r.text}"

class TestStaffTransportJobCreation:
    """Staff transport job creation and commission"""

    created_job_id = None
    created_job_with_locations_id = None

    def test_create_staff_transport_job(self, api_client, user_token):
        """Create a staff_transport job and verify it persists"""
        api_client.headers["Authorization"] = f"Bearer {user_token}"
        payload = {
            "item_type": "staff_transport",
            "pickup_location": "TEST_ Sandton City, Johannesburg",
            "dropoff_location": "TEST_ Rosebank Mall, Johannesburg",
            "pickup_date": "2026-03-15",
            "pickup_time": "08:00 AM",
            "vehicle_type": "bus",
            "bus_seats": "mini_bus",
            "number_of_people": "15",
            "additional_info": "TEST_ staff transport test job",
            "photos": []
        }
        r = api_client.post(f"{BASE_URL}/api/jobs", json=payload)
        assert r.status_code == 200 or r.status_code == 201, f"Job creation failed: {r.status_code} {r.text}"
        data = r.json()
        assert data.get("item_type") == "staff_transport", f"item_type mismatch: {data}"
        assert data.get("number_of_people") == "15", f"number_of_people mismatch: {data}"
        TestStaffTransportJobCreation.created_job_id = data.get("id")

    def test_create_staff_transport_job_with_pickup_locations(self, api_client, user_token):
        """Create a staff_transport job with 3 per-person pickup locations"""
        api_client.headers["Authorization"] = f"Bearer {user_token}"
        payload = {
            "item_type": "staff_transport",
            "pickup_location": "TEST_ Person 1 Location, Johannesburg",
            "pickup_locations": [
                "TEST_ Person 1 Location, Johannesburg",
                "TEST_ Person 2 Location, Sandton",
                "TEST_ Person 3 Location, Fourways"
            ],
            "dropoff_location": "TEST_ Office Park, Midrand",
            "pickup_date": "2026-03-20",
            "pickup_time": "07:30 AM",
            "vehicle_type": "small_vehicle",
            "number_of_people": "3",
            "additional_info": "TEST_ staff transport with pickup locations",
            "photos": []
        }
        r = api_client.post(f"{BASE_URL}/api/jobs", json=payload)
        assert r.status_code in [200, 201], f"Job creation with pickup_locations failed: {r.status_code} {r.text}"
        data = r.json()
        assert data.get("item_type") == "staff_transport"
        assert isinstance(data.get("pickup_locations"), list), f"pickup_locations should be a list: {data}"
        assert len(data.get("pickup_locations", [])) == 3, f"Expected 3 pickup_locations, got: {data.get('pickup_locations')}"
        assert data["pickup_locations"][0] == "TEST_ Person 1 Location, Johannesburg"
        assert data["pickup_locations"][1] == "TEST_ Person 2 Location, Sandton"
        assert data["pickup_locations"][2] == "TEST_ Person 3 Location, Fourways"
        TestStaffTransportJobCreation.created_job_with_locations_id = data.get("id")

    def test_get_staff_transport_job_has_correct_fields(self, api_client, user_token):
        """Verify the created job returns staff_transport type"""
        if not TestStaffTransportJobCreation.created_job_id:
            pytest.skip("No created job ID")
        api_client.headers["Authorization"] = f"Bearer {user_token}"
        r = api_client.get(f"{BASE_URL}/api/jobs/{TestStaffTransportJobCreation.created_job_id}")
        assert r.status_code == 200, f"Get job failed: {r.text}"
        data = r.json()
        assert data.get("item_type") == "staff_transport"
        assert data.get("vehicle_type") in ["bus", "private_vehicle", "small_vehicle"], f"Vehicle type unexpected: {data.get('vehicle_type')}"

    def test_get_job_has_pickup_locations_array(self, api_client, user_token):
        """GET on staff transport job returns pickup_locations array with correct values"""
        if not TestStaffTransportJobCreation.created_job_with_locations_id:
            pytest.skip("No created job with pickup locations")
        api_client.headers["Authorization"] = f"Bearer {user_token}"
        r = api_client.get(f"{BASE_URL}/api/jobs/{TestStaffTransportJobCreation.created_job_with_locations_id}")
        assert r.status_code == 200, f"Get job failed: {r.text}"
        data = r.json()
        assert data.get("item_type") == "staff_transport"
        locs = data.get("pickup_locations")
        assert isinstance(locs, list), f"pickup_locations should be a list: {data}"
        assert len(locs) == 3, f"Expected 3 locations, got: {locs}"
        assert locs[0] == "TEST_ Person 1 Location, Johannesburg"
        assert locs[2] == "TEST_ Person 3 Location, Fourways"
        # pickup_location (single) should be first location
        assert data.get("pickup_location") == "TEST_ Person 1 Location, Johannesburg"

    def test_cleanup_job_with_locations(self, api_client, user_token):
        """Delete the pickup_locations test job"""
        if not TestStaffTransportJobCreation.created_job_with_locations_id:
            pytest.skip("No job to clean up")
        api_client.headers["Authorization"] = f"Bearer {user_token}"
        r = api_client.delete(f"{BASE_URL}/api/jobs/{TestStaffTransportJobCreation.created_job_with_locations_id}")
        assert r.status_code in [200, 204, 400, 404]

    def test_driver_quote_uses_20pct_commission_for_staff_transport(self, api_client, driver_token):
        """Submit a quote on staff_transport job and verify 20% commission is applied"""
        if not TestStaffTransportJobCreation.created_job_id:
            pytest.skip("No created job ID")
        api_client.headers["Authorization"] = f"Bearer {driver_token}"
        payload = {
            "job_id": TestStaffTransportJobCreation.created_job_id,
            "amount": 1000.0,
            "message": "TEST_ staff transport quote"
        }
        r = api_client.post(f"{BASE_URL}/api/quotes", json=payload)
        assert r.status_code == 200 or r.status_code == 201, f"Quote creation failed: {r.status_code} {r.text}"
        data = r.json()
        # 20% commission on 1000 = 200, earnings = 800
        commission = data.get("commission")
        earnings = data.get("driver_earnings")
        assert commission is not None, f"commission field missing: {data}"
        assert abs(commission - 200.0) < 0.01, f"Expected 20% commission (200), got: {commission}"
        assert abs(earnings - 800.0) < 0.01, f"Expected earnings 800, got: {earnings}"

    def test_cleanup_staff_transport_job(self, api_client, user_token):
        """Delete the test job"""
        if not TestStaffTransportJobCreation.created_job_id:
            pytest.skip("No created job to clean up")
        api_client.headers["Authorization"] = f"Bearer {user_token}"
        r = api_client.delete(f"{BASE_URL}/api/jobs/{TestStaffTransportJobCreation.created_job_id}")
        # Accept 200, 204, or 404 (already deleted)
        assert r.status_code in [200, 204, 400, 404], f"Cleanup failed: {r.status_code} {r.text}"

class TestRegularJobCommission:
    """Standard job gets 8% commission"""

    created_job_id = None

    def test_create_regular_job(self, api_client, user_token):
        """Create furniture_moving job"""
        api_client.headers["Authorization"] = f"Bearer {user_token}"
        payload = {
            "item_type": "furniture_moving",
            "pickup_location": "TEST_ Cape Town Station",
            "dropoff_location": "TEST_ V&A Waterfront",
            "pickup_date": "2026-03-20",
            "pickup_time": "09:00 AM",
            "vehicle_type": "van",
            "additional_info": "TEST_ regular job test",
            "photos": ["data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAT8AKf/Z"]
        }
        r = api_client.post(f"{BASE_URL}/api/jobs", json=payload)
        assert r.status_code in [200, 201], f"Job creation failed: {r.status_code} {r.text}"
        TestRegularJobCommission.created_job_id = r.json().get("id")

    def test_driver_quote_uses_8pct_commission_for_regular_job(self, api_client, driver_token):
        """Regular job quote should use 8% commission"""
        if not TestRegularJobCommission.created_job_id:
            pytest.skip("No created job ID")
        api_client.headers["Authorization"] = f"Bearer {driver_token}"
        payload = {
            "job_id": TestRegularJobCommission.created_job_id,
            "amount": 1000.0,
            "message": "TEST_ regular quote"
        }
        r = api_client.post(f"{BASE_URL}/api/quotes", json=payload)
        assert r.status_code in [200, 201], f"Quote creation failed: {r.status_code} {r.text}"
        data = r.json()
        commission = data.get("commission")
        earnings = data.get("driver_earnings")
        assert commission is not None, f"commission field missing: {data}"
        assert abs(commission - 80.0) < 0.01, f"Expected 8% commission (80), got: {commission}"
        assert abs(earnings - 920.0) < 0.01, f"Expected earnings 920, got: {earnings}"

    def test_cleanup_regular_job(self, api_client, user_token):
        if not TestRegularJobCommission.created_job_id:
            pytest.skip("No created job to clean up")
        api_client.headers["Authorization"] = f"Bearer {user_token}"
        r = api_client.delete(f"{BASE_URL}/api/jobs/{TestRegularJobCommission.created_job_id}")
        assert r.status_code in [200, 204, 400, 404], f"Cleanup failed: {r.status_code} {r.text}"
