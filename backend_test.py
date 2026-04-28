"""
Backend tests for In-Progress Jobs Phase 1:
- POST /api/driver/jobs/{job_id}/start  (with pickup_photos)
- POST /api/jobs/{job_id}/complete  (also flips complete_checkbox)
- GET  /api/admin/in-progress
- POST /api/admin/jobs/{job_id}/toggle-checkbox
- GET  /api/admin/audit-logs
"""

import sys
import time
from datetime import datetime, timedelta
from pathlib import Path

import requests
from bson import ObjectId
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

ADMIN_EMAIL = "moverinfo1@gmail.com"
ADMIN_PASSWORD = "QA96LYnQizfV@NY"
USER_EMAIL = "sarah@test.com"
USER_PASSWORD = "Test1234!"
DRIVER_EMAIL = "james@test.com"
DRIVER_PASSWORD = "Test1234!"

# 1x1 transparent PNG
SMALL_PHOTO = (
    "data:image/png;base64,"
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNgYAAAAAMAAWgmWQ0AAAAASUVORK5CYII="
)

PASS = "\033[92m✅"
FAIL = "\033[91m❌"
RESET = "\033[0m"

results = []


def log(name, ok, info=""):
    icon = PASS if ok else FAIL
    print(f"{icon} {name}{RESET}{(' — ' + info) if info else ''}")
    results.append((name, ok, info))


def must(cond, name, info=""):
    log(name, bool(cond), info)
    return bool(cond)


def login(email, password, admin=False):
    url = f"{API}/auth/{'admin/login' if admin else 'login'}"
    r = requests.post(url, json={"email": email, "password": password}, timeout=20)
    r.raise_for_status()
    data = r.json()
    return data["token"], data.get("admin") or data.get("user")


def authh(token):
    return {"Authorization": f"Bearer {token}"}


