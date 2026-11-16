"""Tests for new features: Wallet Management and Job Search endpoints"""
import pytest
import requests
import os

BASE_URL = os.environ.get('EXPO_PUBLIC_ADMIN_API_URL', '').rstrip('/')

ADMIN_EMAIL = "moverinfo1@gmail.com"
ADMIN_PASSWORD = "2AfPncYo7QAsVqby5Te0qSqWTi2uzHPi"


@pytest.fixture(scope="module")
def admin_token():
    resp = requests.post(f"{BASE_URL}/api/auth/admin/login", json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD})
    if resp.status_code != 200:
        pytest.skip(f"Admin login failed: {resp.status_code} {resp.text}")
    data = resp.json()
    token = data.get("token") or data.get("access_token")
    if not token:
        pytest.skip(f"No token in response: {data}")
    return token


@pytest.fixture(scope="module")
def auth_headers(admin_token):
    return {"Authorization": f"Bearer {admin_token}"}


class TestAdminLogin:
    """Test admin authentication"""

    def test_login_success(self):
        resp = requests.post(f"{BASE_URL}/api/auth/admin/login", json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD})
        assert resp.status_code == 200, f"Login failed: {resp.text}"
        data = resp.json()
        token = data.get("token") or data.get("access_token")
        assert token, "No token in response"
        print(f"PASS: Admin login - got token")

    def test_login_wrong_password(self):
        resp = requests.post(f"{BASE_URL}/api/auth/admin/login", json={"email": ADMIN_EMAIL, "password": "wrongpass"})
        assert resp.status_code in (400, 401, 403), f"Expected auth error, got {resp.status_code}"
        print(f"PASS: Wrong password rejected with {resp.status_code}")


class TestJobSearch:
    """Test GET /api/admin/jobs/search"""

    def test_jobs_search_too_short(self, auth_headers):
        resp = requests.get(f"{BASE_URL}/api/admin/jobs/search", params={"q": "a"}, headers=auth_headers)
        assert resp.status_code == 200
        assert resp.json() == [], f"Expected empty list for short query, got {resp.json()}"
        print("PASS: Job search with 1 char returns empty list")

    def test_jobs_search_valid_query(self, auth_headers):
        resp = requests.get(f"{BASE_URL}/api/admin/jobs/search", params={"q": "jo"}, headers=auth_headers)
        assert resp.status_code == 200
        data = resp.json()
        assert isinstance(data, list), "Response should be a list"
        print(f"PASS: Job search with 'jo' returned {len(data)} results")
        if len(data) > 0:
            job = data[0]
            assert "id" in job
            assert "job_number" in job
            assert "status" in job
            print(f"PASS: Job result has required fields: id, job_number, status")

    def test_jobs_search_no_auth(self):
        resp = requests.get(f"{BASE_URL}/api/admin/jobs/search", params={"q": "test"})
        assert resp.status_code in (401, 403), f"Expected auth error, got {resp.status_code}"
        print(f"PASS: Unauthenticated request rejected with {resp.status_code}")


class TestWalletSearch:
    """Test GET /api/admin/wallets/search"""

    def test_wallet_search_too_short(self, auth_headers):
        resp = requests.get(f"{BASE_URL}/api/admin/wallets/search", params={"q": "a"}, headers=auth_headers)
        assert resp.status_code == 200
        assert resp.json() == [], f"Expected empty list for short query"
        print("PASS: Wallet search with 1 char returns empty list")

    def test_wallet_search_valid_query(self, auth_headers):
        resp = requests.get(f"{BASE_URL}/api/admin/wallets/search", params={"q": "sa"}, headers=auth_headers)
        assert resp.status_code == 200
        data = resp.json()
        assert isinstance(data, list), "Response should be a list"
        print(f"PASS: Wallet search with 'sa' returned {len(data)} results")
        if len(data) > 0:
            account = data[0]
            assert "id" in account
            assert "account_type" in account
            assert "full_name" in account
            assert "balance" in account
            assert "currency_symbol" in account
            print(f"PASS: Account result has required fields")
            return account

    def test_wallet_search_no_auth(self):
        resp = requests.get(f"{BASE_URL}/api/admin/wallets/search", params={"q": "test"})
        assert resp.status_code in (401, 403)
        print(f"PASS: Unauthenticated wallet search rejected")


class TestWalletAdjustments:
    """Test GET /api/admin/wallets/adjustments"""

    def test_recent_adjustments(self, auth_headers):
        resp = requests.get(f"{BASE_URL}/api/admin/wallets/adjustments", headers=auth_headers)
        assert resp.status_code == 200
        data = resp.json()
        assert isinstance(data, list)
        print(f"PASS: Recent adjustments returned {len(data)} items")
        if len(data) > 0:
            adj = data[0]
            assert "direction" in adj
            assert "amount" in adj
            assert "reason" in adj
            assert "balance_after" in adj
            print("PASS: Adjustment has required fields")

    def test_recent_adjustments_with_limit(self, auth_headers):
        resp = requests.get(f"{BASE_URL}/api/admin/wallets/adjustments", params={"limit": 5}, headers=auth_headers)
        assert resp.status_code == 200
        data = resp.json()
        assert len(data) <= 5
        print(f"PASS: Adjustments limit=5 returned {len(data)} items")


class TestWalletDetail:
    """Test GET /api/admin/wallets/{account_type}/{account_id}"""

    def test_wallet_detail_invalid_id(self, auth_headers):
        resp = requests.get(f"{BASE_URL}/api/admin/wallets/user/invalidid", headers=auth_headers)
        assert resp.status_code in (400, 404, 422)
        print(f"PASS: Invalid account ID returns {resp.status_code}")

    def test_wallet_detail_invalid_type(self, auth_headers):
        resp = requests.get(f"{BASE_URL}/api/admin/wallets/invalid_type/507f1f77bcf86cd799439011", headers=auth_headers)
        assert resp.status_code in (400, 422)
        print(f"PASS: Invalid account type returns {resp.status_code}")
