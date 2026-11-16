"""Admin job search (by job number, customer name or driver name) and job details."""
import re

from routers.common import *  # noqa: F401,F403

router = APIRouter(prefix="/api")


def _name(doc: Optional[dict]) -> str:
    if not doc:
        return ""
    return f"{doc.get('full_name', '')} {doc.get('surname', '')}".strip()


def _person(doc: Optional[dict]) -> Optional[dict]:
    if not doc:
        return None
    return {
        "id": str(doc["_id"]),
        "full_name": _name(doc),
        "email": doc.get("email", ""),
        "phone": doc.get("phone", ""),
        "vehicle_type": doc.get("vehicle_type"),
        "rating": doc.get("rating"),
    }


async def _people_by_id(col, ids) -> dict:
    oids = [ObjectId(i) for i in {i for i in ids if i and ObjectId.is_valid(i)}]
    if not oids:
        return {}
    docs = await col.find({"_id": {"$in": oids}}, {"full_name": 1, "surname": 1, "email": 1, "phone": 1, "vehicle_type": 1, "rating": 1}).to_list(len(oids))
    return {str(d["_id"]): d for d in docs}


@router.get("/admin/jobs/search")
async def admin_job_search(q: str = Query("", max_length=100), current_user: dict = Depends(get_current_user)):
    if current_user["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    q = q.strip().lstrip("#")
    if len(q) < 2:
        return []
    rx = {"$regex": re.escape(q), "$options": "i"}
    name_q = {"$or": [{"full_name": rx}, {"surname": rx}, {"email": rx}]}
    user_ids = [str(u["_id"]) for u in await db.users.find(name_q, {"_id": 1}).limit(50).to_list(50)]
    driver_ids = [str(d["_id"]) for d in await db.drivers.find(name_q, {"_id": 1}).limit(50).to_list(50)]

    ors = [{"user_id": {"$in": user_ids}}, {"assigned_driver_id": {"$in": driver_ids}}]
    if re.fullmatch(r"[0-9a-fA-F]{2,24}", q):
        # Job number = first characters of the job id (shown as "Job #xxxxxxxx").
        ors.append({"$expr": {"$regexMatch": {"input": {"$toString": "$_id"}, "regex": f"^{q.lower()}"}}})
    jobs = await db.jobs.find({"$or": ors}).sort("created_at", -1).limit(20).to_list(20)

    users = await _people_by_id(db.users, [j.get("user_id") for j in jobs])
    drivers = await _people_by_id(db.drivers, [j.get("assigned_driver_id") for j in jobs])
    out = []
    for j in jobs:
        jid = str(j["_id"])
        out.append({
            "id": jid,
            "job_number": jid[:8],
            "item_type": j.get("item_type", ""),
            "status": j.get("status", ""),
            "customer_name": _name(users.get(j.get("user_id"))),
            "driver_name": _name(drivers.get(j.get("assigned_driver_id"))),
            "pickup_location": j.get("pickup_location", ""),
            "dropoff_location": j.get("dropoff_location", ""),
            "pickup_date": j.get("pickup_date", ""),
            "currency_symbol": j.get("currency_symbol", "R"),
            "created_at": j["created_at"].isoformat() + "Z" if isinstance(j.get("created_at"), datetime) else j.get("created_at"),
        })
    return out


@router.get("/admin/jobs/{job_id}")
async def admin_job_detail(job_id: str, current_user: dict = Depends(get_current_user)):
    if current_user["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    if not ObjectId.is_valid(job_id):
        raise HTTPException(status_code=404, detail="Job not found")
    job = await db.jobs.find_one({"_id": ObjectId(job_id)})
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    quotes = await db.quotes.find({"job_id": job_id}).sort("created_at", -1).to_list(50)
    drivers = await _people_by_id(db.drivers, [q.get("driver_id") for q in quotes] + [job.get("assigned_driver_id")])
    customer = await db.users.find_one({"_id": ObjectId(job["user_id"])}) if ObjectId.is_valid(job.get("user_id", "")) else None

    data = serialize_doc(job)
    data.pop("pickup_photos", None)
    data.pop("dropoff_photos", None)
    data["job_number"] = job_id[:8]
    data["customer"] = _person(customer)
    data["driver"] = _person(drivers.get(job.get("assigned_driver_id")))
    data["quotes"] = []
    for q in quotes:
        qd = serialize_doc(q)
        qd["driver"] = _person(drivers.get(q.get("driver_id")))
        data["quotes"].append(qd)
    return data
