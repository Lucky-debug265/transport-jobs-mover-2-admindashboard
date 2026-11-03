"""
Tests for driver verification partial-save and admin email notification features.
Covers: GET /driver/verification, POST /driver/verify (partial, full, duplicate).
"""
import pytest
import requests
import os
import uuid

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL", "").rstrip("/")

DRIVER_EMAIL = "james@test.com"
DRIVER_PASSWORD = "Test1234!"
ADMIN_EMAIL = "moverinfo1@gmail.com"
ADMIN_PASSWORD = "2AfPncYo7QAsVqby5Te0qSqWTi2uzHPi"

# Tiny 1x1 red JPEG base64 for doc uploads
TINY_JPEG = (
    "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAgGBgcGBQgHBwcJCQgK"
    "DBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJ"
    "CQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIy"
    "MjIyMjL/wAARCAABAAEDASIAAhEBAxEB/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAA"
    "AAAAAAAAAAP/EABQBAQAAAAAAAAAAAAAAAAAAAAD/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIR"
    "AxEAPwCwABmX/9k="
)


@pytest.fixture(scope="module")
def driver_token():
    resp = requests.post(f"{BASE_URL}/api/auth/login", json={"email": DRIVER_EMAIL, "password": DRIVER_PASSWORD})
    assert resp.status_code == 200, f"Driver login failed: {resp.text}"
    return resp.json()["token"]


@pytest.fixture(scope="module")
def new_driver_token():
    """Login as a pre-created TEST driver (inserted directly into DB with email_verified=True)."""
    email = "test_newdrv_abc123@test.com"
    resp = requests.post(f"{BASE_URL}/api/auth/login", json={"email": email, "password": "Test1234!"})
    if resp.status_code != 200:
        pytest.skip(f"test driver login failed: {resp.text}")
    # Reset their verification docs to empty for a clean first-time test
    import asyncio
    from motor.motor_asyncio import AsyncIOMotorClient
    async def reset():
        client = AsyncIOMotorClient("mongodb://localhost:27017")
        db = client["test_database"]
        await db.users.update_one(
            {"email": email},
            {"$set": {"verification_docs": {}, "all_docs_notified": False}},
            upsert=False
        )
    asyncio.run(reset())
    # Re-login after reset
    resp = requests.post(f"{BASE_URL}/api/auth/login", json={"email": email, "password": "Test1234!"})
    return resp.json()["token"]


# ── Auth guards ───────────────────────────────────────────────────────────────

class TestAuthGuards:
    """GET and POST endpoints must be auth-protected."""

    def test_get_verification_no_token_returns_401(self):
        resp = requests.get(f"{BASE_URL}/api/driver/verification")
        assert resp.status_code == 401, f"Expected 401 got {resp.status_code}: {resp.text}"
        print("PASS: GET /driver/verification → 401 without token")

    def test_post_verify_no_token_returns_401(self):
        resp = requests.post(f"{BASE_URL}/api/driver/verify", json={"vehicle_type": "van"})
        assert resp.status_code == 401, f"Expected 401 got {resp.status_code}: {resp.text}"
        print("PASS: POST /driver/verify → 401 without token")

    def test_get_verification_user_role_returns_403(self):
        # Login as user (sarah)
        resp = requests.post(f"{BASE_URL}/api/auth/login", json={"email": "sarah@test.com", "password": "Test1234!"})
        if resp.status_code != 200:
            pytest.skip("sarah@test.com not available")
        token = resp.json()["token"]
        r = requests.get(f"{BASE_URL}/api/driver/verification", headers={"Authorization": f"Bearer {token}"})
        assert r.status_code == 403, f"Expected 403 for non-driver, got {r.status_code}"
        print("PASS: GET /driver/verification → 403 for non-driver role")


# ── GET /driver/verification ──────────────────────────────────────────────────

class TestGetVerificationStatus:
    """Existing driver (james) — already fully verified."""

    def test_returns_200(self, driver_token):
        resp = requests.get(
            f"{BASE_URL}/api/driver/verification",
            headers={"Authorization": f"Bearer {driver_token}"}
        )
        assert resp.status_code == 200, f"Expected 200 got {resp.status_code}: {resp.text}"
        print("PASS: GET /driver/verification → 200")

    def test_response_has_required_fields(self, driver_token):
        resp = requests.get(
            f"{BASE_URL}/api/driver/verification",
            headers={"Authorization": f"Bearer {driver_token}"}
        )
        data = resp.json()
        for field in ["docs_present", "all_docs_complete", "vehicle_type", "phone", "license_plate", "verification_status"]:
            assert field in data, f"Missing field: {field}"
        print(f"PASS: all required fields present: {list(data.keys())}")

    def test_docs_present_is_dict_of_booleans(self, driver_token):
        resp = requests.get(
            f"{BASE_URL}/api/driver/verification",
            headers={"Authorization": f"Bearer {driver_token}"}
        )
        docs = resp.json()["docs_present"]
        assert isinstance(docs, dict), "docs_present should be a dict"
        for k, v in docs.items():
            assert isinstance(v, bool), f"docs_present[{k}] should be bool, got {type(v)}"
        print(f"PASS: docs_present = {docs}")

    def test_james_all_docs_complete_true(self, driver_token):
        resp = requests.get(
            f"{BASE_URL}/api/driver/verification",
            headers={"Authorization": f"Bearer {driver_token}"}
        )
        data = resp.json()
        assert data["all_docs_complete"] is True, f"james should have all docs complete, got: {data}"
        print("PASS: james all_docs_complete=True")

    def test_james_vehicle_type_van(self, driver_token):
        resp = requests.get(
            f"{BASE_URL}/api/driver/verification",
            headers={"Authorization": f"Bearer {driver_token}"}
        )
        data = resp.json()
        assert data["vehicle_type"] == "van", f"Expected van, got {data.get('vehicle_type')}"
        print("PASS: james vehicle_type=van")


