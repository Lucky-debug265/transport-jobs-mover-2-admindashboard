# Helper: create/delete TEST_ jobs for driver job-details UI test. Usage: python ui_jobs_helper.py create|delete
import sys, json, os, requests
from dotenv import load_dotenv
from pymongo import MongoClient
from bson import ObjectId
load_dotenv("/app/frontend/.env"); load_dotenv("/app/backend/.env")
API = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/") + "/api"
F = "/tmp/ui_jobs.json"
if sys.argv[1] == "create":
    ut = requests.post(f"{API}/auth/login", json={"email": "sarah@test.com", "password": "Test1234!"}).json()["token"]
    dr = requests.post(f"{API}/auth/login", json={"email": "james@test.com", "password": "Test1234!"}).json()
    h = {"Authorization": f"Bearer {ut}"}
    s = requests.post(f"{API}/jobs", headers=h, json={
        "item_type": "staff_transport", "pickup_location": "TEST_ 1 Main Rd, Johannesburg",
        "pickup_locations": ["TEST_ 1 Main Rd, Johannesburg", "TEST_ 2 Oak Ave, Johannesburg", "TEST_ 3 Elm St, Johannesburg"],
        "dropoff_location": "TEST_ Office Park, Sandton", "pickup_date": "2026-12-01", "pickup_time": "08:00 AM",
        "vehicle_type": "small_vehicle", "number_of_people": "3", "payment_frequency": "weekly", "photos": [],
        "additional_info": "TEST_ui_job"}).json()
    n = requests.post(f"{API}/jobs", headers=h, json={
        "item_type": "furniture_moving", "pickup_location": "TEST_ 10 Long St, Cape Town",
        "dropoff_location": "TEST_ 20 Short St, Cape Town", "pickup_date": "2026-12-02", "pickup_time": "10:00 AM",
        "vehicle_type": "bakkie", "photos": [], "additional_info": "TEST_ui_job"}).json()
    out = {"staff": s["id"], "normal": n["id"], "driver_token": dr["token"], "driver_user": dr["user"]}
    json.dump(out, open(F, "w")); print(json.dumps({"staff": s["id"], "normal": n["id"]}))
else:
    db = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"].strip('"')]
    d = json.load(open(F))
    for jid in (d["staff"], d["normal"]):
        db.jobs.delete_one({"_id": ObjectId(jid)}); db.quotes.delete_many({"job_id": jid})
        db.users.update_many({}, {"$pull": {"notifications": {"job_id": jid}}})
        db.drivers.update_many({}, {"$pull": {"notifications": {"job_id": jid}}})
    print("deleted", d["staff"], d["normal"])
