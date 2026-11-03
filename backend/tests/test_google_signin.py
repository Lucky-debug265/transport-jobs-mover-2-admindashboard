"""Google sign-in (Emergent managed) tests: /auth/session, /auth/google/complete,
token_version enforcement for Google sessions, and login payload regression."""

import os
import secrets
import time
import uuid
from datetime import datetime, timedelta
from pathlib import Path

import jwt as pyjwt
import pytest
import requests
from pymongo import MongoClient

# ---- env ----
def _load_env(path):
    out = {}
    for line in Path(path).read_text().splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        out[k.strip()] = v.strip().strip('"').strip("'")
    return out

BENV = _load_env("/app/backend/.env")
FENV = _load_env("/app/frontend/.env")
BASE_URL = (os.environ.get("EXPO_BACKEND_URL") or FENV.get("EXPO_PUBLIC_BACKEND_URL")).rstrip("/")
JWT_SECRET = BENV.get("JWT_SECRET")
MONGO_URL = BENV.get("MONGO_URL") or BENV.get("MONGODB_URI")
DB_NAME = BENV.get("DB_NAME")

mongo = MongoClient(MONGO_URL)
db = mongo[DB_NAME]

CREATED_TICKETS = []
CREATED_EMAILS = []


def seed_ticket(email=None, expired=False):
    ticket = "TEST_" + secrets.token_urlsafe(24)
    email = email or f"gtest_{uuid.uuid4().hex[:10]}@example.com"
    now = datetime.utcnow()
    db.google_pending_signups.insert_one({
        "ticket": ticket,
        "email": email,
        "full_name": "Gtest",
        "surname": "User",
        "picture": None,
        "created_at": now,
        "expires_at": now - timedelta(minutes=1) if expired else now + timedelta(minutes=30),
    })
    CREATED_TICKETS.append(ticket)
    return ticket, email


def payload(ticket, user_type="user", terms=True):
    return {
        "signup_ticket": ticket,
        "user_type": user_type,
        "full_name": "TEST_Gfirst",
        "surname": "TEST_Glast",
        "physical_address": "1 Test Street",
        "country": "South Africa",
        "province": "Gauteng",
        "terms_accepted": terms,
    }


@pytest.fixture(scope="module", autouse=True)
def cleanup():
    yield
    for t in CREATED_TICKETS:
        db.google_pending_signups.delete_one({"ticket": t})
    for e in CREATED_EMAILS:
        db.users.delete_one({"email": e, "auth_provider": "google"})


def post(path, json):
    for _ in range(3):
        r = requests.post(f"{BASE_URL}/api{path}", json=json, timeout=30)
        if r.status_code != 429:
            return r
        time.sleep(20)
    return r


# ---- /auth/session ----
class TestGoogleSession:
    def test_invalid_session_id_401(self):
        r = post("/auth/session", {"session_id": "bogus_" + uuid.uuid4().hex})
        assert r.status_code == 401, r.text
        assert isinstance(r.json().get("detail"), str)

    def test_missing_body_422(self):
        r = requests.post(f"{BASE_URL}/api/auth/session", json={}, timeout=15)
        assert r.status_code == 422

    def test_empty_session_id_401(self):
        r = post("/auth/session", {"session_id": "  "})
        assert r.status_code == 401


