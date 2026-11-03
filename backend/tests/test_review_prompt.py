"""Tests for Rate-the-App review prompt feature:
- login_count increments on /auth/login
- /review-prompt-check logic (multiples of 5, has_rated_app, admin exclusion)
- /mark-app-rated sets has_rated_app=True permanently
"""
import pytest
import requests
import os
from pymongo import MongoClient
from bson import ObjectId

from dotenv import dotenv_values as _dv
_env = _dv("/app/backend/.env")

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL", "").rstrip("/")
MONGO_URL = os.environ.get("MONGO_URL") or _env.get("MONGODB_URI", "")
DB_NAME = os.environ.get("DB_NAME") or _env.get("DB_NAME", "test_database")

USER_EMAIL = "sarah@test.com"
USER_PASS = "Test1234!"
DRIVER_EMAIL = "james@test.com"
DRIVER_PASS = "Test1234!"
ADMIN_EMAIL = "moverinfo1@gmail.com"
ADMIN_PASS = "2AfPncYo7QAsVqby5Te0qSqWTi2uzHPi"


@pytest.fixture(scope="module")
def mongo_db():
    client = MongoClient(MONGO_URL)
    return client[DB_NAME]


@pytest.fixture(scope="module")
def user_token(mongo_db):
    """Get user token and return (token, user_id)"""
    res = requests.post(f"{BASE_URL}/api/auth/login", json={"email": USER_EMAIL, "password": USER_PASS})
    assert res.status_code == 200, f"User login failed: {res.text}"
    token = res.json()["token"]
    # Get user id
    user = mongo_db.users.find_one({"email": USER_EMAIL})
    return token, str(user["_id"])


@pytest.fixture(scope="module")
def driver_token(mongo_db):
    """Get driver token and return (token, driver_id)"""
    res = requests.post(f"{BASE_URL}/api/auth/login", json={"email": DRIVER_EMAIL, "password": DRIVER_PASS})
    assert res.status_code == 200, f"Driver login failed: {res.text}"
    token = res.json()["token"]
    driver = mongo_db.drivers.find_one({"email": DRIVER_EMAIL})
    return token, str(driver["_id"])


@pytest.fixture(scope="module")
def admin_token():
    res = requests.post(f"{BASE_URL}/api/auth/admin/login", json={"email": ADMIN_EMAIL, "password": ADMIN_PASS})
    assert res.status_code == 200, f"Admin login failed: {res.text}"
    return res.json()["token"]


# ── Test 1: login_count incremented on login ─────────────────────────────────
class TestLoginCountIncrement:

    def test_user_login_increments_login_count(self, mongo_db):
        """Login should increment login_count in db.users"""
        user = mongo_db.users.find_one({"email": USER_EMAIL})
        assert user is not None, "User sarah not found in db.users"
        count_before = user.get("login_count", 0)

        # Set to a known value to avoid rate limit issues
        mongo_db.users.update_one({"email": USER_EMAIL}, {"$set": {"login_count": 7}})

        res = requests.post(f"{BASE_URL}/api/auth/login", json={"email": USER_EMAIL, "password": USER_PASS})
        assert res.status_code == 200

        user_after = mongo_db.users.find_one({"email": USER_EMAIL})
        count_after = user_after.get("login_count", 0)
        assert count_after == 8, f"Expected 8, got {count_after}"
        print(f"PASS: login_count incremented {count_before} → {count_after}")

    def test_driver_login_increments_login_count(self, mongo_db):
        """Login should increment login_count in db.drivers"""
        driver = mongo_db.drivers.find_one({"email": DRIVER_EMAIL})
        assert driver is not None, "Driver james not found in db.drivers"

        mongo_db.drivers.update_one({"email": DRIVER_EMAIL}, {"$set": {"login_count": 3}})

        res = requests.post(f"{BASE_URL}/api/auth/login", json={"email": DRIVER_EMAIL, "password": DRIVER_PASS})
        assert res.status_code == 200

        driver_after = mongo_db.drivers.find_one({"email": DRIVER_EMAIL})
        count_after = driver_after.get("login_count", 0)
        assert count_after == 4, f"Expected 4, got {count_after}"
        print(f"PASS: driver login_count incremented to {count_after}")


