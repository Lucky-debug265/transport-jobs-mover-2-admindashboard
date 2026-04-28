"""
Backend tests for Store Review Prompt endpoints:
- GET  /api/jobs/review-pending
- POST /api/jobs/{job_id}/review-prompted
"""

import sys
from datetime import datetime, timedelta
from pathlib import Path

import requests
from pymongo import MongoClient


def _load_env_file(path: str) -> dict:
    env: dict = {}
    p = Path(path)
    if not p.exists():
        return env
    for line in p.read_text().splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        v = v.strip().strip('"').strip("'")
        env[k.strip()] = v
    return env


backend_env = _load_env_file("/app/backend/.env")
frontend_env = _load_env_file("/app/frontend/.env")

BASE_URL = (frontend_env.get("EXPO_PUBLIC_BACKEND_URL") or "").rstrip("/")
API = f"{BASE_URL}/api"
MONGO_URI = backend_env.get("MONGODB_URI", "mongodb://localhost:27017")
DB_NAME = backend_env.get("DB_NAME", "test_database")

USER_EMAIL = "sarah@test.com"
USER_PASSWORD = "Test1234!"
DRIVER_EMAIL = "james@test.com"
DRIVER_PASSWORD = "Test1234!"

print(f"BASE_URL = {BASE_URL}")
print(f"DB       = {DB_NAME}")

mc = MongoClient(MONGO_URI)
db = mc[DB_NAME]

results = []


def record(name, ok, msg=""):
    results.append((name, ok, msg))
    print(f"[{'PASS' if ok else 'FAIL'}] {name} - {msg}")


def login(email, password):
    r = requests.post(
        f"{API}/auth/login", json={"email": email, "password": password}, timeout=30
    )
    if r.status_code != 200:
        raise RuntimeError(f"Login failed for {email}: {r.status_code} {r.text}")
    data = r.json()
    return data["token"], data["user"]["id"]


def auth_headers(tok):
    return {"Authorization": f"Bearer {tok}", "Content-Type": "application/json"}


# 1. Login both roles
try:
    user_token, user_id = login(USER_EMAIL, USER_PASSWORD)
    record("Login user (sarah)", True, f"user_id={user_id}")
except Exception as e:
    record("Login user (sarah)", False, str(e))
    sys.exit(1)

try:
    driver_token, driver_id = login(DRIVER_EMAIL, DRIVER_PASSWORD)
    record("Login driver (james)", True, f"driver_id={driver_id}")
except Exception as e:
    record("Login driver (james)", False, str(e))
    sys.exit(1)


# 2. Auth required (no token)
r = requests.get(f"{API}/jobs/review-pending", timeout=30)
record(
    "GET review-pending without auth -> 401/403",
    r.status_code in (401, 403),
    f"status={r.status_code}",
)

r = requests.post(f"{API}/jobs/000000000000000000000000/review-prompted", timeout=30)
record(
    "POST review-prompted without auth -> 401/403",
    r.status_code in (401, 403),
    f"status={r.status_code}",
)


# Scenario 1: GET review-pending baseline as user
r = requests.get(f"{API}/jobs/review-pending", headers=auth_headers(user_token), timeout=30)
print(f"[INFO] Baseline GET review-pending (user): {r.status_code} {r.text[:300]}")
if r.status_code == 200:
    body = r.json()
    record(
        "Scenario 1: GET review-pending as user (baseline)",
        "job" in body,
        f"job={body.get('job')}",
    )
else:
    record(
        "Scenario 1: GET review-pending as user (baseline)",
        False,
        f"{r.status_code}: {r.text[:200]}",
    )


def find_or_make_completed_user_job(uid):
    j = db.jobs.find_one({"status": "completed", "user_id": uid})
    if j:
        return j
    j = db.jobs.find_one({"user_id": uid})
    if not j:
        return None
    db.jobs.update_one(
        {"_id": j["_id"]},
        {"$set": {"status": "completed", "completed_at": datetime.utcnow()}},
    )
    return db.jobs.find_one({"_id": j["_id"]})


user_job = find_or_make_completed_user_job(user_id)
if not user_job:
    record("Locate completed job for user", False, "no jobs in DB for sarah")