# ── POST /driver/verify — partial save ───────────────────────────────────────

class TestPartialVerificationSave:
    """Existing fully-verified driver re-submits with partial data."""

    def test_partial_save_returns_200(self, driver_token):
        payload = {
            "vehicle_type": "van",
            "license_doc": TINY_JPEG,
            # missing the other 4 required docs — but james already has them
        }
        resp = requests.post(
            f"{BASE_URL}/api/driver/verify",
            json=payload,
            headers={"Authorization": f"Bearer {driver_token}"}
        )
        assert resp.status_code == 200, f"Expected 200 got {resp.status_code}: {resp.text}"
        print("PASS: POST /driver/verify partial → 200")

    def test_partial_save_response_has_docs_present(self, driver_token):
        payload = {"vehicle_type": "van", "license_doc": TINY_JPEG}
        resp = requests.post(
            f"{BASE_URL}/api/driver/verify",
            json=payload,
            headers={"Authorization": f"Bearer {driver_token}"}
        )
        data = resp.json()
        assert "docs_present" in data
        assert "all_docs_complete" in data
        assert "admin_notified" in data
        print(f"PASS: partial save response fields present, admin_notified={data['admin_notified']}")

    def test_james_already_complete_admin_notified_false(self, driver_token):
        """
        james was already complete before this call, so admin should NOT be notified again.
        """
        payload = {"vehicle_type": "van", "license_doc": TINY_JPEG}
        resp = requests.post(
            f"{BASE_URL}/api/driver/verify",
            json=payload,
            headers={"Authorization": f"Bearer {driver_token}"}
        )
        data = resp.json()
        assert data["admin_notified"] is False, f"Expected admin_notified=False (already complete), got {data}"
        print("PASS: re-submit when already complete → admin_notified=False")

    def test_message_reflects_complete_status(self, driver_token):
        payload = {"vehicle_type": "van", "license_doc": TINY_JPEG}
        resp = requests.post(
            f"{BASE_URL}/api/driver/verify",
            json=payload,
            headers={"Authorization": f"Bearer {driver_token}"}
        )
        data = resp.json()
        assert "message" in data
        # james is fully complete — should get the "all docs submitted" message
        assert "24" in data["message"] or "verify" in data["message"].lower(), f"Unexpected message: {data['message']}"
        print(f"PASS: message = '{data['message']}'")


# ── POST /driver/verify — first-time full submit (new driver) ─────────────────

class TestFirstTimeFullSubmit:
    """
    Brand-new driver: submit 3 docs → all_docs_complete=False, admin_notified=False.
    Then submit remaining 2 docs → all_docs_complete=True, admin_notified=True.
    """

    def _submit(self, token, docs: dict):
        payload = {"vehicle_type": "van", **docs}
        return requests.post(
            f"{BASE_URL}/api/driver/verify",
            json=payload,
            headers={"Authorization": f"Bearer {token}"}
        )

    def test_partial_3_docs_not_complete(self, new_driver_token):
        resp = self._submit(new_driver_token, {
            "license_doc": TINY_JPEG,
            "roadworthy_doc": TINY_JPEG,
            "police_clearance_doc": TINY_JPEG,
        })
        assert resp.status_code == 200, f"{resp.status_code}: {resp.text}"
        data = resp.json()
        assert data["all_docs_complete"] is False, f"Should not be complete with only 3 docs: {data}"
        assert data["admin_notified"] is False, f"Should not notify admin with only 3 docs: {data}"
        print(f"PASS: 3/5 docs → all_docs_complete=False, admin_notified=False")

    def test_get_status_shows_partial(self, new_driver_token):
        resp = requests.get(
            f"{BASE_URL}/api/driver/verification",
            headers={"Authorization": f"Bearer {new_driver_token}"}
        )
        data = resp.json()
        assert data["all_docs_complete"] is False
        present = data["docs_present"]
        assert present["license"] is True
        assert present["roadworthy"] is True
        assert present["police_clearance"] is True
        assert present["id_doc"] is False
        assert present["profile_photo"] is False
        print(f"PASS: GET status shows partial: {present}")

    def test_complete_with_remaining_2_notifies_admin(self, new_driver_token):
        resp = self._submit(new_driver_token, {
            "id_doc": TINY_JPEG,
            "profile_photo": TINY_JPEG,
        })
        assert resp.status_code == 200, f"{resp.status_code}: {resp.text}"
        data = resp.json()
        assert data["all_docs_complete"] is True, f"Should be complete now: {data}"
        assert data["admin_notified"] is True, f"Admin should be notified on first completion: {data}"
        print(f"PASS: 5/5 docs → all_docs_complete=True, admin_notified=True")

    def test_resubmit_no_double_notification(self, new_driver_token):
        resp = self._submit(new_driver_token, {
            "license_doc": TINY_JPEG,
        })
        assert resp.status_code == 200
        data = resp.json()
        assert data["admin_notified"] is False, f"Should NOT notify admin again: {data}"
        print("PASS: second complete submission → admin_notified=False")