# ── Test 2: review-prompt-check logic ────────────────────────────────────────
class TestReviewPromptCheck:

    def test_show_false_when_count_not_multiple_of_5(self, mongo_db, user_token):
        """count=4 → show:false"""
        token, user_id = user_token
        mongo_db.users.update_one({"_id": ObjectId(user_id)}, {"$set": {"login_count": 4, "has_rated_app": False}})

        res = requests.get(f"{BASE_URL}/api/review-prompt-check", headers={"Authorization": f"Bearer {token}"})
        assert res.status_code == 200
        assert res.json()["show"] == False, f"Expected show:false for count=4, got {res.json()}"
        print("PASS: show:false for count=4")

    def test_show_false_when_count_1(self, mongo_db, user_token):
        """count=1 → show:false"""
        token, user_id = user_token
        mongo_db.users.update_one({"_id": ObjectId(user_id)}, {"$set": {"login_count": 1, "has_rated_app": False}})

        res = requests.get(f"{BASE_URL}/api/review-prompt-check", headers={"Authorization": f"Bearer {token}"})
        assert res.status_code == 200
        assert res.json()["show"] == False
        print("PASS: show:false for count=1")

    def test_show_true_when_count_5(self, mongo_db, user_token):
        """count=5 → show:true"""
        token, user_id = user_token
        mongo_db.users.update_one({"_id": ObjectId(user_id)}, {"$set": {"login_count": 5, "has_rated_app": False}})

        res = requests.get(f"{BASE_URL}/api/review-prompt-check", headers={"Authorization": f"Bearer {token}"})
        assert res.status_code == 200
        assert res.json()["show"] == True, f"Expected show:true for count=5, got {res.json()}"
        print("PASS: show:true for count=5")

    def test_show_true_when_count_10(self, mongo_db, user_token):
        """count=10 → show:true"""
        token, user_id = user_token
        mongo_db.users.update_one({"_id": ObjectId(user_id)}, {"$set": {"login_count": 10, "has_rated_app": False}})

        res = requests.get(f"{BASE_URL}/api/review-prompt-check", headers={"Authorization": f"Bearer {token}"})
        assert res.status_code == 200
        assert res.json()["show"] == True, f"Expected show:true for count=10, got {res.json()}"
        print("PASS: show:true for count=10")

    def test_show_false_after_has_rated_app_true_even_count_5(self, mongo_db, user_token):
        """has_rated_app=True + count=5 → show:false (permanent suppression)"""
        token, user_id = user_token
        mongo_db.users.update_one({"_id": ObjectId(user_id)}, {"$set": {"login_count": 5, "has_rated_app": True}})

        res = requests.get(f"{BASE_URL}/api/review-prompt-check", headers={"Authorization": f"Bearer {token}"})
        assert res.status_code == 200
        assert res.json()["show"] == False, f"Expected show:false after rated, got {res.json()}"
        print("PASS: show:false after has_rated_app=True even at count=5")

    def test_show_false_for_admin(self, admin_token):
        """Admins should always get show:false"""
        res = requests.get(f"{BASE_URL}/api/review-prompt-check", headers={"Authorization": f"Bearer {admin_token}"})
        assert res.status_code == 200
        assert res.json()["show"] == False
        print("PASS: show:false for admin")

    def test_show_false_count_zero(self, mongo_db, user_token):
        """count=0 → show:false (no logins yet)"""
        token, user_id = user_token
        mongo_db.users.update_one({"_id": ObjectId(user_id)}, {"$set": {"login_count": 0, "has_rated_app": False}})

        res = requests.get(f"{BASE_URL}/api/review-prompt-check", headers={"Authorization": f"Bearer {token}"})
        assert res.status_code == 200
        assert res.json()["show"] == False
        print("PASS: show:false for count=0")


# ── Test 3: mark-app-rated ─────────────────────────────────────────────────
class TestMarkAppRated:

    def test_mark_app_rated_sets_flag(self, mongo_db, user_token):
        """POST /mark-app-rated should set has_rated_app=True"""
        token, user_id = user_token
        # Reset first
        mongo_db.users.update_one({"_id": ObjectId(user_id)}, {"$set": {"has_rated_app": False}})

        res = requests.post(f"{BASE_URL}/api/mark-app-rated", headers={"Authorization": f"Bearer {token}"})
        assert res.status_code == 200

        user = mongo_db.users.find_one({"_id": ObjectId(user_id)})
        assert user.get("has_rated_app") == True, f"Expected has_rated_app=True in DB, got {user.get('has_rated_app')}"
        print("PASS: has_rated_app=True set in DB after /mark-app-rated")

    def test_mark_app_rated_suppresses_prompt_permanently(self, mongo_db, user_token):
        """After rating, show:false even at count=15"""
        token, user_id = user_token
        mongo_db.users.update_one({"_id": ObjectId(user_id)}, {"$set": {"login_count": 15}})

        res = requests.get(f"{BASE_URL}/api/review-prompt-check", headers={"Authorization": f"Bearer {token}"})
        assert res.status_code == 200
        assert res.json()["show"] == False
        print("PASS: show:false permanently after rating even at count=15")


# ── Cleanup: Reset test data ─────────────────────────────────────────────────
@pytest.fixture(scope="module", autouse=True)
def cleanup_after_tests(mongo_db):
    yield
    # Reset to non-triggering state
    mongo_db.users.update_one(
        {"email": USER_EMAIL},
        {"$set": {"login_count": 1, "has_rated_app": False}}
    )
    mongo_db.drivers.update_one(
        {"email": DRIVER_EMAIL},
        {"$set": {"login_count": 1, "has_rated_app": False}}
    )
    print("Cleanup: Reset login_count and has_rated_app for test accounts")
