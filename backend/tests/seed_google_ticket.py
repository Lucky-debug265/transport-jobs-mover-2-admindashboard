# Helper: seed / cleanup google_pending_signups tickets for UI testing (TEST_ prefixed)
import sys, secrets, uuid
from datetime import datetime, timedelta
from pymongo import MongoClient

db = MongoClient("mongodb://localhost:27017")["test_database"]
if sys.argv[1] == "seed":
    for _ in range(int(sys.argv[2]) if len(sys.argv) > 2 else 1):
        t = "TEST_" + secrets.token_urlsafe(16)
        e = f"gtest_{uuid.uuid4().hex[:8]}@example.com"
        now = datetime.utcnow()
        db.google_pending_signups.insert_one({"ticket": t, "email": e, "full_name": "Gui", "surname": "Tester",
                                              "picture": None, "created_at": now, "expires_at": now + timedelta(minutes=30)})
        print(t, e)
elif sys.argv[1] == "show":
    for u in db.users.find({"email": {"$regex": "^gtest_"}}, {"email": 1, "user_type": 1, "verification_status": 1, "is_verified": 1, "email_verified": 1, "auth_provider": 1}):
        print(u)
elif sys.argv[1] == "cleanup":
    for u in db.users.find({"email": {"$regex": "^gtest_.*@example.com$"}, "auth_provider": "google"}):
        db.users.delete_one({"_id": u["_id"]}); print("deleted user", u["email"])
    r = db.google_pending_signups.delete_many({"ticket": {"$regex": "^TEST_"}, "email": {"$regex": "^gtest_"}})
    print("deleted tickets", r.deleted_count)