def main():
    print(f"\nBASE_URL: {BASE_URL}")
    print(f"DB: {MONGO_URI} / {DB_NAME}\n")

    if not BASE_URL:
        print("EXPO_PUBLIC_BACKEND_URL is empty"); sys.exit(1)

    mc = MongoClient(MONGO_URI)
    db = mc[DB_NAME]

    # ------- LOGINS (mind rate limits 5/min user, 3/min admin) -------
    try:
        admin_token, admin_obj = login(ADMIN_EMAIL, ADMIN_PASSWORD, admin=True)
        log("Admin login", True, admin_obj["email"])
    except Exception as e:
        log("Admin login", False, str(e)); return

    try:
        user_token, user_obj = login(USER_EMAIL, USER_PASSWORD)
        log("User login (sarah)", True, user_obj["email"])
    except Exception as e:
        log("User login (sarah)", False, str(e)); return

    try:
        driver_token, driver_obj = login(DRIVER_EMAIL, DRIVER_PASSWORD)
        log("Driver login (james)", True, driver_obj["email"])
    except Exception as e:
        log("Driver login (james)", False, str(e)); return

    USER_ID = user_obj["id"]
    DRIVER_ID = driver_obj["id"]

    # ------- SEED test jobs in DB -------
    now = datetime.utcnow()

    base_job = {
        "user_id": USER_ID,
        "user_name": "Sarah Test",
        "item_type": "Furniture",
        "pickup_location": "1 Main Rd, Cape Town",
        "pickup_lat": -33.92, "pickup_lng": 18.42,
        "dropoff_location": "10 Beach Rd, Cape Town",
        "dropoff_lat": -33.95, "dropoff_lng": 18.46,
        "pickup_date": (now + timedelta(days=5)).strftime("%Y-%m-%d"),
        "pickup_time": "10:00",
        "vehicle_type": "van",
        "bus_seats": None, "bakkie_size": None,
        "additional_info": "TEST", "is_fragile": False, "photos": [],
        "trip_type": None, "number_of_people": None, "trip_direction": None,
        "travel_days": None, "return_date": None, "special_requests": None,
        "country": "South Africa", "province": "Western Cape",
        "currency": "ZAR", "currency_symbol": "R",
        "payment_status": "paid", "payment_reference": "TEST_REF",
    }

    seeded_ids = []

    def make_job(label, **overrides):
        doc = dict(base_job)
        doc.update(overrides)
        doc.setdefault("created_at", now)
        doc["item_type"] = f"{doc['item_type']} ({label})"
        res = db.jobs.insert_one(doc)
        seeded_ids.append(res.inserted_id)
        return str(res.inserted_id)

    def make_quote_for(job_id, amount=1500.0, status="paid"):
        q = {
            "job_id": job_id,
            "driver_id": DRIVER_ID,
            "amount": amount,
            "currency": "ZAR",
            "currency_symbol": "R",
            "message": "test quote",
            "status": status,
            "created_at": now,
        }
        db.quotes.insert_one(q)

    # Job A: paid, assigned to james, not started — main start-flow tests
    job_a = make_job("A-start", status="paid",
                     assigned_driver_id=DRIVER_ID,
                     job_started=False)
    make_quote_for(job_a, 1500)

    # Job B: paid, assigned to james, not started — for /complete flow after start
    job_b = make_job("B-complete", status="paid",
                     assigned_driver_id=DRIVER_ID,
                     job_started=False)
    make_quote_for(job_b, 2200)

    # Job C: already completed 30min ago, started — should appear with badge=Completed
    job_c = make_job("C-recent-completed", status="completed",
                     assigned_driver_id=DRIVER_ID,
                     job_started=True,
                     started_at=now - timedelta(hours=2),
                     completed_at=now - timedelta(minutes=30),
                     pickup_checkbox=True,
                     complete_checkbox=True,
                     pickup_photos=[SMALL_PHOTO])
    make_quote_for(job_c, 800, status="completed")

    # Job D: completed 2h ago — must NOT appear
    job_d = make_job("D-old-completed", status="completed",
                     assigned_driver_id=DRIVER_ID,
                     job_started=True,
                     started_at=now - timedelta(hours=4),
                     completed_at=now - timedelta(hours=2),
                     pickup_checkbox=True,
                     complete_checkbox=True,
                     pickup_photos=[SMALL_PHOTO])
    make_quote_for(job_d, 900, status="completed")

    # Job E: paid, assigned, not started — admin toggle pickup test
    job_e = make_job("E-toggle-pickup", status="paid",
                     assigned_driver_id=DRIVER_ID,
                     job_started=False)
    make_quote_for(job_e, 700)

    # Job F: paid, assigned, not started — admin toggle complete test
    job_f = make_job("F-toggle-complete", status="paid",
                     assigned_driver_id=DRIVER_ID,
                     job_started=False)
    make_quote_for(job_f, 1100)

    # Job G: pending (no driver assigned) — to test 400 when driver not assigned
    job_g = make_job("G-pending-noassign", status="pending",
                     assigned_driver_id=None,
                     job_started=False)

    print()
    print("Seeded jobs:", {"A": job_a, "B": job_b, "C": job_c, "D": job_d, "E": job_e, "F": job_f, "G": job_g})
    print()

    # =================================================================
    # 1) POST /driver/jobs/{job_id}/start
    # =================================================================
    print("--- Driver Start Job ---")

    # 1a: missing payload (no body / empty dict) → 400
    r = requests.post(f"{API}/driver/jobs/{job_a}/start", json={}, headers=authh(driver_token), timeout=20)
    must(r.status_code == 400, "start: empty payload returns 400", f"got {r.status_code} body={r.text[:120]}")

    # 1b: empty pickup_photos → 400
    r = requests.post(f"{API}/driver/jobs/{job_a}/start", json={"pickup_photos": []}, headers=authh(driver_token), timeout=20)
    must(r.status_code == 400, "start: empty pickup_photos returns 400", f"got {r.status_code}")

    # 1c: pickup_photos length > 3 → 400
    r = requests.post(
        f"{API}/driver/jobs/{job_a}/start",
        json={"pickup_photos": [SMALL_PHOTO, SMALL_PHOTO, SMALL_PHOTO, SMALL_PHOTO]},
        headers=authh(driver_token), timeout=20,
    )
    must(r.status_code == 400, "start: 4 photos returns 400", f"got {r.status_code}")

    # 1d: non-driver (user) hits endpoint → 403
    r = requests.post(
        f"{API}/driver/jobs/{job_a}/start",
        json={"pickup_photos": [SMALL_PHOTO]},
        headers=authh(user_token), timeout=20,
    )
    must(r.status_code == 403, "start: non-driver returns 403", f"got {r.status_code}")

    # 1e: driver not assigned to a job (job_g pending, unassigned) → 403 'not assigned'
    r = requests.post(
        f"{API}/driver/jobs/{job_g}/start",
        json={"pickup_photos": [SMALL_PHOTO]},
        headers=authh(driver_token), timeout=20,
    )
    must(r.status_code in (400, 403), "start: not assigned returns 400/403", f"got {r.status_code} body={r.text[:120]}")

    # 1f: success with 1 valid photo
    r = requests.post(
        f"{API}/driver/jobs/{job_a}/start",
        json={"pickup_photos": [SMALL_PHOTO]},
        headers=authh(driver_token), timeout=20,
    )
    must(r.status_code == 200, "start: 1 photo returns 200", f"got {r.status_code} body={r.text[:120]}")

    # Verify DB state
    job_a_doc = db.jobs.find_one({"_id": ObjectId(job_a)})
    must(job_a_doc.get("job_started") is True, "start: DB job_started=true")
    must(job_a_doc.get("pickup_checkbox") is True, "start: DB pickup_checkbox=true")
    must(isinstance(job_a_doc.get("started_at"), datetime), "start: DB started_at set")
    photos = job_a_doc.get("pickup_photos") or []
    must(len(photos) == 1 and photos[0] == SMALL_PHOTO, "start: DB pickup_photos stored")

    # 1g: starting again → 400 already started
    r = requests.post(
        f"{API}/driver/jobs/{job_a}/start",
        json={"pickup_photos": [SMALL_PHOTO]},
        headers=authh(driver_token), timeout=20,
    )
    must(r.status_code == 400, "start: already started returns 400", f"got {r.status_code}")

    # =================================================================
    # 2) Start Job B with 3 photos (success), then mark complete
    # =================================================================
    print("\n--- Job Complete (sets complete_checkbox=true) ---")

    r = requests.post(
        f"{API}/driver/jobs/{job_b}/start",
        json={"pickup_photos": [SMALL_PHOTO, SMALL_PHOTO, SMALL_PHOTO]},
        headers=authh(driver_token), timeout=20,
    )
    must(r.status_code == 200, "start B: 3 photos returns 200", f"got {r.status_code}")
    job_b_doc = db.jobs.find_one({"_id": ObjectId(job_b)})
    must(len(job_b_doc.get("pickup_photos") or []) == 3, "start B: 3 photos stored")

    r = requests.post(f"{API}/jobs/{job_b}/complete", headers=authh(user_token), timeout=20)
    must(r.status_code == 200, "complete B: returns 200", f"got {r.status_code} body={r.text[:120]}")

    job_b_doc = db.jobs.find_one({"_id": ObjectId(job_b)})
    must(job_b_doc.get("status") == "completed", "complete B: status=completed")
    must(job_b_doc.get("complete_checkbox") is True, "complete B: complete_checkbox=true")
    must(isinstance(job_b_doc.get("completed_at"), datetime), "complete B: completed_at set")

    # =================================================================
    # 3) GET /admin/in-progress
    # =================================================================
    print("\n--- Admin In-Progress ---")

    # 3a: non-admin → 403
    r = requests.get(f"{API}/admin/in-progress", headers=authh(driver_token), timeout=20)
    must(r.status_code == 403, "in-progress: non-admin returns 403", f"got {r.status_code}")

    # 3b: admin success
    r = requests.get(f"{API}/admin/in-progress", headers=authh(admin_token), timeout=20)
    must(r.status_code == 200, "in-progress: admin returns 200", f"got {r.status_code}")
    items = r.json() if r.status_code == 200 else []
    must(isinstance(items, list), "in-progress: returns array")

    by_id = {it["id"]: it for it in items}

    # 3c: Job A (paid + started) appears with badge=In Progress
    a = by_id.get(job_a)
    if must(a is not None, "in-progress: Job A present"):
        must(a.get("badge") == "In Progress", "Job A: badge=In Progress", f"got {a.get('badge')}")
        must(a.get("pickup_checkbox") is True, "Job A: pickup_checkbox=true")
        must(a.get("complete_checkbox") is False, "Job A: complete_checkbox=false")
        must(a.get("status") == "paid", "Job A: status=paid", f"got {a.get('status')}")
        for f in ["id", "job_id_short", "user_name", "driver_name", "amount_paid",
                  "currency_symbol", "item_type", "started_at", "pickup_location",
                  "dropoff_location", "pickup_photos"]:
            must(f in a, f"Job A: field '{f}' present")
        must(a.get("amount_paid") == 1500, "Job A: amount_paid=1500", f"got {a.get('amount_paid')}")
        must(a.get("driver_name", "").lower().startswith("james"), "Job A: driver_name=James*", f"got {a.get('driver_name')}")
        must(len(a.get("pickup_photos") or []) >= 1, "Job A: pickup_photos in payload")

    # 3d: Job B completed (just now) appears with badge=Completed
    b = by_id.get(job_b)
    if must(b is not None, "in-progress: Job B (just completed) present"):
        must(b.get("badge") == "Completed", "Job B: badge=Completed", f"got {b.get('badge')}")
        must(b.get("complete_checkbox") is True, "Job B: complete_checkbox=true")

    # 3e: Job C (completed 30 min ago) appears with badge=Completed
    c = by_id.get(job_c)
    if must(c is not None, "in-progress: Job C (30min completed) present"):
        must(c.get("badge") == "Completed", "Job C: badge=Completed", f"got {c.get('badge')}")

    # 3f: Job D (completed 2h ago) does NOT appear
    must(job_d not in by_id, "in-progress: Job D (2h completed) NOT present")

    # =================================================================
    # 4) POST /admin/jobs/{id}/toggle-checkbox
    # =================================================================
    print("\n--- Admin Toggle Checkbox ---")

    # 4a: non-admin → 403
    r = requests.post(
        f"{API}/admin/jobs/{job_e}/toggle-checkbox",
        json={"checkbox": "pickup", "value": True},
        headers=authh(driver_token), timeout=20,
    )
    must(r.status_code == 403, "toggle: non-admin returns 403", f"got {r.status_code}")

    # 4b: invalid checkbox value → 400
    r = requests.post(
        f"{API}/admin/jobs/{job_e}/toggle-checkbox",
        json={"checkbox": "other", "value": True},
        headers=authh(admin_token), timeout=20,
    )
    must(r.status_code == 400, "toggle: invalid checkbox returns 400", f"got {r.status_code}")

    # 4c: invalid value type (string) → 400
    r = requests.post(
        f"{API}/admin/jobs/{job_e}/toggle-checkbox",
        json={"checkbox": "pickup", "value": "yes"},
        headers=authh(admin_token), timeout=20,
    )
    must(r.status_code == 400, "toggle: non-bool value returns 400", f"got {r.status_code}")

    # 4d: pickup=true on job_e (not started) → flips job_started=true, started_at set
    r = requests.post(
        f"{API}/admin/jobs/{job_e}/toggle-checkbox",
        json={"checkbox": "pickup", "value": True},
        headers=authh(admin_token), timeout=20,
    )
    must(r.status_code == 200, "toggle: pickup=true returns 200", f"got {r.status_code} body={r.text[:120]}")

    job_e_doc = db.jobs.find_one({"_id": ObjectId(job_e)})
    must(job_e_doc.get("pickup_checkbox") is True, "toggle E: pickup_checkbox=true in DB")
    must(job_e_doc.get("job_started") is True, "toggle E: side-effect job_started=true")
    must(isinstance(job_e_doc.get("started_at"), datetime), "toggle E: started_at set")

    # 4e: complete=true on job_f (paid) → flips status=completed, completed_at set
    r = requests.post(
        f"{API}/admin/jobs/{job_f}/toggle-checkbox",
        json={"checkbox": "complete", "value": True},
        headers=authh(admin_token), timeout=20,
    )
    must(r.status_code == 200, "toggle: complete=true returns 200", f"got {r.status_code}")

    job_f_doc = db.jobs.find_one({"_id": ObjectId(job_f)})
    must(job_f_doc.get("complete_checkbox") is True, "toggle F: complete_checkbox=true in DB")
    must(job_f_doc.get("status") == "completed", "toggle F: status=completed")
    must(isinstance(job_f_doc.get("completed_at"), datetime), "toggle F: completed_at set")

    # 4f: audit log entries created — verify in DB
    pickup_audit = db.audit_logs.find_one({
        "action": "toggle_checkbox",
        "entity_id": job_e,
        "details.checkbox": "pickup",
    })
    must(pickup_audit is not None, "audit_logs DB: pickup toggle entry exists")
    if pickup_audit:
        d = pickup_audit.get("details", {})
        must(d.get("from") is False and d.get("to") is True,
             "audit_logs DB: pickup details from=false to=true",
             f"got from={d.get('from')} to={d.get('to')}")

    complete_audit = db.audit_logs.find_one({
        "action": "toggle_checkbox",
        "entity_id": job_f,
        "details.checkbox": "complete",
    })
    must(complete_audit is not None, "audit_logs DB: complete toggle entry exists")

    # =================================================================
    # 5) GET /admin/audit-logs
    # =================================================================
    print("\n--- Admin Audit Logs ---")

    # 5a: non-admin → 403
    r = requests.get(f"{API}/admin/audit-logs", headers=authh(user_token), timeout=20)
    must(r.status_code == 403, "audit-logs: non-admin returns 403", f"got {r.status_code}")

    # 5b: admin returns array sorted desc
    r = requests.get(f"{API}/admin/audit-logs", headers=authh(admin_token), timeout=20)
    must(r.status_code == 200, "audit-logs: admin returns 200", f"got {r.status_code}")
    logs = r.json() if r.status_code == 200 else []
    must(isinstance(logs, list) and len(logs) >= 2, "audit-logs: array with >=2 entries", f"len={len(logs)}")

    # Confirm sorted by created_at desc
    if len(logs) >= 2:
        ts = [l.get("created_at") for l in logs[:5]]
        sorted_desc = all(ts[i] >= ts[i + 1] for i in range(len(ts) - 1))
        must(sorted_desc, "audit-logs: sorted desc by created_at", f"timestamps={ts}")

    # Verify required fields
    if logs:
        first = logs[0]
        for f in ["id", "actor_id", "actor_name", "actor_type", "action", "entity", "entity_id", "details", "created_at"]:
            must(f in first, f"audit-logs: field '{f}' present")

    # 5c: filter by entity_id=job_e returns only that job's entries
    r = requests.get(f"{API}/admin/audit-logs", params={"entity_id": job_e}, headers=authh(admin_token), timeout=20)
    must(r.status_code == 200, "audit-logs: entity filter returns 200")
    flogs = r.json() if r.status_code == 200 else []
    must(len(flogs) >= 1 and all(l.get("entity_id") == job_e for l in flogs),
         "audit-logs: entity_id filter only returns matches",
         f"len={len(flogs)}")

    # =================================================================
    # CLEANUP
    # =================================================================
    print("\n--- Cleanup ---")
    db.jobs.delete_many({"_id": {"$in": seeded_ids}})
    db.quotes.delete_many({"job_id": {"$in": [str(i) for i in seeded_ids]}})
    db.audit_logs.delete_many({"entity_id": {"$in": [str(i) for i in seeded_ids]}})
    print("Cleaned up seeded data.")

    # =================================================================
    # SUMMARY
    # =================================================================
    print("\n" + "=" * 60)
    total = len(results)
    passed = sum(1 for _, ok, _ in results if ok)
    print(f"RESULT: {passed}/{total} checks passed")
    failed = [(n, info) for n, ok, info in results if not ok]
    if failed:
        print("\nFailures:")
        for n, info in failed:
            print(f"  - {n} :: {info}")
    print("=" * 60)
    sys.exit(0 if passed == total else 1)


if __name__ == "__main__":
    main()