else:
    db.jobs.update_one(
        {"_id": user_job["_id"]},
        {
            "$set": {
                "status": "completed",
                "completed_at": datetime.utcnow() - timedelta(minutes=45),
            },
            "$unset": {"user_review_prompted": "", "review_prompted": ""},
        },
    )
    # Push other completed jobs for this user further back so this is the freshest
    db.jobs.update_many(
        {"user_id": user_id, "status": "completed", "_id": {"$ne": user_job["_id"]}},
        {"$set": {"completed_at": datetime.utcnow() - timedelta(days=30)}},
    )
    user_job_id = str(user_job["_id"])
    record("Locate completed job for user", True, f"job_id={user_job_id}")

    # Scenario 2
    r = requests.get(f"{API}/jobs/review-pending", headers=auth_headers(user_token), timeout=30)
    body = r.json() if r.status_code == 200 else {}
    print(f"[INFO] After seeding (user): {r.status_code} {body}")
    job_obj = (body or {}).get("job") if isinstance(body, dict) else None
    record(
        "Scenario 2: GET returns seeded user job",
        bool(r.status_code == 200 and job_obj and job_obj.get("id") == user_job_id),
        f"got={job_obj}",
    )

    # Scenario 3: POST review-prompted
    r = requests.post(
        f"{API}/jobs/{user_job_id}/review-prompted",
        headers=auth_headers(user_token),
        timeout=30,
    )
    record(
        "Scenario 3: POST review-prompted as user",
        r.status_code == 200,
        f"status={r.status_code} resp={r.text[:120]}",
    )

    refreshed = db.jobs.find_one({"_id": user_job["_id"]})
    record(
        "DB: user_review_prompted flag set",
        bool(refreshed and refreshed.get("user_review_prompted") is True),
        f"flag={refreshed.get('user_review_prompted') if refreshed else None}",
    )

    # Scenario 4: GET should not return same job
    r = requests.get(f"{API}/jobs/review-pending", headers=auth_headers(user_token), timeout=30)
    body = r.json() if r.status_code == 200 else {}
    job_obj = (body or {}).get("job") if isinstance(body, dict) else None
    record(
        "Scenario 4: GET excludes already-prompted user job",
        bool(r.status_code == 200 and (job_obj is None or job_obj.get("id") != user_job_id)),
        f"got={job_obj}",
    )


# Driver flow
def find_or_make_completed_driver_job(did):
    j = db.jobs.find_one({"status": "completed", "assigned_driver_id": did})
    if j:
        return j
    j = db.jobs.find_one({"assigned_driver_id": did})
    if not j:
        return None
    db.jobs.update_one(
        {"_id": j["_id"]},
        {"$set": {"status": "completed", "completed_at": datetime.utcnow()}},
    )
    return db.jobs.find_one({"_id": j["_id"]})


driver_job = find_or_make_completed_driver_job(driver_id)
if not driver_job:
    record("Locate completed job for driver", False, "no jobs assigned to james")
