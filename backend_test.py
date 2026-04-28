"""
Phase 2 backend tests:
- POST /api/driver/jobs/{job_id}/start  (now optionally accepts {lat, lng})
- POST /api/driver/jobs/{job_id}/arrived  (NEW)
- GET  /api/admin/in-progress  (new fields)
- Scheduler functions: server.check_not_started_jobs, server.check_auto_complete_jobs
- haversine_distance_m correctness sanity check
"""

import asyncio
import math
import sys
import time
from datetime import datetime, timedelta
from pathlib import Path

import requests
from bson import ObjectId
from pymongo import MongoClient

# ---------- helpers / config ----------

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

# 1x1 transparent PNG (valid base64) — Phase 1 photo validation passes 1-3 of these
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


# ---------- main ----------

def main():
    print(f"\nBASE_URL: {BASE_URL}")
    print(f"DB: {MONGO_URI} / {DB_NAME}\n")
    if not BASE_URL:
        print("EXPO_PUBLIC_BACKEND_URL is empty"); sys.exit(1)

    mc = MongoClient(MONGO_URI)
    db = mc[DB_NAME]

    # ---------- LOGINS (rate-limited; cache tokens) ----------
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

    # ---------- HAVERSINE sanity check ----------
    # Import server module for both haversine and scheduler tests
    sys.path.insert(0, "/app/backend")
    try:
        import server  # noqa: E402
        d_known = server.haversine_distance_m(0.0, 0.0, 0.0, 1.0)
        # 1 degree of longitude at equator ≈ 111195 m
        ok = abs(d_known - 111195) < 200
        must(ok, "haversine_distance_m((0,0)→(0,1)) ≈ 111195m", f"got {d_known:.1f}")
        d_zero = server.haversine_distance_m(10.0, 20.0, 10.0, 20.0)
        must(abs(d_zero) < 1e-6, "haversine_distance_m identical points = 0", f"got {d_zero}")
    except Exception as e:
        log("haversine import/sanity", False, str(e))
        return

    # Geocoding for known address — used to compute "close" coords for happy-path GPS test.
    # We use the same Nominatim service the server does, so cache will be coherent.
    PICKUP_ADDR = "Eiffel Tower, Paris, France"
    DROPOFF_ADDR = "Louvre Museum, Paris, France"
    pickup_coords = None
    dropoff_coords = None
    try:
        rr = requests.get(
            "https://nominatim.openstreetmap.org/search",
            params={"q": PICKUP_ADDR, "format": "json", "limit": 1},
            headers={"User-Agent": "Mover-App/1.0 (support@mover.app)"},
            timeout=15,
        )
        if rr.status_code == 200 and rr.json():
            pickup_coords = {"lat": float(rr.json()[0]["lat"]), "lng": float(rr.json()[0]["lon"])}
        time.sleep(1.1)  # respect Nominatim 1 req/s policy
        rr2 = requests.get(
            "https://nominatim.openstreetmap.org/search",
            params={"q": DROPOFF_ADDR, "format": "json", "limit": 1},
            headers={"User-Agent": "Mover-App/1.0 (support@mover.app)"},
            timeout=15,
        )
        if rr2.status_code == 200 and rr2.json():
            dropoff_coords = {"lat": float(rr2.json()[0]["lat"]), "lng": float(rr2.json()[0]["lon"])}
    except Exception as e:
        log("Pre-geocoding for happy-path", False, f"{e}")

    must(pickup_coords is not None, "Pre-geocode pickup (Eiffel Tower)", str(pickup_coords))
    must(dropoff_coords is not None, "Pre-geocode dropoff (Louvre)", str(dropoff_coords))

    # ---------- SEED test jobs in DB ----------
    now = datetime.utcnow()
    base_job = {
        "user_id": USER_ID,
        "user_name": "Sarah Test",
        "item_type": "Furniture",
        "pickup_location": PICKUP_ADDR,
        "pickup_lat": pickup_coords["lat"] if pickup_coords else 0.0,
        "pickup_lng": pickup_coords["lng"] if pickup_coords else 0.0,
        "dropoff_location": DROPOFF_ADDR,
        "dropoff_lat": dropoff_coords["lat"] if dropoff_coords else 0.0,
        "dropoff_lng": dropoff_coords["lng"] if dropoff_coords else 0.0,
        "pickup_date": (now + timedelta(days=5)).strftime("%Y-%m-%d"),
        "pickup_time": "10:00",
        "vehicle_type": "van",
        "bus_seats": None, "bakkie_size": None,
        "additional_info": "PHASE2-TEST", "is_fragile": False, "photos": [],
        "trip_type": None, "number_of_people": None, "trip_direction": None,
        "travel_days": None, "return_date": None, "special_requests": None,
        "country": "France", "province": "Île-de-France",
        "currency": "EUR", "currency_symbol": "€",
        "payment_status": "paid", "payment_reference": "P2_TEST_REF",
    }

    seeded_job_ids = []
    seeded_quote_ids = []

    def make_job(label, **overrides):
        doc = dict(base_job)
        doc.update(overrides)
        doc.setdefault("created_at", now)
        doc["item_type"] = f"{doc['item_type']} (P2-{label})"
        rid = db.jobs.insert_one(doc).inserted_id
        seeded_job_ids.append(rid)
        return str(rid)

    def make_quote(job_id, amount=1500.0, status="paid"):
        rid = db.quotes.insert_one({
            "job_id": job_id,
            "driver_id": DRIVER_ID,
            "amount": amount,
            "currency": "EUR", "currency_symbol": "€",
            "message": "phase2 test quote",
            "status": status,
            "created_at": now,
        }).inserted_id
        seeded_quote_ids.append(rid)

    # Job FAR: paid+assigned, GPS far from pickup (lat=0,lng=0)
    job_far = make_job("start-far-gps", status="paid",
                       assigned_driver_id=DRIVER_ID, job_started=False)
    make_quote(job_far, 1500)

    # Job CLOSE: paid+assigned, GPS close to pickup
    job_close = make_job("start-close-gps", status="paid",
                         assigned_driver_id=DRIVER_ID, job_started=False)
    make_quote(job_close, 1500)

    # Job NOGPS: paid+assigned, no lat/lng sent
    job_nogps = make_job("start-no-gps", status="paid",
                         assigned_driver_id=DRIVER_ID, job_started=False)
    make_quote(job_nogps, 1500)

    # Job ARR: paid+assigned, will be tested through arrived endpoint
    job_arr = make_job("arrived-flow", status="paid",
                       assigned_driver_id=DRIVER_ID, job_started=False)
    make_quote(job_arr, 1500)

    # Job ARR-FAR: for testing gps_mismatch_at_arrival
    job_arrfar = make_job("arrived-far-gps", status="paid",
                          assigned_driver_id=DRIVER_ID, job_started=False)
    make_quote(job_arrfar, 1500)

    # Job NOTSTARTED: paid+assigned, pickup_dt 1h ago, job_started=false → scheduler test
    past_dt = now - timedelta(hours=1)
    job_notstarted = make_job(
        "notstarted-scheduler",
        status="paid",
        assigned_driver_id=DRIVER_ID,
        job_started=False,
        pickup_date=past_dt.strftime("%Y-%m-%d"),
        pickup_time=past_dt.strftime("%H:%M"),
    )
    make_quote(job_notstarted, 1500)

    # Job AUTOCOMPLETE: status=paid, job_started=true, gps_arrived_at=now-4h
    AUTO_QUOTE = 2000.0
    job_auto = make_job(
        "autocomplete-scheduler",
        status="paid",
        assigned_driver_id=DRIVER_ID,
        job_started=True,
        started_at=now - timedelta(hours=5),
        gps_arrived_at=now - timedelta(hours=4),
    )
    # Quote w/ status accepted/paid, simulating already-paid via balance flow
    make_quote(job_auto, AUTO_QUOTE, status="paid")

    # Set driver's balances explicitly so we can verify movement on auto-complete.
    # Save original to restore later.
    driver_doc = db.users.find_one({"_id": ObjectId(DRIVER_ID)}) or {}
    orig_pending = float(driver_doc.get("pending_balance", 0.0))
    orig_avail = float(driver_doc.get("available_balance", 0.0))
    orig_revenue = float(driver_doc.get("total_revenue", 0.0))
    driver_amount_expected = AUTO_QUOTE * (1 - 0.08)
    db.users.update_one(
        {"_id": ObjectId(DRIVER_ID)},
        {"$set": {"pending_balance": orig_pending + driver_amount_expected}}
    )

    print("\n--- Seeded jobs:", {
        "far": job_far, "close": job_close, "nogps": job_nogps,
        "arr": job_arr, "arrfar": job_arrfar,
        "notstarted": job_notstarted, "auto": job_auto
    }, "\n")

    # =========================================================
    # 1) POST /driver/jobs/{id}/start with FAR GPS
    # =========================================================
    r = requests.post(
        f"{API}/driver/jobs/{job_far}/start",
        json={"pickup_photos": [SMALL_PHOTO], "lat": 0.0, "lng": 0.0},
        headers=authh(driver_token), timeout=30,
    )
    if must(r.status_code == 200, "[FAR] start returns 200", f"{r.status_code} {r.text[:120]}"):
        body = r.json()
        must(body.get("gps_mismatch") is True, "[FAR] response gps_mismatch=true", str(body))
        # DB checks
        d = db.jobs.find_one({"_id": ObjectId(job_far)})
        must(d.get("gps_mismatch_at_start") is True, "[FAR] DB gps_mismatch_at_start=true",
             str(d.get("gps_mismatch_at_start")))
        must(isinstance(d.get("start_gps_distance_m"), (int, float)) and d["start_gps_distance_m"] > 200,
             "[FAR] DB start_gps_distance_m set & >200m", str(d.get("start_gps_distance_m")))
        # audit log entry
        al = db.audit_logs.find_one({
            "entity_id": job_far,
            "action": "gps_mismatch_at_start",
        })
        must(bool(al), "[FAR] audit_logs entry created", "")
        if al:
            details = al.get("details", {})
            must(isinstance(details.get("driver_gps"), dict) and isinstance(details.get("pickup_gps"), dict),
                 "[FAR] audit_logs has driver_gps + pickup_gps", str(details))

    # =========================================================
    # 2) POST /driver/jobs/{id}/start with CLOSE GPS
    # =========================================================
    if pickup_coords:
        # within ~15m of pickup
        close_lat = pickup_coords["lat"] + 0.0001  # ~11 m
        close_lng = pickup_coords["lng"]
        r = requests.post(
            f"{API}/driver/jobs/{job_close}/start",
            json={"pickup_photos": [SMALL_PHOTO], "lat": close_lat, "lng": close_lng},
            headers=authh(driver_token), timeout=30,
        )
        if must(r.status_code == 200, "[CLOSE] start returns 200", f"{r.status_code} {r.text[:120]}"):
            body = r.json()
            must(body.get("gps_mismatch") is False, "[CLOSE] response gps_mismatch=false", str(body))
            d = db.jobs.find_one({"_id": ObjectId(job_close)})
            must(d.get("gps_mismatch_at_start") is False, "[CLOSE] DB gps_mismatch_at_start=false",
                 str(d.get("gps_mismatch_at_start")))
            must(isinstance(d.get("start_gps_distance_m"), (int, float)) and d["start_gps_distance_m"] < 200,
                 "[CLOSE] DB start_gps_distance_m set & <200m", str(d.get("start_gps_distance_m")))

    # =========================================================
    # 3) POST /driver/jobs/{id}/start with NO GPS
    # =========================================================
    r = requests.post(
        f"{API}/driver/jobs/{job_nogps}/start",
        json={"pickup_photos": [SMALL_PHOTO]},
        headers=authh(driver_token), timeout=30,
    )
    if must(r.status_code == 200, "[NOGPS] start returns 200", f"{r.status_code} {r.text[:120]}"):
        d = db.jobs.find_one({"_id": ObjectId(job_nogps)})
        must("gps_mismatch_at_start" not in d, "[NOGPS] DB gps_mismatch_at_start NOT set",
             f"value={d.get('gps_mismatch_at_start', '<absent>')}")
        must("start_gps_distance_m" not in d, "[NOGPS] DB start_gps_distance_m NOT set", "")
        must(d.get("job_started") is True and d.get("pickup_checkbox") is True,
             "[NOGPS] DB job_started + pickup_checkbox set", "")

    # =========================================================
    # 4) Phase 1 photo validation still holds: 0 and 4 photos rejected
    # =========================================================
    r = requests.post(
        f"{API}/driver/jobs/{job_far}/start",
        json={"pickup_photos": []},
        headers=authh(driver_token), timeout=20,
    )
    must(r.status_code == 400, "[Photos=0] returns 400", f"{r.status_code} {r.text[:120]}")
    r = requests.post(
        f"{API}/driver/jobs/{job_far}/start",
        json={"pickup_photos": [SMALL_PHOTO] * 4},
        headers=authh(driver_token), timeout=20,
    )
    must(r.status_code == 400, "[Photos=4] returns 400", f"{r.status_code} {r.text[:120]}")

    # =========================================================
    # 5) POST /driver/jobs/{id}/arrived  — auth/role/state checks
    # =========================================================
    # 5a) without auth → 401
    r = requests.post(f"{API}/driver/jobs/{job_arr}/arrived", json={}, timeout=15)
    must(r.status_code == 401, "[ARR] no-auth returns 401", f"{r.status_code} {r.text[:120]}")

    # 5b) as user → 403
    r = requests.post(f"{API}/driver/jobs/{job_arr}/arrived", json={},
                      headers=authh(user_token), timeout=15)
    must(r.status_code == 403, "[ARR] non-driver returns 403", f"{r.status_code} {r.text[:120]}")

    # 5c) before job_started → 400 (job_arr is not started yet)
    r = requests.post(f"{API}/driver/jobs/{job_arr}/arrived", json={},
                      headers=authh(driver_token), timeout=15)
    must(r.status_code == 400, "[ARR] before start returns 400", f"{r.status_code} {r.text[:120]}")

    # 5d) start it now (no GPS), then test happy path with close GPS
    rs = requests.post(
        f"{API}/driver/jobs/{job_arr}/start",
        json={"pickup_photos": [SMALL_PHOTO]},
        headers=authh(driver_token), timeout=20,
    )
    must(rs.status_code == 200, "[ARR] precondition: start job_arr", f"{rs.status_code}")

    if dropoff_coords:
        close_d_lat = dropoff_coords["lat"] + 0.0001
        close_d_lng = dropoff_coords["lng"]
        r = requests.post(
            f"{API}/driver/jobs/{job_arr}/arrived",
            json={"lat": close_d_lat, "lng": close_d_lng},
            headers=authh(driver_token), timeout=30,
        )
        if must(r.status_code == 200, "[ARR] happy-path returns 200",
                f"{r.status_code} {r.text[:120]}"):
            body = r.json()
            must("gps_arrived_at" in body, "[ARR] response carries gps_arrived_at", str(body))
            d = db.jobs.find_one({"_id": ObjectId(job_arr)})
            must(isinstance(d.get("gps_arrived_at"), datetime),
                 "[ARR] DB gps_arrived_at is datetime", str(type(d.get("gps_arrived_at"))))
            must(isinstance(d.get("arrival_gps"), dict),
                 "[ARR] DB arrival_gps stored", str(d.get("arrival_gps")))
            must(d.get("gps_mismatch_at_arrival") is False,
                 "[ARR] gps_mismatch_at_arrival=false", str(d.get("gps_mismatch_at_arrival")))
            # Customer notification
            cu = db.users.find_one({"_id": ObjectId(USER_ID)}) or {}
            notes = cu.get("notifications", []) or []
            has_arr_notif = any(n.get("type") == "driver_arrived" and n.get("job_id") == job_arr
                                for n in notes)
            must(has_arr_notif, "[ARR] customer received driver_arrived notification",
                 f"latest: {[n.get('type') for n in notes[-3:]]}")

    # 5e) twice → 400 (already marked)
    r = requests.post(
        f"{API}/driver/jobs/{job_arr}/arrived",
        json={"lat": (dropoff_coords or {"lat": 0})["lat"],
              "lng": (dropoff_coords or {"lng": 0})["lng"]},
        headers=authh(driver_token), timeout=20,
    )
    must(r.status_code == 400 and "already" in r.text.lower(),
         "[ARR] second call returns 400 'already'", f"{r.status_code} {r.text[:120]}")

    # 5f) far-from-dropoff → gps_mismatch_at_arrival=true (separate job, must be started first)
    rs = requests.post(
        f"{API}/driver/jobs/{job_arrfar}/start",
        json={"pickup_photos": [SMALL_PHOTO]},
        headers=authh(driver_token), timeout=20,
    )
    must(rs.status_code == 200, "[ARRFAR] precondition: start job_arrfar", f"{rs.status_code}")
    r = requests.post(
        f"{API}/driver/jobs/{job_arrfar}/arrived",
        json={"lat": 0.0, "lng": 0.0},
        headers=authh(driver_token), timeout=30,
    )
    if must(r.status_code == 200, "[ARRFAR] far-arrived returns 200", f"{r.status_code} {r.text[:120]}"):
        d = db.jobs.find_one({"_id": ObjectId(job_arrfar)})
        must(d.get("gps_mismatch_at_arrival") is True,
             "[ARRFAR] DB gps_mismatch_at_arrival=true",
             str(d.get("gps_mismatch_at_arrival")))
        must(isinstance(d.get("arrival_gps_distance_m"), (int, float)) and d["arrival_gps_distance_m"] > 200,
             "[ARRFAR] DB arrival_gps_distance_m set & >200m", str(d.get("arrival_gps_distance_m")))

    # 5g) on a completed job → 400
    # Mark a job as completed for this check.
    completed_job = make_job("completed-no-arrived", status="completed",
                             assigned_driver_id=DRIVER_ID, job_started=True,
                             completed_at=now - timedelta(minutes=10))
    r = requests.post(f"{API}/driver/jobs/{completed_job}/arrived",
                      json={}, headers=authh(driver_token), timeout=15)
    must(r.status_code == 400, "[ARR] on completed job returns 400",
         f"{r.status_code} {r.text[:120]}")

    # =========================================================
    # 6) GET /admin/in-progress includes Phase 2 fields
    # =========================================================
    r = requests.get(f"{API}/admin/in-progress", headers=authh(admin_token), timeout=20)
    if must(r.status_code == 200, "[InProg] admin GET returns 200", f"{r.status_code}"):
        items = r.json()
        # Find job_arr (just got arrived) and job_far (started w/ mismatch)
        by_id = {it["id"]: it for it in items}
        required_keys = ["gps_mismatch_at_start", "gps_mismatch_at_arrival",
                         "start_gps_distance_m", "arrival_gps_distance_m",
                         "not_started", "auto_completed", "gps_arrived_at"]
        # any item present should have all keys
        sample_id = next((j for j in [job_arr, job_far, job_close, job_nogps, job_arrfar] if j in by_id), None)
        if must(sample_id is not None, "[InProg] response contains a seeded job", f"ids: {list(by_id)[:5]}"):
            it = by_id[sample_id]
            for k in required_keys:
                must(k in it, f"[InProg] item has '{k}'", f"got keys: {list(it.keys())}")
        if job_far in by_id:
            must(by_id[job_far].get("gps_mismatch_at_start") is True,
                 "[InProg] far-job gps_mismatch_at_start=true",
                 str(by_id[job_far].get("gps_mismatch_at_start")))
        if job_arr in by_id:
            must(by_id[job_arr].get("gps_arrived_at") is not None,
                 "[InProg] arrived-job gps_arrived_at present",
                 str(by_id[job_arr].get("gps_arrived_at")))

    # =========================================================
    # 7) SCHEDULER FUNCTIONS — call directly via server module
    # =========================================================
    # Snapshot driver notifications BEFORE running scheduler
    pre_drv = db.users.find_one({"_id": ObjectId(DRIVER_ID)}) or {}
    pre_drv_notif_ct = len(pre_drv.get("notifications") or [])
    pre_user = db.users.find_one({"_id": ObjectId(USER_ID)}) or {}
    pre_user_notif_ct = len(pre_user.get("notifications") or [])

    # Use a single, persistent asyncio loop so motor's connection pool stays alive
    # between the 1st and 2nd scheduler invocations.
    loop = asyncio.new_event_loop()
    asyncio.set_event_loop(loop)

    async def run_sched():
        await server.check_not_started_jobs()
        await server.check_auto_complete_jobs()

    try:
        loop.run_until_complete(run_sched())
        log("Scheduler 1st run", True, "")
    except Exception as e:
        log("Scheduler 1st run", False, str(e)); raise

    # ---- Verify NOT-STARTED side effects ----
    d = db.jobs.find_one({"_id": ObjectId(job_notstarted)})
    must(d.get("not_started") is True, "[Sched/NS] not_started=true", str(d.get("not_started")))
    must(isinstance(d.get("not_started_at"), datetime),
         "[Sched/NS] not_started_at set", str(type(d.get("not_started_at"))))

    drv = db.users.find_one({"_id": ObjectId(DRIVER_ID)}) or {}
    notes = drv.get("notifications", []) or []
    has_reminder = any(n.get("type") == "start_reminder" and n.get("job_id") == job_notstarted
                       for n in notes)
    must(has_reminder, "[Sched/NS] driver got start_reminder notification",
         f"types in last 5: {[n.get('type') for n in notes[-5:]]}")

    al_ns = db.audit_logs.find_one({
        "entity_id": job_notstarted, "action": "flag_not_started",
        "actor_type": "system",
    })
    must(bool(al_ns), "[Sched/NS] audit_logs flag_not_started (actor_type=system)", "")

    # ---- Verify AUTO-COMPLETE side effects ----
    d = db.jobs.find_one({"_id": ObjectId(job_auto)})
    must(d.get("status") == "completed", "[Sched/AC] status=completed",
         str(d.get("status")))
    must(d.get("complete_checkbox") is True, "[Sched/AC] complete_checkbox=true",
         str(d.get("complete_checkbox")))
    must(d.get("auto_completed") is True, "[Sched/AC] auto_completed=true",
         str(d.get("auto_completed")))
    must(isinstance(d.get("completed_at"), datetime),
         "[Sched/AC] completed_at set", str(type(d.get("completed_at"))))

    drv2 = db.users.find_one({"_id": ObjectId(DRIVER_ID)}) or {}
    new_pending = float(drv2.get("pending_balance", 0.0))
    new_avail = float(drv2.get("available_balance", 0.0))
    # Pending should have decreased by ~driver_amount_expected; available increased by same.
    moved = round(new_avail - orig_avail, 2)
    pending_drop = round((orig_pending + driver_amount_expected) - new_pending, 2)
    must(abs(moved - driver_amount_expected) < 0.01,
         "[Sched/AC] driver available_balance += quote*0.92",
         f"moved={moved}, expected≈{driver_amount_expected}")
    must(abs(pending_drop - driver_amount_expected) < 0.01,
         "[Sched/AC] driver pending_balance -= quote*0.92",
         f"drop={pending_drop}, expected≈{driver_amount_expected}")

    cu = db.users.find_one({"_id": ObjectId(USER_ID)}) or {}
    user_notes = cu.get("notifications", []) or []
    has_auto = any(n.get("type") == "auto_completed" and n.get("job_id") == job_auto
                   for n in user_notes)
    must(has_auto, "[Sched/AC] customer got auto_completed notification",
         f"types in last 5: {[n.get('type') for n in user_notes[-5:]]}")

    al_ac = db.audit_logs.find_one({
        "entity_id": job_auto, "action": "auto_complete",
        "actor_type": "system",
    })
    must(bool(al_ac), "[Sched/AC] audit_logs auto_complete (actor_type=system)", "")

    # ---- Idempotency: 2nd run is no-op ----
    pre_ns_count = db.audit_logs.count_documents({
        "entity_id": job_notstarted, "action": "flag_not_started"})
    pre_ac_count = db.audit_logs.count_documents({
        "entity_id": job_auto, "action": "auto_complete"})
    pre_drv2_avail = float((db.users.find_one({"_id": ObjectId(DRIVER_ID)}) or {})
                            .get("available_balance", 0))
    try:
        loop.run_until_complete(run_sched())
        log("Scheduler 2nd run", True, "")
    except Exception as e:
        log("Scheduler 2nd run", False, str(e))

    post_ns_count = db.audit_logs.count_documents({
        "entity_id": job_notstarted, "action": "flag_not_started"})
    post_ac_count = db.audit_logs.count_documents({
        "entity_id": job_auto, "action": "auto_complete"})
    post_drv2_avail = float((db.users.find_one({"_id": ObjectId(DRIVER_ID)}) or {})
                             .get("available_balance", 0))
    must(post_ns_count == pre_ns_count,
         "[Sched/Idempotent] not-started: no new audit log on 2nd run",
         f"{pre_ns_count} → {post_ns_count}")
    must(post_ac_count == pre_ac_count,
         "[Sched/Idempotent] auto-complete: no new audit log on 2nd run",
         f"{pre_ac_count} → {post_ac_count}")
    must(abs(post_drv2_avail - pre_drv2_avail) < 0.01,
         "[Sched/Idempotent] driver balance unchanged on 2nd run",
         f"{pre_drv2_avail} → {post_drv2_avail}")

    # =========================================================
    # CLEANUP
    # =========================================================
    try:
        # remove notifications added by this test
        db.users.update_one({"_id": ObjectId(DRIVER_ID)},
            {"$pull": {"notifications": {"job_id": {"$in":
                [str(j) for j in seeded_job_ids]}}}})
        db.users.update_one({"_id": ObjectId(USER_ID)},
            {"$pull": {"notifications": {"job_id": {"$in":
                [str(j) for j in seeded_job_ids]}}}})
        # restore driver balances
        db.users.update_one({"_id": ObjectId(DRIVER_ID)},
            {"$set": {"pending_balance": orig_pending,
                      "available_balance": orig_avail,
                      "total_revenue": orig_revenue}})
        # delete seeded data
        db.audit_logs.delete_many({"entity_id": {"$in": [str(j) for j in seeded_job_ids]}})
        db.transactions.delete_many({"job_id": {"$in": [str(j) for j in seeded_job_ids]}})
        db.quotes.delete_many({"_id": {"$in": seeded_quote_ids}})
        db.jobs.delete_many({"_id": {"$in": seeded_job_ids}})
        log("Cleanup", True, f"{len(seeded_job_ids)} jobs / {len(seeded_quote_ids)} quotes")
    except Exception as e:
        log("Cleanup", False, str(e))

    # ---------- summary ----------
    print("\n" + "=" * 78)
    total = len(results)
    passed = sum(1 for _, ok, _ in results if ok)
    failed = total - passed
    print(f"\nRESULTS: {passed}/{total} passed   ({failed} failures)")
    if failed:
        print("\nFailures:")
        for n, ok, info in results:
            if not ok:
                print(f"  - {n}  {info}")
    print()


if __name__ == "__main__":
    main()
