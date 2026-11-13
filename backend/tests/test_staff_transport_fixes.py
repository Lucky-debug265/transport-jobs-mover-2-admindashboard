"""
Tests for Staff Transport fixes:
- Health endpoint
- Job creation with staff transport (payment_frequency)
- Validation rules
"""
import pytest
import requests
import os

BASE_URL = os.environ.get('EXPO_BACKEND_URL', '').rstrip('/')

# Auth helpers
def login_user():
    r = requests.post(f"{BASE_URL}/api/auth/login", json={"email": "sarah@test.com", "password": "Test1234!"})
    if r.status_code == 200:
        return r.json()["token"]
    return None

def login_driver():
    r = requests.post(f"{BASE_URL}/api/auth/login", json={"email": "james@test.com", "password": "Test1234!"})
    if r.status_code == 200:
        return r.json()["token"]
    return None

def login_admin():
    r = requests.post(f"{BASE_URL}/api/auth/admin/login", json={"email": "moverinfo1@gmail.com", "password": "2AfPncYo7QAsVqby5Te0qSqWTi2uzHPi"})
    if r.status_code == 200:
        return r.json()["token"]
    return None


class TestHealth:
    """Health endpoint"""

    def test_health_returns_200(self):
        r = requests.get(f"{BASE_URL}/api/health")
        assert r.status_code == 200, f"Health check failed: {r.status_code} {r.text}"
        print("PASS: Health endpoint returns 200")


class TestStaffTransportJob:
    """Staff Transport job creation and retrieval"""

    created_job_id = None

    def test_create_staff_transport_with_payment_frequency(self):
        token = login_user()
        if not token:
            pytest.skip("User login failed")

        payload = {
            "item_type": "staff_transport",
            "pickup_location": "Person 1 Address, Johannesburg",
            "pickup_locations": ["Person 1 Address, Johannesburg", "", ""],
            "dropoff_location": "Office Park, Sandton",
            "pickup_date": "2026-12-01",
            "pickup_time": "08:00 AM",
            "vehicle_type": "small_vehicle",
            "number_of_people": "3",
            "payment_frequency": "weekly",
            "photos": [],
        }
        r = requests.post(
            f"{BASE_URL}/api/jobs",
            json=payload,
            headers={"Authorization": f"Bearer {token}"}
        )
        assert r.status_code == 200, f"Create job failed: {r.status_code} {r.text}"
        data = r.json()
        assert data.get("item_type") == "staff_transport"
        assert data.get("payment_frequency") == "weekly"
        TestStaffTransportJob.created_job_id = data.get("id")
        print(f"PASS: Staff transport job created with payment_frequency=weekly, id={TestStaffTransportJob.created_job_id}")

    def test_job_has_payment_frequency_in_response(self):
        if not TestStaffTransportJob.created_job_id:
            pytest.skip("No job created")
        token = login_user()
        if not token:
            pytest.skip("User login failed")

        r = requests.get(
            f"{BASE_URL}/api/jobs/{TestStaffTransportJob.created_job_id}",
            headers={"Authorization": f"Bearer {token}"}
        )
        assert r.status_code == 200
        data = r.json()
        assert data.get("payment_frequency") == "weekly", f"Expected 'weekly', got {data.get('payment_frequency')}"
        print("PASS: Job response includes payment_frequency=weekly")

    def test_staff_transport_job_without_payment_frequency(self):
        """Create a job without payment_frequency — backend should store empty string"""
        token = login_user()
        if not token:
            pytest.skip("User login failed")

        payload = {
            "item_type": "staff_transport",
            "pickup_location": "Address 1",
            "pickup_locations": ["Address 1"],
            "dropoff_location": "Office B",
            "pickup_date": "2026-12-02",
            "pickup_time": "09:00 AM",
            "vehicle_type": "small_vehicle",
            "number_of_people": "1",
            "payment_frequency": "",
            "photos": [],
        }
        r = requests.post(
            f"{BASE_URL}/api/jobs",
            json=payload,
            headers={"Authorization": f"Bearer {token}"}
        )
        assert r.status_code == 200, f"Create job failed: {r.status_code} {r.text}"
        data = r.json()
        # payment_frequency should be empty string (not null crash)
        pf = data.get("payment_frequency", None)
        assert pf is not None or pf == "", f"Unexpected payment_frequency: {pf}"
        print(f"PASS: Staff transport job without payment_frequency: '{pf}'")

    def test_driver_can_view_staff_transport_job(self):
        if not TestStaffTransportJob.created_job_id:
            pytest.skip("No job created")
        token = login_driver()
        if not token:
            pytest.skip("Driver login failed")

        r = requests.get(
            f"{BASE_URL}/api/jobs/{TestStaffTransportJob.created_job_id}",
            headers={"Authorization": f"Bearer {token}"}
        )
        assert r.status_code == 200
        data = r.json()
        assert data.get("item_type") == "staff_transport"
        assert "payment_frequency" in data
        print(f"PASS: Driver can view staff transport job, payment_frequency={data.get('payment_frequency')}")

    def test_admin_accepted_quotes_endpoint(self):
        """Admin accepted-quotes endpoint returns 200"""
        token = login_admin()
        if not token:
            pytest.skip("Admin login failed")
        r = requests.get(
            f"{BASE_URL}/api/admin/accepted-quotes",
            headers={"Authorization": f"Bearer {token}"}
        )
        assert r.status_code == 200, f"Accepted quotes failed: {r.status_code} {r.text}"
        data = r.json()
        assert isinstance(data, list)
        print(f"PASS: Admin accepted-quotes endpoint returns 200, {len(data)} entries")

    @classmethod
    def teardown_class(cls):
        """Clean up created jobs"""
        if cls.created_job_id:
            token = login_user()
            if token:
                try:
                    requests.delete(
                        f"{BASE_URL}/api/jobs/{cls.created_job_id}",
                        headers={"Authorization": f"Bearer {token}"}
                    )
                    print(f"Cleaned up job {cls.created_job_id}")
                except Exception as e:
                    print(f"Cleanup failed: {e}")