else:
    db.jobs.update_one(
        {"_id": driver_job["_id"]},
        {
            "$set": {
                "status": "completed",
                "completed_at": datetime.utcnow() - timedelta(minutes=45),
            },
            "$unset": {"driver_review_prompted": "", "review_prompted": ""},
        },
    )
    db.jobs.update_many(
        {
            "assigned_driver_id": driver_id,
            "status": "completed",
            "_id": {"$ne": driver_job["_id"]},
        },
        {"$set": {"completed_at": datetime.utcnow() - timedelta(days=30)}},
    )
    driver_job_id = str(driver_job["_id"])
    record("Locate completed job for driver", True, f"job_id={driver_job_id}")

    # 5a
    r = requests.get(f"{API}/jobs/review-pending", headers=auth_headers(driver_token), timeout=30)
    body = r.json() if r.status_code == 200 else {}
    job_obj = (body or {}).get("job") if isinstance(body, dict) else None
    record(
        "Scenario 5a: GET review-pending as driver returns seeded job",
        bool(r.status_code == 200 and job_obj and job_obj.get("id") == driver_job_id),
        f"got={job_obj}",
    )

    # 5b
    r = requests.post(
        f"{API}/jobs/{driver_job_id}/review-prompted",
        headers=auth_headers(driver_token),
        timeout=30,
    )
    record(
        "Scenario 5b: POST review-prompted as driver",
        r.status_code == 200,
        f"status={r.status_code} resp={r.text[:120]}",
    )

    refreshed = db.jobs.find_one({"_id": driver_job["_id"]})
    record(
        "DB: driver_review_prompted flag set",
        bool(refreshed and refreshed.get("driver_review_prompted") is True),
        f"flag={refreshed.get('driver_review_prompted') if refreshed else None}",
    )

    # 5c
    r = requests.get(f"{API}/jobs/review-pending", headers=auth_headers(driver_token), timeout=30)
    body = r.json() if r.status_code == 200 else {}
    job_obj = (body or {}).get("job") if isinstance(body, dict) else None
    record(
        "Scenario 5c: GET excludes already-prompted driver job",
        bool(
            r.status_code == 200 and (job_obj is None or job_obj.get("id") != driver_job_id)
        ),
        f"got={job_obj}",
    )


# Per-role independence (Scenario 7)
shared = db.jobs.find_one({"user_id": user_id, "assigned_driver_id": driver_id})
if not shared:
    j = db.jobs.find_one({"user_id": user_id})
    if j:
        db.jobs.update_one({"_id": j["_id"]}, {"$set": {"assigned_driver_id": driver_id}})
        shared = db.jobs.find_one({"_id": j["_id"]})

if not shared:
    record("Scenario 7: per-role independence", False, "no shared job available")
else:
    shared_id = str(shared["_id"])
    db.jobs.update_one(
        {"_id": shared["_id"]},
        {
            "$set": {
                "status": "completed",
                "completed_at": datetime.utcnow() - timedelta(minutes=45),
            },
            "$unset": {
                "user_review_prompted": "",
                "driver_review_prompted": "",
                "review_prompted": "",
            },
        },
    )
    db.jobs.update_many(
        {"user_id": user_id, "status": "completed", "_id": {"$ne": shared["_id"]}},
        {"$set": {"completed_at": datetime.utcnow() - timedelta(days=30)}},
    )
    db.jobs.update_many(
        {
            "assigned_driver_id": driver_id,
            "status": "completed",
            "_id": {"$ne": shared["_id"]},
        },
        {"$set": {"completed_at": datetime.utcnow() - timedelta(days=30)}},
    )

    r = requests.post(
        f"{API}/jobs/{shared_id}/review-prompted",
        headers=auth_headers(user_token),
        timeout=30,
    )
    if r.status_code != 200:
        record(
            "Scenario 7: per-role independence (user POST)",
            False,
            f"{r.status_code}: {r.text[:200]}",
        )
    else:
        r = requests.get(
            f"{API}/jobs/review-pending", headers=auth_headers(driver_token), timeout=30
        )
        body = r.json() if r.status_code == 200 else {}
        job_obj = (body or {}).get("job") if isinstance(body, dict) else None
        record(
            "Scenario 7: User-prompted does NOT block driver",
            bool(r.status_code == 200 and job_obj and job_obj.get("id") == shared_id),
            f"driver_sees={job_obj}",
        )

        refreshed = db.jobs.find_one({"_id": shared["_id"]})
        record(
            "DB: per-role flag independence",
            bool(
                refreshed
                and refreshed.get("user_review_prompted") is True
                and refreshed.get("driver_review_prompted") is not True
            ),
            (
                f"user_flag={refreshed.get('user_review_prompted') if refreshed else None} "
                f"driver_flag={refreshed.get('driver_review_prompted') if refreshed else None}"
            ),
        )


print("\n========== SUMMARY ==========")
passed = sum(1 for _, ok, _ in results if ok)
failed = sum(1 for _, ok, _ in results if not ok)
for name, ok, msg in results:
    print(f"  [{'PASS' if ok else 'FAIL'}] {name} :: {msg}")
print(f"\nTotal: {passed} passed, {failed} failed")

sys.exit(0 if failed == 0 else 1)
