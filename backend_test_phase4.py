"""
Phase 4 backend tests — Support Chat (one-to-one with disputes).

Endpoints under test:
- POST /api/jobs/{job_id}/disputes (UPDATED — now creates linked support_chat)
- GET /api/support/my-chats
- GET /api/admin/support/chats
- GET /api/support/chats/{chat_id}
- POST /api/support/chats/{chat_id}/messages
- POST /api/support/chats/{chat_id}/resolve
- POST /api/admin/disputes/{id}/resolve (UPDATED — cascade resolves support chat)
- GET /api/support/unread-count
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
    for attempt in range(4):
        r = requests.post(url, json={"email": email, "password": password}, timeout=20)
        if r.status_code == 429:
            print(f"  rate-limited, sleeping 20s ...")
            time.sleep(20)
            continue
        r.raise_for_status()
        data = r.json()
        return data["token"], data.get("admin") or data.get("user")
    raise RuntimeError(f"login failed for {email}")


def authh(token):
    return {"Authorization": f"Bearer {token}"}


def seed_paid_started_job(db, user_id, driver_id):
    """Create a paid + started job assigned to driver."""
    now = datetime.utcnow()
    pickup_date = (now + timedelta(days=30)).strftime("%Y-%m-%d")
    job_doc = {
        "user_id": user_id,
        "user_name": "Sarah Johnson",
        "item_type": "furniture_moving",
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
        "status": "paid",
        "country": "South Africa",
        "province": "Gauteng",
        "currency": "ZAR",
        "currency_symbol": "R",
        "created_at": now - timedelta(days=1),
        "accepted_quote_id": None,
        "assigned_driver_id": driver_id,
        "payment_status": "paid",
        "payment_reference": f"phase4-{int(time.time()*1000)}",
        "paid_at": now - timedelta(hours=2),
        "job_started": True,
        "job_started_at": now - timedelta(hours=1),
        "started_at": now - timedelta(hours=1),
        "pickup_checkbox": True,
        "pickup_photos": [SMALL_PHOTO],
    }
    res = db.jobs.insert_one(job_doc)
    job_id = str(res.inserted_id)

    quote_doc = {
        "job_id": job_id,
        "driver_id": driver_id,
        "amount": 1500.0,
        "currency": "ZAR",
        "currency_symbol": "R",
        "message": "phase4 seed",
        "status": "paid",
        "created_at": now - timedelta(days=1),
    }
    qres = db.quotes.insert_one(quote_doc)
    db.jobs.update_one({"_id": ObjectId(job_id)}, {"$set": {"accepted_quote_id": str(qres.inserted_id)}})
    return job_id, str(qres.inserted_id)


def cleanup(db, job_ids, dispute_ids, chat_ids, audit_filter_actions=None):
    for j in job_ids:
        try:
            db.jobs.delete_one({"_id": ObjectId(j)})
            db.quotes.delete_many({"job_id": j})
        except Exception:
            pass
    for d in dispute_ids:
        try:
            db.disputes.delete_one({"_id": ObjectId(d)})
        except Exception:
            pass
    for c in chat_ids:
        try:
            db.support_chats.delete_one({"_id": ObjectId(c)})
            db.support_messages.delete_many({"chat_id": c})
        except Exception:
            pass
    if audit_filter_actions:
        try:
            db.audit_logs.delete_many({"action": {"$in": audit_filter_actions}, "entity_id": {"$in": chat_ids + dispute_ids}})
        except Exception:
            pass


def count_user_notifications(db, user_id, ntype, since_iso):
    """Count notifications of given type for a user since a given created_at iso."""
    u = db.users.find_one({"_id": ObjectId(user_id)})
    if not u:
        return 0
    notifs = u.get("notifications", []) or []
    return sum(1 for n in notifs if n.get("type") == ntype and (n.get("created_at") or "") >= since_iso)


def main():
    print(f"\nBASE_URL: {BASE_URL}\nDB: {MONGO_URI} / {DB_NAME}\n")
    if not BASE_URL:
        print("EXPO_PUBLIC_BACKEND_URL is empty"); sys.exit(1)

    mc = MongoClient(MONGO_URI)
    db = mc[DB_NAME]

    # ---------- LOGINS ----------
    print("== LOGINS ==")
    admin_token, admin = login(ADMIN_EMAIL, ADMIN_PASSWORD, admin=True)
    time.sleep(13)
    user_token, user = login(USER_EMAIL, USER_PASSWORD)
    time.sleep(13)
    driver_token, driver = login(DRIVER_EMAIL, DRIVER_PASSWORD)
    USER_ID = user["id"]
    DRIVER_ID = driver["id"]
    ADMIN_ID = admin["id"]

    must(USER_ID and DRIVER_ID and ADMIN_ID, "Logins succeeded (admin/user/driver)")

    seeded_jobs, seeded_disputes, seeded_chats = [], [], []

    # ====================================================================
    # A) POST /api/jobs/{job_id}/disputes (UPDATED)
    # ====================================================================
    print("\n== A) Open dispute → creates linked support_chat ==")
    job_id, _ = seed_paid_started_job(db, USER_ID, DRIVER_ID)
    seeded_jobs.append(job_id)

    desc1 = "Driver was late by 2 hours and damaged a sofa during loading."
    r = requests.post(
        f"{API}/jobs/{job_id}/disputes",
        json={"description": desc1, "photos": [SMALL_PHOTO]},
        headers=authh(user_token),
        timeout=20,
    )
    must(r.status_code == 200, "POST /jobs/{id}/disputes as user → 200", f"got {r.status_code}: {r.text[:200]}")
    data = r.json()
    dispute_id = data.get("id")
    chat_id = data.get("chat_id")
    must(bool(dispute_id) and bool(chat_id), "Response includes id + chat_id", f"{data}")
    seeded_disputes.append(dispute_id)
    seeded_chats.append(chat_id)

    # DB: dispute has chat_id and matches
    disp_doc = db.disputes.find_one({"_id": ObjectId(dispute_id)})
    must(disp_doc is not None, "Dispute doc exists in DB")
    must(disp_doc.get("chat_id") == chat_id, "Dispute.chat_id == chat_id", f"{disp_doc.get('chat_id')} vs {chat_id}")

    chat_doc = db.support_chats.find_one({"_id": ObjectId(chat_id)})
    must(chat_doc is not None, "support_chat doc exists in DB")
    must(chat_doc.get("dispute_id") == dispute_id, "chat.dispute_id == dispute_id")
    must(chat_doc.get("status") == "active", "chat.status == active")
    must(chat_doc.get("user_id") == USER_ID, "chat.user_id correct")
    must(chat_doc.get("driver_id") == DRIVER_ID, "chat.driver_id correct")

    # 2 seed messages (system + opener)
    msgs = list(db.support_messages.find({"chat_id": chat_id}).sort("created_at", 1))
    must(len(msgs) == 2, f"2 seed messages in db.support_messages (got {len(msgs)})")
    if len(msgs) >= 2:
        must(msgs[0].get("sender_type") == "system", f"1st msg sender_type=system (got {msgs[0].get('sender_type')})")
        must(msgs[1].get("sender_type") == "user" and msgs[1].get("content") == desc1,
             f"2nd msg is opener's text (sender_type={msgs[1].get('sender_type')})")

    # 2nd open attempt → 400
    r = requests.post(
        f"{API}/jobs/{job_id}/disputes",
        json={"description": "Another problem report from the same user."},
        headers=authh(user_token),
        timeout=15,
    )
    must(r.status_code == 400, "2nd open attempt on same job → 400", f"got {r.status_code}: {r.text[:200]}")

    # ====================================================================
    # B) GET /api/support/my-chats
    # ====================================================================
    print("\n== B) /api/support/my-chats ==")
    r = requests.get(f"{API}/support/my-chats", headers=authh(user_token), timeout=15)
    must(r.status_code == 200, "user GET /support/my-chats → 200", f"{r.status_code}: {r.text[:200]}")
    user_chats = r.json()
    must(any(c["id"] == chat_id for c in user_chats), "user's chats include the new chat")
    must(all(c.get("user_id") == USER_ID for c in user_chats), "all chats have user_id == self")

    r = requests.get(f"{API}/support/my-chats", headers=authh(driver_token), timeout=15)
    must(r.status_code == 200, "driver GET /support/my-chats → 200")
    driver_chats = r.json()
    must(any(c["id"] == chat_id for c in driver_chats), "driver's chats include the new chat")
    must(all(c.get("driver_id") == DRIVER_ID for c in driver_chats), "all chats have driver_id == self")

    r = requests.get(f"{API}/support/my-chats", headers=authh(admin_token), timeout=15)
    must(r.status_code == 403, "admin GET /support/my-chats → 403", f"got {r.status_code}")

    r = requests.get(f"{API}/support/my-chats?status=active", headers=authh(user_token), timeout=15)
    must(r.status_code == 200 and all(c["status"] == "active" for c in r.json()),
         "?status=active filters correctly")
    r = requests.get(f"{API}/support/my-chats?status=resolved", headers=authh(user_token), timeout=15)
    must(r.status_code == 200 and all(c["status"] == "resolved" for c in r.json()),
         "?status=resolved filters correctly")

    # ====================================================================
    # C) GET /api/admin/support/chats
    # ====================================================================
    print("\n== C) /api/admin/support/chats ==")
    r = requests.get(f"{API}/admin/support/chats", headers=authh(admin_token), timeout=15)
    must(r.status_code == 200, "admin GET /admin/support/chats → 200")
    all_chats = r.json()
    found = next((c for c in all_chats if c["id"] == chat_id), None)
    must(found is not None, "admin sees the new chat")
    must("unread_admin" in (found or {}), "each item has unread_admin counter")

    r = requests.get(f"{API}/admin/support/chats", headers=authh(user_token), timeout=15)
    must(r.status_code == 403, "non-admin GET /admin/support/chats → 403")

    r = requests.get(f"{API}/admin/support/chats?status=active", headers=authh(admin_token), timeout=15)
    must(r.status_code == 200 and all(c["status"] == "active" for c in r.json()),
         "admin ?status=active filters correctly")

    # ====================================================================
    # D) GET /api/support/chats/{chat_id} — clears caller's unread
    # ====================================================================
    print("\n== D) GET /support/chats/{chat_id} ==")
    # First, bump driver/admin counters by sending a user message
    msg1_time = datetime.utcnow().isoformat()
    r = requests.post(
        f"{API}/support/chats/{chat_id}/messages",
        json={"content": "Hello, this is sarah following up"},
        headers=authh(user_token),
        timeout=15,
    )
    must(r.status_code == 200, "user POST message (to bump counters) → 200", f"{r.status_code}: {r.text[:200]}")

    chat_doc = db.support_chats.find_one({"_id": ObjectId(chat_id)})
    pre_driver_unread = int(chat_doc.get("unread_driver", 0))
    pre_admin_unread = int(chat_doc.get("unread_admin", 0))
    pre_user_unread = int(chat_doc.get("unread_user", 0))
    must(pre_driver_unread >= 1 and pre_admin_unread >= 1, f"unread_driver/admin >=1 (d={pre_driver_unread}, a={pre_admin_unread})")

    # User GET → user counter cleared
    r = requests.get(f"{API}/support/chats/{chat_id}", headers=authh(user_token), timeout=15)
    must(r.status_code == 200, "user GET /support/chats/{id} → 200")
    body = r.json()
    must("messages" in body and isinstance(body["messages"], list), "Response has messages list")
    chat_doc = db.support_chats.find_one({"_id": ObjectId(chat_id)})
    must(int(chat_doc.get("unread_user", 0)) == 0, "user GET zeroes unread_user")
    must(int(chat_doc.get("unread_driver", 0)) == pre_driver_unread, "driver counter unchanged after user GET")
    must(int(chat_doc.get("unread_admin", 0)) == pre_admin_unread, "admin counter unchanged after user GET")

    # Driver GET → driver counter cleared
    r = requests.get(f"{API}/support/chats/{chat_id}", headers=authh(driver_token), timeout=15)
    must(r.status_code == 200, "driver GET /support/chats/{id} → 200")
    chat_doc = db.support_chats.find_one({"_id": ObjectId(chat_id)})
    must(int(chat_doc.get("unread_driver", 0)) == 0, "driver GET zeroes unread_driver")
    must(int(chat_doc.get("unread_admin", 0)) == pre_admin_unread, "admin counter still unchanged after driver GET")

    # Admin GET → admin counter cleared
    r = requests.get(f"{API}/support/chats/{chat_id}", headers=authh(admin_token), timeout=15)
    must(r.status_code == 200, "admin GET /support/chats/{id} → 200")
    chat_doc = db.support_chats.find_one({"_id": ObjectId(chat_id)})
    must(int(chat_doc.get("unread_admin", 0)) == 0, "admin GET zeroes unread_admin")

    # Non-party → 403
    # Register a new user to act as non-party (or use an existing irrelevant user).
    # Easier: use a temporary user via seeding directly in DB then logging in not possible w/o rate limits.
    # Use existing admin login alt? Admin is always allowed. Instead, use direct DB user.
    # Quick approach: create a "fake user" token via fresh registration? rate-limited.
    # Alternative: confirm via /support/chats with an Authorization bearer that has user_type=user
    # but user_id != USER_ID. We can do this by inserting another user and signing a JWT
    # with the same JWT_SECRET. Skipping JWT signing; instead create a brand new user via signup.
    # However signup also rate-limits. Try registration anyway.
    print("  - Attempting to register non-party user for 403 check...")
    np_email = f"nonparty_{int(time.time())}@test.com"
    reg_payload = {
        "email": np_email,
        "password": "Test1234!",
        "full_name": "Non",
        "surname": "Party",
        "phone": "+27123456789",
        "country": "South Africa",
        "province": "Gauteng",
        "physical_address": "Some street",
        "user_type": "user",
    }
    np_token = None
    for attempt in range(4):
        rr = requests.post(f"{API}/auth/register", json=reg_payload, timeout=20)
        if rr.status_code == 429:
            print("    rate-limited; sleeping 20s")
            time.sleep(20)
            continue
        if rr.status_code == 200:
            np_token = rr.json().get("token")
        break

    if np_token:
        r = requests.get(f"{API}/support/chats/{chat_id}", headers=authh(np_token), timeout=15)
        must(r.status_code == 403, "non-party user GET → 403", f"got {r.status_code}: {r.text[:200]}")
    else:
        print("  ⚠ Could not create non-party user (rate-limited); skipping non-party 403 GET check.")

    # ====================================================================
    # E) POST /api/support/chats/{chat_id}/messages
    # ====================================================================
    print("\n== E) POST /support/chats/{chat_id}/messages ==")

    # Empty content & empty photos → 400
    r = requests.post(
        f"{API}/support/chats/{chat_id}/messages",
        json={"content": "", "photos": []},
        headers=authh(user_token),
        timeout=15,
    )
    must(r.status_code == 400, "empty content+photos → 400", f"got {r.status_code}: {r.text[:200]}")

    # User sends → driver+admin unread +=1; last_message_*; driver notification
    chat_doc = db.support_chats.find_one({"_id": ObjectId(chat_id)})
    pre_d = int(chat_doc.get("unread_driver", 0))
    pre_a = int(chat_doc.get("unread_admin", 0))
    pre_u = int(chat_doc.get("unread_user", 0))
    pre_last = chat_doc.get("last_message_at")

    user_msg = "Following up: still no resolution from the driver."
    before = datetime.utcnow().isoformat()
    r = requests.post(
        f"{API}/support/chats/{chat_id}/messages",
        json={"content": user_msg},
        headers=authh(user_token),
        timeout=15,
    )
    must(r.status_code == 200, "user POST message → 200")

    chat_doc = db.support_chats.find_one({"_id": ObjectId(chat_id)})
    must(int(chat_doc.get("unread_driver", 0)) == pre_d + 1, f"unread_driver incremented (pre={pre_d}, post={chat_doc.get('unread_driver')})")
    must(int(chat_doc.get("unread_admin", 0)) == pre_a + 1, f"unread_admin incremented")
    must(int(chat_doc.get("unread_user", 0)) == pre_u, "unread_user unchanged for own message")
    must(chat_doc.get("last_message_preview", "").startswith(user_msg[:30]), f"last_message_preview updated ({chat_doc.get('last_message_preview')!r})")
    must(chat_doc.get("last_message_at") and chat_doc.get("last_message_at") != pre_last, "last_message_at updated")

    # driver should have a bell notification of type=support_message
    driver_notif_count = count_user_notifications(db, DRIVER_ID, "support_message", before)
    must(driver_notif_count >= 1, f"driver has new support_message notification (count={driver_notif_count})")

    # Driver sends → user+admin unread+=1, user bell notification
    chat_doc = db.support_chats.find_one({"_id": ObjectId(chat_id)})
    pre_u = int(chat_doc.get("unread_user", 0))
    pre_a = int(chat_doc.get("unread_admin", 0))
    before = datetime.utcnow().isoformat()
    driver_msg = "Apologies, on my way to confirm the damage now."
    r = requests.post(
        f"{API}/support/chats/{chat_id}/messages",
        json={"content": driver_msg},
        headers=authh(driver_token),
        timeout=15,
    )
    must(r.status_code == 200, "driver POST message → 200")
    chat_doc = db.support_chats.find_one({"_id": ObjectId(chat_id)})
    must(int(chat_doc.get("unread_user", 0)) == pre_u + 1, "unread_user incremented")
    must(int(chat_doc.get("unread_admin", 0)) == pre_a + 1, "unread_admin incremented")
    user_notif_count = count_user_notifications(db, USER_ID, "support_message", before)
    must(user_notif_count >= 1, f"user got support_message notification (count={user_notif_count})")

    # Admin sends → user+driver +=1; both notifications
    chat_doc = db.support_chats.find_one({"_id": ObjectId(chat_id)})
    pre_u = int(chat_doc.get("unread_user", 0))
    pre_d = int(chat_doc.get("unread_driver", 0))
    before = datetime.utcnow().isoformat()
    r = requests.post(
        f"{API}/support/chats/{chat_id}/messages",
        json={"content": "Thanks both — admin reviewing now.", "photos": [SMALL_PHOTO]},
        headers=authh(admin_token),
        timeout=15,
    )
    must(r.status_code == 200, "admin POST message (with photo) → 200")
    chat_doc = db.support_chats.find_one({"_id": ObjectId(chat_id)})
    must(int(chat_doc.get("unread_user", 0)) == pre_u + 1, "unread_user +=1 after admin post")
    must(int(chat_doc.get("unread_driver", 0)) == pre_d + 1, "unread_driver +=1 after admin post")
    user_n = count_user_notifications(db, USER_ID, "support_message", before)
    driver_n = count_user_notifications(db, DRIVER_ID, "support_message", before)
    must(user_n >= 1 and driver_n >= 1, f"both user+driver got bell notifications (u={user_n}, d={driver_n})")

    # Non-party post → 403
    if np_token:
        r = requests.post(
            f"{API}/support/chats/{chat_id}/messages",
            json={"content": "Should be blocked"},
            headers=authh(np_token),
            timeout=15,
        )
        must(r.status_code == 403, f"non-party POST message → 403 (got {r.status_code})")
    else:
        print("  ⚠ Skipping non-party POST 403 check (no token).")

    # ====================================================================
    # H) GET /api/support/unread-count — check before resolving
    # ====================================================================
    print("\n== H) /api/support/unread-count (pre-resolve) ==")

    chat_doc = db.support_chats.find_one({"_id": ObjectId(chat_id)})
    expected_user_unread = int(chat_doc.get("unread_user", 0))
    expected_driver_unread = int(chat_doc.get("unread_driver", 0))
    expected_admin_unread = int(chat_doc.get("unread_admin", 0))

    r = requests.get(f"{API}/support/unread-count", headers=authh(user_token), timeout=15)
    must(r.status_code == 200 and r.json().get("unread") == expected_user_unread,
         f"user unread-count == sum unread_user across active chats (api={r.json()}, expected={expected_user_unread})")

    r = requests.get(f"{API}/support/unread-count", headers=authh(driver_token), timeout=15)
    must(r.status_code == 200 and r.json().get("unread") == expected_driver_unread,
         f"driver unread-count == sum unread_driver (api={r.json()}, expected={expected_driver_unread})")

    # admin unread-count = sum unread_admin across ALL active chats
    admin_sum = 0
    for c in db.support_chats.find({"status": "active"}):
        admin_sum += int(c.get("unread_admin", 0))
    r = requests.get(f"{API}/support/unread-count", headers=authh(admin_token), timeout=15)
    must(r.status_code == 200 and r.json().get("unread") == admin_sum,
         f"admin unread-count == sum unread_admin (api={r.json()}, expected={admin_sum})")

    # ====================================================================
    # F) POST /api/support/chats/{chat_id}/resolve
    # ====================================================================
    print("\n== F) Resolve chat (cascade to dispute) ==")

    # Confirm has_open_dispute is true
    job_doc_before = db.jobs.find_one({"_id": ObjectId(job_id)})
    must(job_doc_before.get("has_open_dispute") is True, "Before resolve: job.has_open_dispute=true")

    # Non-party 403 check
    if np_token:
        r = requests.post(f"{API}/support/chats/{chat_id}/resolve", headers=authh(np_token), timeout=15)
        must(r.status_code == 403, f"non-party resolve → 403 (got {r.status_code})")

    # User resolves
    r = requests.post(f"{API}/support/chats/{chat_id}/resolve", headers=authh(user_token), timeout=15)
    must(r.status_code == 200, f"user resolves chat → 200 (got {r.status_code}: {r.text[:200]})")
    chat_doc = db.support_chats.find_one({"_id": ObjectId(chat_id)})
    must(chat_doc.get("status") == "resolved", "chat.status=resolved")
    must(chat_doc.get("resolved_at") is not None, "resolved_at set")
    must(chat_doc.get("resolved_by_type") == "user", f"resolved_by_type=user (got {chat_doc.get('resolved_by_type')})")
    must(chat_doc.get("resolved_by_id") == USER_ID, "resolved_by_id matches")

    # Cascade: dispute resolved
    disp_doc = db.disputes.find_one({"_id": ObjectId(dispute_id)})
    must(disp_doc.get("status") == "resolved", "linked dispute auto-resolved")

    # Job has_open_dispute cleared
    job_doc_after = db.jobs.find_one({"_id": ObjectId(job_id)})
    must(job_doc_after.get("has_open_dispute") is False, "job.has_open_dispute cleared")

    # Audit log entry
    audit = db.audit_logs.find_one({
        "action": "resolve_support_chat",
        "entity_id": chat_id,
        "actor_type": "user",
    })
    must(audit is not None, "audit_logs entry action=resolve_support_chat, actor_type=user")

    # 2nd resolve → 400
    r = requests.post(f"{API}/support/chats/{chat_id}/resolve", headers=authh(user_token), timeout=15)
    must(r.status_code == 400, f"2nd resolve → 400 (got {r.status_code})")

    # Subsequent POST /messages → 400
    r = requests.post(
        f"{API}/support/chats/{chat_id}/messages",
        json={"content": "post-resolve attempt"},
        headers=authh(user_token),
        timeout=15,
    )
    must(r.status_code == 400, f"POST /messages on resolved chat → 400 (got {r.status_code}: {r.text[:200]})")

    # ====================================================================
    # G) POST /api/admin/disputes/{id}/resolve cascades to chat
    # ====================================================================
    print("\n== G) Admin resolve dispute cascades to support chat ==")
    # Need a fresh job + dispute (chat active) to test admin-resolve cascade
    job_id2, _ = seed_paid_started_job(db, USER_ID, DRIVER_ID)
    seeded_jobs.append(job_id2)
    r = requests.post(
        f"{API}/jobs/{job_id2}/disputes",
        json={"description": "Driver did not show up to confirmed pickup window."},
        headers=authh(driver_token),  # driver opens
        timeout=15,
    )
    must(r.status_code == 200, "driver opens 2nd dispute → 200", f"{r.status_code}: {r.text[:200]}")
    body = r.json()
    dispute_id2 = body.get("id")
    chat_id2 = body.get("chat_id")
    seeded_disputes.append(dispute_id2)
    seeded_chats.append(chat_id2)

    # Verify chat is active
    chat_doc2 = db.support_chats.find_one({"_id": ObjectId(chat_id2)})
    must(chat_doc2.get("status") == "active", "new chat is active before admin resolve")

    r = requests.post(
        f"{API}/admin/disputes/{dispute_id2}/resolve",
        json={"resolution_notes": "Refund issued; closing."},
        headers=authh(admin_token),
        timeout=20,
    )
    must(r.status_code == 200, f"admin resolve dispute → 200 (got {r.status_code}: {r.text[:200]})")

    disp = db.disputes.find_one({"_id": ObjectId(dispute_id2)})
    must(disp.get("status") == "resolved", "dispute now resolved")

    chat_doc2 = db.support_chats.find_one({"_id": ObjectId(chat_id2)})
    must(chat_doc2.get("status") == "resolved", "linked support_chat cascade-resolved to resolved")
    must(chat_doc2.get("resolved_by_type") == "admin", f"resolved_by_type=admin (got {chat_doc2.get('resolved_by_type')})")

    # ====================================================================
    # H2) /api/support/unread-count after resolve — should be 0
    # ====================================================================
    print("\n== H2) unread-count after all chats resolved ==")
    # Both seeded chats are now resolved. Active chats unread should drop accordingly.
    # Check that the seeded chats no longer contribute (status=resolved).
    r = requests.get(f"{API}/support/unread-count", headers=authh(user_token), timeout=15)
    must(r.status_code == 200, "user unread-count after resolve → 200")
    # Compute fresh expected from DB for user
    u_sum = 0
    for c in db.support_chats.find({"user_id": USER_ID, "status": "active"}):
        u_sum += int(c.get("unread_user", 0))
    must(r.json().get("unread") == u_sum, f"user unread-count matches db sum (api={r.json()}, expected={u_sum})")

    r = requests.get(f"{API}/support/unread-count", headers=authh(driver_token), timeout=15)
    d_sum = 0
    for c in db.support_chats.find({"driver_id": DRIVER_ID, "status": "active"}):
        d_sum += int(c.get("unread_driver", 0))
    must(r.json().get("unread") == d_sum, f"driver unread-count matches db sum (api={r.json()}, expected={d_sum})")

    # ====================================================================
    # SUMMARY
    # ====================================================================
    print("\n========== SUMMARY ==========")
    passed = sum(1 for _, ok, _ in results if ok)
    failed = sum(1 for _, ok, _ in results if not ok)
    print(f"PASS: {passed}    FAIL: {failed}")
    if failed:
        print("\nFAILURES:")
        for name, ok, info in results:
            if not ok:
                print(f"  ❌ {name}  {info}")

    # ---------- CLEANUP ----------
    print("\n== CLEANUP ==")
    cleanup(db, seeded_jobs, seeded_disputes, seeded_chats,
            audit_filter_actions=["resolve_support_chat", "resolve_dispute"])
    # Remove non-party user if created
    if np_token:
        try:
            db.users.delete_one({"email": np_email})
        except Exception:
            pass

    # Wipe transient notifications we generated for sarah/james (best-effort)
    for uid in [USER_ID, DRIVER_ID]:
        try:
            db.users.update_one(
                {"_id": ObjectId(uid)},
                {"$pull": {"notifications": {"type": {"$in": ["support_message", "dispute_opened"]}}}}
            )
        except Exception:
            pass

    print("Cleanup done.\n")
    return 0 if failed == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
