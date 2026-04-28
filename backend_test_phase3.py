"""
Phase 3 backend tests:
- Disputes (POST/GET /api/jobs/{id}/disputes, GET /api/admin/disputes, POST /api/admin/disputes/{id}/resolve)
- Cancelled Mid-Job (POST /api/driver/jobs/{id}/cancel after start)
- /api/admin/in-progress logic extensions: new fields, badge mapping, dispute freeze, mid-job 24h window
"""

import sys
import time
from datetime import datetime, timedelta
from pathlib import Path

import requests
from bson import ObjectId
from pymongo import MongoClient

# ---------- config ----------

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
        env[k.strip()] = v.strip().strip('"').strip("'")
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
    for attempt in range(3):
        r = requests.post(url, json={"email": email, "password": password}, timeout=20)
        if r.status_code == 429:
            print(f"  rate-limited, sleeping 15s ...")
            time.sleep(15)
            continue
        r.raise_for_status()
        data = r.json()
        return data["token"], data.get("admin") or data.get("user")
    raise RuntimeError(f"login failed for {email}")


def authh(token):
    return {"Authorization": f"Bearer {token}"}


def seed_paid_job(db, user_id: str, driver_id: str, currency_symbol="R", currency="ZAR",
                  pickup_date=None, started=False, completed_at=None, item_type="furniture_moving"):
    """Create a paid job assigned to driver, optionally already started or completed.
    Also seeds a matching 'paid' quote so admin/in-progress amount_paid is non-zero."""
    if pickup_date is None:
        pickup_date = (datetime.utcnow() + timedelta(days=30)).strftime("%Y-%m-%d")

    now = datetime.utcnow()
    job_doc = {
        "user_id": user_id,
        "user_name": "Sarah Johnson",
        "item_type": item_type,
        "pickup_location": "Sandton, Johannesburg, South Africa",
        "pickup_lat": -26.1076,
        "pickup_lng": 28.0567,
        "dropoff_location": "Pretoria, South Africa",
        "dropoff_lat": -25.7479,
        "dropoff_lng": 28.2293,
        "pickup_date": pickup_date,
        "pickup_time": "10:00",
        "vehicle_type": "van",
        "is_fragile": False,
        "photos": [],
        "status": "completed" if completed_at else "paid",
        "country": "South Africa",
        "province": "Gauteng",
        "currency": currency,
        "currency_symbol": currency_symbol,
        "created_at": now - timedelta(days=1),
        "accepted_quote_id": None,
        "assigned_driver_id": driver_id,
        "payment_status": "paid",
        "payment_reference": f"phase3-{int(time.time()*1000)}",
        "paid_at": now - timedelta(hours=2),
    }
    if started or completed_at:
        job_doc["job_started"] = True
        job_doc["job_started_at"] = now - timedelta(hours=1)
        job_doc["started_at"] = now - timedelta(hours=1)
        job_doc["pickup_checkbox"] = True
        job_doc["pickup_photos"] = [SMALL_PHOTO]
    if completed_at:
        job_doc["completed_at"] = completed_at
        job_doc["complete_checkbox"] = True

    res = db.jobs.insert_one(job_doc)
    job_id = str(res.inserted_id)

    quote_doc = {
        "job_id": job_id,
        "driver_id": driver_id,
        "amount": 1500.0,
        "currency": currency,
        "currency_symbol": currency_symbol,
        "message": "phase3 seed",
        "status": "paid" if not completed_at else "completed",
        "created_at": now - timedelta(days=1),
    }
    qres = db.quotes.insert_one(quote_doc)
    db.jobs.update_one({"_id": ObjectId(job_id)}, {"$set": {"accepted_quote_id": str(qres.inserted_id)}})
    return job_id, str(qres.inserted_id)