# ---- /auth/google/complete ----
class TestGoogleComplete:
    def test_user_signup_and_ticket_reuse_and_logout_everywhere(self):
        ticket, email = seed_ticket()
        r = post("/auth/google/complete", payload(ticket, "user"))
        assert r.status_code == 200, r.text
        CREATED_EMAILS.append(email)
        data = r.json()
        assert data["user"]["email"] == email
        assert data["user"]["user_type"] == "user"
        assert data["user"]["is_verified"] is True
        assert data["user"]["verification_status"] == "approved"
        assert data["user"]["full_name"] == "TEST_Gfirst"
        claims = pyjwt.decode(data["token"], JWT_SECRET, algorithms=["HS256"])
        assert claims["tv"] == 0
        days = (claims["exp"] - time.time()) / 86400
        assert 89 <= days <= 90.1, days
        doc = db.users.find_one({"email": email})
        assert doc["email_verified"] is True
        assert doc["auth_provider"] == "google"
        assert doc["currency"] == "ZAR"
        assert db.google_pending_signups.find_one({"ticket": ticket}) is None

        # reuse ticket
        r2 = post("/auth/google/complete", payload(ticket, "user"))
        assert r2.status_code == 401

        # token works on profile
        h = {"Authorization": f"Bearer {data['token']}"}
        p = requests.get(f"{BASE_URL}/api/user/profile", headers=h, timeout=15)
        assert p.status_code == 200, p.text
        assert p.json().get("email") == email
        # logout everywhere -> old token 401
        lo = requests.post(f"{BASE_URL}/api/auth/logout-everywhere", headers=h, timeout=15)
        assert lo.status_code == 200, lo.text
        p2 = requests.get(f"{BASE_URL}/api/user/profile", headers=h, timeout=15)
        assert p2.status_code == 401
        assert db.users.find_one({"email": email})["token_version"] == 1

    def test_driver_signup_pending_verification(self):
        ticket, email = seed_ticket()
        r = post("/auth/google/complete", payload(ticket, "driver"))
        assert r.status_code == 200, r.text
        CREATED_EMAILS.append(email)
        u = r.json()["user"]
        assert u["user_type"] == "driver"
        assert u["is_verified"] is False
        assert u["verification_status"] == "pending"
        assert u["verification_docs_uploaded"] is False
        doc = db.users.find_one({"email": email})
        assert doc["email_verified"] is True

    def test_expired_ticket_401(self):
        ticket, _ = seed_ticket(expired=True)
        r = post("/auth/google/complete", payload(ticket))
        assert r.status_code == 401

    def test_terms_false_400(self):
        ticket, _ = seed_ticket()
        r = post("/auth/google/complete", payload(ticket, terms=False))
        assert r.status_code == 400
        assert db.google_pending_signups.find_one({"ticket": ticket}) is not None

    def test_admin_type_400(self):
        ticket, _ = seed_ticket()
        r = post("/auth/google/complete", payload(ticket, user_type="admin"))
        assert r.status_code == 400

    def test_unknown_ticket_401(self):
        r = post("/auth/google/complete", payload("TEST_nope_" + uuid.uuid4().hex))
        assert r.status_code == 401

    def test_email_already_registered_400(self):
        ticket, _ = seed_ticket(email="sarah@test.com")
        r = post("/auth/google/complete", payload(ticket))
        assert r.status_code == 400
        assert "already registered" in r.json()["detail"].lower()
        # sarah untouched
        assert db.users.find_one({"email": "sarah@test.com"}).get("auth_provider") != "google"

    def test_blank_fields_400(self):
        ticket, _ = seed_ticket()
        p = payload(ticket)
        p["physical_address"] = "   "
        r = post("/auth/google/complete", p)
        assert r.status_code == 400


# ---- regression: password login payload ----
class TestLoginRegression:
    def test_sarah_login_payload(self):
        r = post("/auth/login", {"email": "sarah@test.com", "password": "Test1234!"})
        assert r.status_code == 200, r.text
        data = r.json()
        expected = {"id", "email", "full_name", "surname", "user_type", "is_verified",
                    "verification_status", "verification_docs_uploaded", "decline_reason",
                    "country", "province", "currency", "currency_symbol", "profile_photo",
                    "rating", "vehicle_type", "bus_seats"}
        assert expected.issubset(set(data["user"].keys()))
        assert data["user"]["user_type"] == "user"
        claims = pyjwt.decode(data["token"], JWT_SECRET, algorithms=["HS256"])
        assert "tv" in claims
