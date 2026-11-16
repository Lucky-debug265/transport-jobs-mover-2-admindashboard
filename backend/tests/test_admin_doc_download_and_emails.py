"""Test admin document download endpoints (token rotation fix) and email notification code."""
import pytest
import requests
import os

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL", "").rstrip("/")


@pytest.fixture(scope="module")
def admin_token():
    resp = requests.post(f"{BASE_URL}/api/auth/admin/login", json={
        "email": "moverinfo1@gmail.com",
        "password": "2AfPncYo7QAsVqby5Te0qSqWTi2uzHPi"
    })
    assert resp.status_code == 200, f"Admin login failed: {resp.text}"
    data = resp.json()
    assert "token" in data, f"No token in response: {data}"
    return data["token"]


class TestAdminLogin:
    """Verify admin can log in and get token."""

    def test_admin_login_returns_token(self, admin_token):
        assert admin_token is not None
        assert len(admin_token) > 10
        print(f"Admin token obtained: {admin_token[:30]}...")


class TestPendingDriversEndpoint:
    """Test the pending drivers list endpoint."""

    def test_get_pending_drivers(self, admin_token):
        resp = requests.get(
            f"{BASE_URL}/api/admin/drivers/pending",
            headers={"Authorization": f"Bearer {admin_token}"}
        )
        assert resp.status_code == 200, f"Failed: {resp.text}"
        data = resp.json()
        assert isinstance(data, list)
        print(f"Pending drivers count: {len(data)}")


class TestDownloadAllDocsEndpoint:
    """Test /api/admin/drivers/pending/download-all with token param (rotation-aware fix)."""

    def test_no_token_returns_401(self):
        resp = requests.get(f"{BASE_URL}/api/admin/drivers/pending/download-all")
        assert resp.status_code == 401, f"Expected 401, got {resp.status_code}"
        print("PASS: No token returns 401")

    def test_invalid_token_returns_401(self):
        resp = requests.get(
            f"{BASE_URL}/api/admin/drivers/pending/download-all",
            params={"token": "thisisinvalidtoken"}
        )
        assert resp.status_code == 401, f"Expected 401, got {resp.status_code}"
        body = resp.json()
        assert "invalid" in body.get("detail", "").lower() or "token" in body.get("detail", "").lower()
        print("PASS: Invalid token returns 401 with meaningful message")

    def test_valid_admin_token_does_not_return_invalid_token(self, admin_token):
        """With a valid admin JWT the endpoint should NOT return 'invalid token'.
        It may return 404 (no pending drivers) or 200 (zip) — both are acceptable."""
        resp = requests.get(
            f"{BASE_URL}/api/admin/drivers/pending/download-all",
            params={"token": admin_token}
        )
        # Should NOT be 401 'invalid token'
        assert resp.status_code != 401, (
            f"Got 401 — token was rejected! Detail: {resp.text}\n"
            "This means _iter_jwt_verification_secrets() is NOT being used correctly."
        )
        print(f"PASS: Valid token accepted — status {resp.status_code}")
        # Acceptable outcomes: 200 (zip) or 404 (no pending drivers)
        assert resp.status_code in (200, 404), f"Unexpected status: {resp.status_code} — {resp.text}"


class TestDownloadDriverDocsEndpoint:
    """Test /api/admin/drivers/<id>/download-docs with token param."""

    def test_no_token_returns_401(self):
        resp = requests.get(f"{BASE_URL}/api/admin/drivers/000000000000000000000001/download-docs")
        assert resp.status_code == 401
        print("PASS: No token returns 401")

    def test_invalid_token_returns_401(self):
        resp = requests.get(
            f"{BASE_URL}/api/admin/drivers/000000000000000000000001/download-docs",
            params={"token": "badtoken123"}
        )
        assert resp.status_code == 401
        print("PASS: Invalid token returns 401")

    def test_valid_token_with_nonexistent_driver_returns_400_or_404(self, admin_token):
        """With valid admin token + a non-existent driver ID, should get 400/404 — not 401."""
        resp = requests.get(
            f"{BASE_URL}/api/admin/drivers/000000000000000000000001/download-docs",
            params={"token": admin_token}
        )
        assert resp.status_code != 401, (
            f"Got 401 — valid token was rejected! Detail: {resp.text}"
        )
        assert resp.status_code in (400, 404), f"Unexpected: {resp.status_code} — {resp.text}"
        print(f"PASS: Valid token accepted, driver lookup returned {resp.status_code}")

    def test_valid_token_with_real_pending_driver(self, admin_token):
        """Get a real pending driver and test download endpoint."""
        drivers_resp = requests.get(
            f"{BASE_URL}/api/admin/drivers/pending",
            headers={"Authorization": f"Bearer {admin_token}"}
        )
        assert drivers_resp.status_code == 200
        drivers = drivers_resp.json()
        if not drivers:
            pytest.skip("No pending drivers to test with")

        driver_id = drivers[0]["id"]
        resp = requests.get(
            f"{BASE_URL}/api/admin/drivers/{driver_id}/download-docs",
            params={"token": admin_token}
        )
        assert resp.status_code != 401, (
            f"Valid token rejected for real driver {driver_id}: {resp.text}"
        )
        # Could be 200 (zip) or 404 (no docs uploaded) — both fine
        assert resp.status_code in (200, 404), f"Unexpected: {resp.status_code} — {resp.text}"
        print(f"PASS: Real driver download — status {resp.status_code}")