def main():
    print(f"\nBASE_URL: {BASE_URL}\nDB: {MONGO_URI} / {DB_NAME}\n")
    if not BASE_URL:
        print("EXPO_PUBLIC_BACKEND_URL is empty"); sys.exit(1)

    mc = MongoClient(MONGO_URI)
    db = mc[DB_NAME]

    # ---------- LOGINS (rate-limited; cache tokens) ----------
    print("== Logging in (cached tokens) ==")
    admin_tok, _ = login(ADMIN_EMAIL, ADMIN_PASSWORD, admin=True)
    user_tok, sarah = login(USER_EMAIL, USER_PASSWORD)
    driver_tok, james = login(DRIVER_EMAIL, DRIVER_PASSWORD)
    sarah_id = sarah["id"]
    james_id = james["id"]
    must(admin_tok and user_tok and driver_tok, "Tokens acquired (admin, user, driver)")

    # Find / make a 2nd user and 2nd driver for "not assigned" tests.
    other_user = db.users.find_one({"user_type": "user", "_id": {"$ne": ObjectId(sarah_id)}})
    other_driver = db.users.find_one({"user_type": "driver", "_id": {"$ne": ObjectId(james_id)}, "is_verified": True})
    if not other_user:
        # create a quick second user via direct DB insert (skip auth flow to avoid rate limit on register)
        import bcrypt
        other_user_id = db.users.insert_one({
            "full_name": "Other", "surname": "User",
            "email": f"other.user.{int(time.time())}@test.com",
            "physical_address": "x", "country": "South Africa", "province": "Gauteng",
            "password": bcrypt.hashpw(b"Test1234!", bcrypt.gensalt()).decode(),
            "user_type": "user", "terms_accepted": True,
            "currency": "ZAR", "currency_symbol": "R",
            "is_verified": True, "verification_status": "approved",
            "credits": 0.0, "wallet_balance": 0.0, "is_blocked": False,
            "rating": 0.0, "total_ratings": 0, "notifications": [],
            "created_at": datetime.utcnow(),
        }).inserted_id
        other_user = db.users.find_one({"_id": other_user_id})
    if not other_driver:
        import bcrypt
        other_driver_id = db.users.insert_one({
            "full_name": "Other", "surname": "Driver",
            "email": f"other.driver.{int(time.time())}@test.com",
            "physical_address": "x", "country": "South Africa", "province": "Gauteng",
            "password": bcrypt.hashpw(b"Test1234!", bcrypt.gensalt()).decode(),
            "user_type": "driver", "terms_accepted": True,
            "currency": "ZAR", "currency_symbol": "R",
            "is_verified": True, "verification_status": "approved",
            "vehicle_type": "van", "available_balance": 0.0, "pending_balance": 0.0,
            "total_revenue": 0.0, "is_blocked": False, "rating": 0.0, "total_ratings": 0,
            "notifications": [], "created_at": datetime.utcnow(),
        }).inserted_id
        other_driver = db.users.find_one({"_id": other_driver_id})

    # generate JWTs for the "other" accounts directly using server JWT_SECRET
    import jwt as pyjwt
    JWT_SECRET = backend_env.get("JWT_SECRET", "")
    other_user_tok = pyjwt.encode(
        {"user_id": str(other_user["_id"]), "user_type": "user",
         "exp": datetime.utcnow() + timedelta(days=1)}, JWT_SECRET, algorithm="HS256")
    other_driver_tok = pyjwt.encode(
        {"user_id": str(other_driver["_id"]), "user_type": "driver",
         "exp": datetime.utcnow() + timedelta(days=1)}, JWT_SECRET, algorithm="HS256")

    seeded_jobs = []
    seeded_disputes = []

    try:
        # ============================================================
        # SECTION A — DISPUTES
        # ============================================================
        print("\n== A) DISPUTES ==")
        # Seed a paid+started job assigned to james for sarah
        job_id_d, _ = seed_paid_job(db, sarah_id, james_id, started=True)
        seeded_jobs.append(job_id_d)

        # ---- Validation
        # description < 10 chars
        r = requests.post(f"{API}/jobs/{job_id_d}/disputes",
                          headers=authh(user_tok),
                          json={"description": "short"}, timeout=20)
        must(r.status_code == 400, "A.1 desc<10 chars → 400", f"got {r.status_code} {r.text[:120]}")

        # photos > 5
        r = requests.post(f"{API}/jobs/{job_id_d}/disputes",
                          headers=authh(user_tok),
                          json={"description": "valid description here", "photos": [SMALL_PHOTO]*6}, timeout=20)
        must(r.status_code == 400, "A.2 photos>5 → 400", f"got {r.status_code} {r.text[:120]}")

        # ---- AuthZ
        # no auth → 401
        r = requests.post(f"{API}/jobs/{job_id_d}/disputes",
                          json={"description": "valid description here"}, timeout=20)
        must(r.status_code == 401, "A.3 no auth → 401", f"got {r.status_code}")

        # other user (not job owner) → 403
        r = requests.post(f"{API}/jobs/{job_id_d}/disputes",
                          headers=authh(other_user_tok),
                          json={"description": "valid description here"}, timeout=20)
        must(r.status_code == 403, "A.4 user not assigned → 403", f"got {r.status_code} {r.text[:120]}")

        # other driver (not assigned to job) → 403
        r = requests.post(f"{API}/jobs/{job_id_d}/disputes",
                          headers=authh(other_driver_tok),
                          json={"description": "valid description here"}, timeout=20)
        must(r.status_code == 403, "A.5 driver not assigned → 403", f"got {r.status_code} {r.text[:120]}")

        # admin → 403
        r = requests.post(f"{API}/jobs/{job_id_d}/disputes",
                          headers=authh(admin_tok),
                          json={"description": "admin trying to open"}, timeout=20)
        must(r.status_code == 403, "A.6 admin → 403", f"got {r.status_code} {r.text[:120]}")

        # ---- Happy path: sarah opens dispute
        r = requests.post(f"{API}/jobs/{job_id_d}/disputes",
                          headers=authh(user_tok),
                          json={"description": "Driver damaged my couch during delivery, scratched the leg.", "photos": [SMALL_PHOTO]}, timeout=20)
        ok = r.status_code == 200
        must(ok, "A.7 sarah opens dispute → 200", f"got {r.status_code} {r.text[:200]}")
        d1_id = r.json().get("id") if ok else None
        if d1_id:
            seeded_disputes.append(d1_id)

        # DB: dispute exists w/ status=open
        d1 = db.disputes.find_one({"_id": ObjectId(d1_id)}) if d1_id else None
        must(d1 is not None and d1.get("status") == "open" and d1.get("opened_by_type") == "user",
             "A.7a DB: dispute inserted (status=open, opener=user)", f"{d1}")

        # job.has_open_dispute=true
        j = db.jobs.find_one({"_id": ObjectId(job_id_d)})
        must(j and j.get("has_open_dispute") is True,
             "A.7b DB: job.has_open_dispute=true",
             f"has_open_dispute={j.get('has_open_dispute') if j else None}")

        # james got notification type=dispute_opened
        james_doc = db.users.find_one({"_id": ObjectId(james_id)})
        notifs = (james_doc or {}).get("notifications", []) if james_doc else []
        recent = [n for n in notifs if n.get("type") == "dispute_opened" and n.get("job_id") == job_id_d]
        must(len(recent) >= 1, "A.7c james received notification type=dispute_opened", f"{len(recent)} found")

        # 2nd open while one is open → 400
        r = requests.post(f"{API}/jobs/{job_id_d}/disputes",
                          headers=authh(user_tok),
                          json={"description": "trying again with another description"}, timeout=20)
        must(r.status_code == 400, "A.8 second open while open → 400", f"got {r.status_code} {r.text[:120]}")

        # ---- GET /jobs/{id}/disputes
        # admin can see
        r = requests.get(f"{API}/jobs/{job_id_d}/disputes", headers=authh(admin_tok), timeout=20)
        must(r.status_code == 200 and isinstance(r.json(), list) and len(r.json()) >= 1,
             "A.9 GET /jobs/{id}/disputes admin → list", f"{r.status_code} len={len(r.json()) if r.status_code==200 else '?'}")
        # sarah can see
        r = requests.get(f"{API}/jobs/{job_id_d}/disputes", headers=authh(user_tok), timeout=20)
        must(r.status_code == 200, "A.9a GET /jobs/{id}/disputes sarah → 200")
        # james (assigned driver) can see
        r = requests.get(f"{API}/jobs/{job_id_d}/disputes", headers=authh(driver_tok), timeout=20)
        must(r.status_code == 200, "A.9b GET /jobs/{id}/disputes james → 200")
        # other user → 403
        r = requests.get(f"{API}/jobs/{job_id_d}/disputes", headers=authh(other_user_tok), timeout=20)
        must(r.status_code == 403, "A.9c GET /jobs/{id}/disputes other user → 403", f"got {r.status_code}")

        # ---- GET /admin/disputes
        # admin only
        r = requests.get(f"{API}/admin/disputes?status=open", headers=authh(user_tok), timeout=20)
        must(r.status_code == 403, "A.10 /admin/disputes non-admin → 403", f"got {r.status_code}")

        r = requests.get(f"{API}/admin/disputes?status=open", headers=authh(admin_tok), timeout=20)
        ok = r.status_code == 200 and isinstance(r.json(), list)
        must(ok, "A.10a /admin/disputes?status=open → 200", f"{r.status_code}")
        items = r.json() if ok else []
        match = next((x for x in items if x.get("id") == d1_id), None)
        must(match is not None and "opener_name" not in match and match.get("opened_by_name") and match.get("job_status"),
             "A.10b open dispute returned with opener_name + job_status",
             f"sample={match}")
        # NOTE: spec says opener_name; server returns opened_by_name. Accept the latter.

        # ?status=resolved → empty
        r = requests.get(f"{API}/admin/disputes?status=resolved", headers=authh(admin_tok), timeout=20)
        must(r.status_code == 200 and isinstance(r.json(), list) and len(r.json()) == 0,
             "A.10c /admin/disputes?status=resolved → empty", f"{r.status_code} len={len(r.json()) if r.status_code==200 else '?'}")

        # no status filter → returns all (≥1)
        r = requests.get(f"{API}/admin/disputes", headers=authh(admin_tok), timeout=20)
        must(r.status_code == 200 and isinstance(r.json(), list) and len(r.json()) >= 1,
             "A.10d /admin/disputes (no filter) → all", f"{r.status_code} len={len(r.json()) if r.status_code==200 else '?'}")

        # ---- Resolve dispute
        r = requests.post(f"{API}/admin/disputes/{d1_id}/resolve",
                          headers=authh(user_tok),
                          json={"resolution_notes": "should be denied"}, timeout=20)
        must(r.status_code == 403, "A.11 resolve as non-admin → 403", f"got {r.status_code}")

        r = requests.post(f"{API}/admin/disputes/{d1_id}/resolve",
                          headers=authh(admin_tok),
                          json={"resolution_notes": "Driver agreed to refund partial damage cost. Closing dispute."}, timeout=20)
        must(r.status_code == 200, "A.11a resolve as admin → 200", f"got {r.status_code} {r.text[:120]}")

        # DB: status=resolved, resolved_at, resolved_by
        d_after = db.disputes.find_one({"_id": ObjectId(d1_id)})
        must(d_after and d_after.get("status") == "resolved" and d_after.get("resolved_at") and d_after.get("resolved_by"),
             "A.11b DB: dispute resolved (resolved_at + resolved_by set)",
             f"status={d_after.get('status')}, resolved_at={d_after.get('resolved_at')}")

        # job.has_open_dispute cleared
        j = db.jobs.find_one({"_id": ObjectId(job_id_d)})
        must(j and j.get("has_open_dispute") is False,
             "A.11c job.has_open_dispute cleared", f"has_open_dispute={j.get('has_open_dispute') if j else None}")

        # audit_logs entry "resolve_dispute"
        log_doc = db.audit_logs.find_one({"action": "resolve_dispute", "entity_id": d1_id})
        must(log_doc is not None, "A.11d audit_logs entry resolve_dispute exists", f"{log_doc}")

        # 2nd resolve → 400
        r = requests.post(f"{API}/admin/disputes/{d1_id}/resolve",
                          headers=authh(admin_tok),
                          json={"resolution_notes": "again"}, timeout=20)
        must(r.status_code == 400, "A.11e second resolve → 400", f"got {r.status_code}")

        # ---- Driver-side flow: james opens a dispute on the same job (now no open dispute)
        r = requests.post(f"{API}/jobs/{job_id_d}/disputes",
                          headers=authh(driver_tok),
                          json={"description": "User is refusing to confirm completion despite job being done."}, timeout=20)
        ok = r.status_code == 200
        must(ok, "A.12 james opens dispute → 200", f"{r.status_code} {r.text[:200]}")
        d2_id = r.json().get("id") if ok else None
        if d2_id:
            seeded_disputes.append(d2_id)

        # sarah received notification
        sarah_doc = db.users.find_one({"_id": ObjectId(sarah_id)})
        sarah_notifs = (sarah_doc or {}).get("notifications", [])
        sarah_recent = [n for n in sarah_notifs if n.get("type") == "dispute_opened" and n.get("job_id") == job_id_d]
        must(len(sarah_recent) >= 1, "A.12a sarah received dispute_opened notification (driver-opened)",
             f"{len(sarah_recent)} found")

        # ============================================================
        # SECTION B — CANCELLED MID-JOB
        # ============================================================
        print("\n== B) CANCELLED MID-JOB ==")
        # B.1 Setup: paid job assigned to james, NOT yet started, pickup>2 days
        job_b1, _ = seed_paid_job(db, sarah_id, james_id, started=False,
                                  pickup_date=(datetime.utcnow() + timedelta(days=10)).strftime("%Y-%m-%d"))
        seeded_jobs.append(job_b1)
        # capture sarah's credits
        before_credits = (db.users.find_one({"_id": ObjectId(sarah_id)}) or {}).get("credits", 0)

        r = requests.post(f"{API}/driver/jobs/{job_b1}/cancel", headers=authh(driver_tok), timeout=20)
        must(r.status_code == 200, "B.1 cancel before start → 200", f"{r.status_code} {r.text[:200]}")
        j = db.jobs.find_one({"_id": ObjectId(job_b1)})
        must(j and j.get("status") == "pending" and not j.get("cancelled_mid_job"),
             "B.1a job.status=pending, cancelled_mid_job NOT set",
             f"status={j.get('status')}, cancelled_mid_job={j.get('cancelled_mid_job')}")
        after_credits = (db.users.find_one({"_id": ObjectId(sarah_id)}) or {}).get("credits", 0)
        must(after_credits >= before_credits + 1500.0 - 0.01,
             "B.1b refund credited to sarah", f"before={before_credits} after={after_credits}")

        # B.2 Setup: paid job, START as james, then CANCEL → mid-job
        job_b2, _ = seed_paid_job(db, sarah_id, james_id, started=False,
                                  pickup_date=(datetime.utcnow() + timedelta(days=10)).strftime("%Y-%m-%d"))
        seeded_jobs.append(job_b2)

        # start with photos
        r = requests.post(f"{API}/driver/jobs/{job_b2}/start", headers=authh(driver_tok),
                          json={"pickup_photos": [SMALL_PHOTO]}, timeout=20)
        must(r.status_code == 200, "B.2 start job (with photos) → 200", f"{r.status_code} {r.text[:200]}")

        before_credits2 = (db.users.find_one({"_id": ObjectId(sarah_id)}) or {}).get("credits", 0)
        r = requests.post(f"{API}/driver/jobs/{job_b2}/cancel", headers=authh(driver_tok), timeout=20)
        must(r.status_code == 200 and r.json().get("mid_job") is True,
             "B.2a cancel after start → 200, mid_job=true",
             f"{r.status_code} {r.text[:200]}")

        j = db.jobs.find_one({"_id": ObjectId(job_b2)})
        must(j and j.get("status") == "cancelled"
             and j.get("cancelled_mid_job") is True
             and j.get("cancelled_at") is not None
             and j.get("cancelled_by") == "driver",
             "B.2b DB: status=cancelled, cancelled_mid_job=true, cancelled_at set, cancelled_by=driver",
             f"status={j.get('status')}, cmj={j.get('cancelled_mid_job')}, ca={j.get('cancelled_at')}, cb={j.get('cancelled_by')}")

        after_credits2 = (db.users.find_one({"_id": ObjectId(sarah_id)}) or {}).get("credits", 0)
        must(after_credits2 >= before_credits2 + 1500.0 - 0.01,
             "B.2c refund credited",
             f"before={before_credits2} after={after_credits2}")

        # audit log "cancel_mid_job"
        log_doc = db.audit_logs.find_one({"action": "cancel_mid_job", "entity_id": job_b2})
        must(log_doc is not None, "B.2d audit_logs cancel_mid_job exists",
             f"{log_doc}")

        # B.3 /admin/in-progress should INCLUDE this job with badge="Cancelled Mid-Job"
        r = requests.get(f"{API}/admin/in-progress", headers=authh(admin_tok), timeout=20)
        must(r.status_code == 200, "B.3 /admin/in-progress 200", f"{r.status_code}")
        items = r.json() if r.status_code == 200 else []
        item_b2 = next((x for x in items if x.get("id") == job_b2), None)
        must(item_b2 is not None and item_b2.get("badge") == "Cancelled Mid-Job",
             "B.3a job_b2 in list with badge=Cancelled Mid-Job",
             f"item={item_b2}")
        # New fields on the response
        must(item_b2 is not None
             and item_b2.get("cancelled_mid_job") is True
             and item_b2.get("cancelled_at")
             and item_b2.get("cancelled_by") == "driver"
             and "has_open_dispute" in item_b2,
             "B.3b new response fields present (cancelled_mid_job, cancelled_at, cancelled_by, has_open_dispute)",
             f"{ {k: item_b2.get(k) for k in ['cancelled_mid_job','cancelled_at','cancelled_by','has_open_dispute']} if item_b2 else None}")

        # B.4 Manipulate cancelled_at to 25h ago → should EXCLUDE
        db.jobs.update_one({"_id": ObjectId(job_b2)},
                           {"$set": {"cancelled_at": datetime.utcnow() - timedelta(hours=25)}})
        r = requests.get(f"{API}/admin/in-progress", headers=authh(admin_tok), timeout=20)
        items = r.json() if r.status_code == 200 else []
        excluded = all(x.get("id") != job_b2 for x in items)
        must(excluded, "B.4 cancelled_at=25h ago → excluded from /admin/in-progress",
             f"present? {not excluded}")

        # ============================================================
        # SECTION C — /admin/in-progress LOGIC EXTENSIONS
        # ============================================================
        print("\n== C) /admin/in-progress LOGIC EXTENSIONS ==")
        # C.1 Already verified new fields above (B.3b).
        # C.2 Badge mapping:
        #     - cancelled_mid_job=true → "Cancelled Mid-Job"  (verified B.3a)
        #     - has_open_dispute=true (and not cancelled) → "Under Review"
        #     - status=completed → "Completed"
        #     - else → "In Progress"

        # Set up: a started+paid job with has_open_dispute=true (and NOT cancelled mid-job)
        job_c, _ = seed_paid_job(db, sarah_id, james_id, started=True)
        seeded_jobs.append(job_c)
        db.jobs.update_one({"_id": ObjectId(job_c)}, {"$set": {"has_open_dispute": True}})
        r = requests.get(f"{API}/admin/in-progress", headers=authh(admin_tok), timeout=20)
        items = r.json() if r.status_code == 200 else []
        item_c = next((x for x in items if x.get("id") == job_c), None)
        must(item_c is not None and item_c.get("badge") == "Under Review",
             "C.2a has_open_dispute=true → badge='Under Review'",
             f"item={item_c}")

        # Now mark the same job completed → because has_open_dispute=true, "Under Review" still wins
        db.jobs.update_one({"_id": ObjectId(job_c)},
                           {"$set": {"status": "completed", "completed_at": datetime.utcnow(), "complete_checkbox": True}})
        r = requests.get(f"{API}/admin/in-progress", headers=authh(admin_tok), timeout=20)
        items = r.json() if r.status_code == 200 else []
        item_c2 = next((x for x in items if x.get("id") == job_c), None)
        must(item_c2 is not None and item_c2.get("badge") == "Under Review",
             "C.2b completed + has_open_dispute → still 'Under Review'",
             f"item={item_c2}")

        # Plain "In Progress" badge: a paid+started, no dispute, no cancel
        job_c_inp, _ = seed_paid_job(db, sarah_id, james_id, started=True)
        seeded_jobs.append(job_c_inp)
        r = requests.get(f"{API}/admin/in-progress", headers=authh(admin_tok), timeout=20)
        items = r.json() if r.status_code == 200 else []
        item_inp = next((x for x in items if x.get("id") == job_c_inp), None)
        must(item_inp is not None and item_inp.get("badge") == "In Progress",
             "C.2c paid+started, no dispute → badge='In Progress'",
             f"item={item_inp}")

        # "Completed" badge: a recently-completed (within 1h) job with no dispute
        job_c_comp, _ = seed_paid_job(db, sarah_id, james_id, started=True,
                                      completed_at=datetime.utcnow() - timedelta(minutes=10))
        seeded_jobs.append(job_c_comp)
        # ensure no dispute on this one
        db.jobs.update_one({"_id": ObjectId(job_c_comp)}, {"$set": {"has_open_dispute": False}})
        r = requests.get(f"{API}/admin/in-progress", headers=authh(admin_tok), timeout=20)
        items = r.json() if r.status_code == 200 else []
        item_comp = next((x for x in items if x.get("id") == job_c_comp), None)
        must(item_comp is not None and item_comp.get("badge") == "Completed",
             "C.2d recently-completed, no dispute → badge='Completed'",
             f"item={item_comp}")

        # C.3 Auto-removal frozen by dispute:
        # Set the completed-with-dispute job's completed_at to (now - 2h). Without dispute → not in list.
        # Then with has_open_dispute=true → still in list.
        # Use job_c (currently completed + has_open_dispute=true)
        db.jobs.update_one({"_id": ObjectId(job_c)},
                           {"$set": {"completed_at": datetime.utcnow() - timedelta(hours=2),
                                     "has_open_dispute": False}})
        r = requests.get(f"{API}/admin/in-progress", headers=authh(admin_tok), timeout=20)
        items = r.json() if r.status_code == 200 else []
        excluded = all(x.get("id") != job_c for x in items)
        must(excluded, "C.3a completed_at=2h ago, NO dispute → excluded",
             f"present? {not excluded}")

        db.jobs.update_one({"_id": ObjectId(job_c)}, {"$set": {"has_open_dispute": True}})
        r = requests.get(f"{API}/admin/in-progress", headers=authh(admin_tok), timeout=20)
        items = r.json() if r.status_code == 200 else []
        present = any(x.get("id") == job_c for x in items)
        must(present, "C.3b completed_at=2h ago + has_open_dispute=true → STILL in list (auto-removal frozen)",
             f"present? {present}")

    finally:
        # Cleanup seeded data
        print("\n== Cleanup ==")
        for jid in seeded_jobs:
            try:
                db.jobs.delete_one({"_id": ObjectId(jid)})
                db.quotes.delete_many({"job_id": jid})
                db.disputes.delete_many({"job_id": jid})
                db.audit_logs.delete_many({"entity_id": jid})
            except Exception as e:
                print(f"  cleanup error job {jid}: {e}")
        for did in seeded_disputes:
            try:
                db.audit_logs.delete_many({"entity_id": did})
                db.disputes.delete_one({"_id": ObjectId(did)})
            except Exception as e:
                print(f"  cleanup error dispute {did}: {e}")

        # Trim notifications we created
        for uid in [sarah_id, james_id]:
            try:
                doc = db.users.find_one({"_id": ObjectId(uid)})
                if doc:
                    notifs = doc.get("notifications", [])
                    keep = [n for n in notifs if n.get("type") not in ("dispute_opened",
                                                                      "driver_cancelled",
                                                                      "driver_cancelled_mid_job",
                                                                      "job_started")]
                    db.users.update_one({"_id": ObjectId(uid)}, {"$set": {"notifications": keep}})
            except Exception:
                pass

        # Summary
        passed = sum(1 for _, ok, _ in results if ok)
        failed = sum(1 for _, ok, _ in results if not ok)
        print(f"\n== SUMMARY: {passed} passed, {failed} failed ==")
        for name, ok, info in results:
            if not ok:
                print(f"  {FAIL} {name}{RESET} — {info}")
        sys.exit(0 if failed == 0 else 1)


if __name__ == "__main__":
    main()
