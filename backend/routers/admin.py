"""Admin dashboard, revenue, in-progress jobs, audit logs.

Extracted from the server.py monolith; paths unchanged (prefix /api)."""
from routers.common import *  # noqa: F401,F403
from routers.jobs import _complete_job_internal

router = APIRouter(prefix="/api")

@router.get("/admin/dashboard")
async def admin_dashboard(current_user: dict = Depends(get_current_user)):
    if current_user["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    
    # Calculate total platform revenue
    revenue_docs = await db.platform_revenue.find().to_list(1000)
    total_revenue = sum(doc.get("commission", 0) for doc in revenue_docs)
    
    # Get fleet overview
    drivers = await db.drivers.find({"is_verified": True}).to_list(1000)
    fleet_overview = {
        "van": 0,
        "truck": 0,
        "bus": {"mini_bus": 0, "midi_bus": 0, "coach": 0, "double_decker": 0, "high_capacity": 0},
        "small_vehicle": 0,
        "bakkie": {"small_bakkie": 0, "big_bakkie": 0}
    }
    
    for driver in drivers:
        v_type = driver.get("vehicle_type")
        if v_type == "bus":
            bus_seat_type = driver.get("bus_seats", "")
            if bus_seat_type in fleet_overview["bus"]:
                fleet_overview["bus"][bus_seat_type] += 1
            else:
                # Fallback: count as mini_bus if bus_seats not recognized
                fleet_overview["bus"]["mini_bus"] += 1
        elif v_type == "bakkie":
            bakkie_size = driver.get("bakkie_size", "small_bakkie")
            if bakkie_size in fleet_overview["bakkie"]:
                fleet_overview["bakkie"][bakkie_size] += 1
            else:
                fleet_overview["bakkie"]["small_bakkie"] += 1
        elif v_type in fleet_overview:
            fleet_overview[v_type] += 1
    
    total_drivers = await db.drivers.count_documents({})
    total_users = await db.users.count_documents({})
    total_jobs = await db.jobs.count_documents({})
    pending_drivers = await db.drivers.count_documents({"verification_status": "pending"})
    
    return {
        "total_revenue": total_revenue,
        "fleet_overview": fleet_overview,
        "total_drivers": total_drivers,
        "total_users": total_users,
        "total_jobs": total_jobs,
        "pending_drivers": pending_drivers
    }

@router.get("/admin/revenue")
async def admin_revenue(current_user: dict = Depends(get_current_user)):
    """Get detailed platform revenue breakdown by country with individual transactions."""
    if current_user["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    
    revenue_docs = await db.platform_revenue.find().sort("created_at", -1).to_list(5000)
    
    # Build a map of job_id -> job for batch lookup
    job_ids = list(set(doc.get("job_id") for doc in revenue_docs if doc.get("job_id")))
    jobs_list = await db.jobs.find({"_id": {"$in": [ObjectId(jid) for jid in job_ids]}}).to_list(5000)
    jobs_map = {str(j["_id"]): j for j in jobs_list}
    
    # Also need user info for job poster names
    user_ids = list(set(j.get("user_id") for j in jobs_list if j.get("user_id")))
    users_list = await db.users.find({"_id": {"$in": [ObjectId(uid) for uid in user_ids]}}).to_list(5000)
    users_map = {str(u["_id"]): u for u in users_list}
    
    # Group by country
    country_data = {}
    transactions = []
    total_revenue = 0
    total_revenue_zar = 0.0
    
    for doc in revenue_docs:
        commission = doc.get("commission", 0)
        total_revenue += commission
        
        job = jobs_map.get(doc.get("job_id", ""), {})
        country = job.get("country", "Unknown")
        currency = job.get("currency", "USD")
        currency_symbol = job.get("currency_symbol", "$")
        
        user = users_map.get(job.get("user_id", ""), {})
        user_name = f"{user.get('full_name', '')} {user.get('surname', '')}".strip() or "Unknown"
        
        # ZAR equivalent for admin reporting (canonical billing currency).
        # Prefer the snapshot stored at payment time if available; fall back to
        # live conversion of the displayed local commission.
        paid_zar = doc.get("paid_amount_zar")
        paid_local = doc.get("paid_amount_local")
        if isinstance(paid_zar, (int, float)) and paid_zar > 0 and isinstance(paid_local, (int, float)) and paid_local > 0:
            # commission_zar scales the same way as the total payment did
            commission_zar = float(commission) * (float(paid_zar) / float(paid_local))
        else:
            commission_zar = await convert_to_zar(commission, currency)
        total_revenue_zar += commission_zar
        
        # Aggregate by country
        if country not in country_data:
            country_data[country] = {
                "country": country,
                "currency": currency,
                "currency_symbol": currency_symbol,
                "total_commission": 0,
                "total_commission_zar": 0.0,
                "transaction_count": 0,
            }
        country_data[country]["total_commission"] += commission
        country_data[country]["total_commission_zar"] += commission_zar
        country_data[country]["transaction_count"] += 1
        
        # Individual transaction
        transactions.append({
            "id": str(doc["_id"]),
            "job_id": doc.get("job_id", ""),
            "commission": commission,
            "commission_zar": commission_zar,
            "country": country,
            "currency": currency,
            "currency_symbol": currency_symbol,
            "payment_method": doc.get("payment_method", "paystack"),
            "user_name": user_name,
            "item_type": job.get("item_type", ""),
            "created_at": doc.get("created_at", datetime.utcnow()).isoformat(),
        })
    
    # Sort countries by ZAR total commission descending (consistent comparison)
    countries = sorted(country_data.values(), key=lambda c: c["total_commission_zar"], reverse=True)
    
    return {
        "total_revenue": total_revenue,
        "total_revenue_zar": total_revenue_zar,
        "countries": countries,
        "transactions": transactions,
    }


@router.get("/admin/jobs-started")
async def admin_jobs_started(current_user: dict = Depends(get_current_user)):
    """Get all active/paid jobs for tracking. Excludes completed jobs older than 1 hour."""
    if current_user["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    
    one_hour_ago = datetime.utcnow() - timedelta(hours=1)
    
    # Fetch paid jobs (active) AND recently completed jobs (within 1 hour)
    query = {
        "$or": [
            {"status": "paid"},
            {"status": "completed", "completed_at": {"$gte": one_hour_ago}},
        ]
    }
    
    jobs = await db.jobs.find(query).sort("created_at", -1).to_list(500)
    
    result = []
    for job in jobs:
        job_data = serialize_doc(job)
        
        # Get user info
        user = await db.users.find_one({"_id": ObjectId(job["user_id"])})
        user_name = f"{user.get('full_name', '')} {user.get('surname', '')}".strip() if user else "Unknown"
        
        # Get driver info
        driver_name = "Unassigned"
        if job.get("assigned_driver_id"):
            driver = await db.drivers.find_one({"_id": ObjectId(job["assigned_driver_id"])})
            if driver:
                driver_name = f"{driver.get('full_name', '')} {driver.get('surname', '')}".strip()
        
        # Get accepted/paid quote for amount
        quote = await db.quotes.find_one({"job_id": str(job["_id"]), "status": {"$in": ["accepted", "paid", "completed"]}})
        amount_paid = quote["amount"] if quote else 0
        
        result.append({
            "id": str(job["_id"]),
            "job_id_short": str(job["_id"])[:8],
            "user_name": user_name,
            "driver_name": driver_name,
            "amount_paid": amount_paid,
            "currency_symbol": job.get("currency_symbol", "$"),
            "currency": job.get("currency", "USD"),
            "item_type": job.get("item_type", ""),
            "status": job.get("status"),
            "job_started": job.get("job_started", False),
            "job_started_at": job.get("job_started_at", "").isoformat() if isinstance(job.get("job_started_at"), datetime) else job.get("job_started_at"),
            "completed": job.get("status") == "completed",
            "completed_at": job.get("completed_at", "").isoformat() if isinstance(job.get("completed_at"), datetime) else job.get("completed_at"),
            "pickup_location": job.get("pickup_location", ""),
            "dropoff_location": job.get("dropoff_location", ""),
            "pickup_date": job.get("pickup_date", ""),
        })
    
    return result



# ============== ADMIN: IN-PROGRESS JOBS (Phase 1) ==============
@router.get("/admin/in-progress")
async def admin_in_progress(current_user: dict = Depends(get_current_user)):
    """All in-progress jobs (job_started=True). Auto-removes completed jobs older than 1 hour."""
    if current_user["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")

    one_hour_ago = datetime.utcnow() - timedelta(hours=1)
    twenty_four_hours_ago = datetime.utcnow() - timedelta(hours=24)

    query = {
        "$and": [
            {
                "$or": [
                    # Currently in progress (started, not completed)
                    {"job_started": True, "status": {"$in": ["paid", "in_progress"]}},
                    # Recently completed AND no open dispute → keep visible 1h
                    {
                        "job_started": True,
                        "status": "completed",
                        "completed_at": {"$gte": one_hour_ago},
                    },
                    # Completed with open dispute → keep visible (no auto-removal)
                    {
                        "job_started": True,
                        "status": "completed",
                        "has_open_dispute": True,
                    },
                    # Cancelled mid-job within last 24h → keep visible 24h
                    {
                        "cancelled_mid_job": True,
                        "cancelled_at": {"$gte": twenty_four_hours_ago},
                    },
                ]
            }
        ]
    }

    jobs = await db.jobs.find(query).sort("started_at", -1).to_list(500)

    result = []
    for job in jobs:
        user = await db.users.find_one({"_id": ObjectId(job["user_id"])})
        user_name = f"{user.get('full_name', '')} {user.get('surname', '')}".strip() if user else "Unknown"

        driver_name = "Unassigned"
        if job.get("assigned_driver_id"):
            driver = await db.drivers.find_one({"_id": ObjectId(job["assigned_driver_id"])})
            if driver:
                driver_name = f"{driver.get('full_name', '')} {driver.get('surname', '')}".strip()

        quote = await db.quotes.find_one({"job_id": str(job["_id"]), "status": {"$in": ["accepted", "paid", "completed", "cancelled"]}})
        amount_paid = quote["amount"] if quote else 0
        # Extra people the driver committed to bring, surfaced from the
        # accepted quote so admins can see manpower at a glance on the
        # in-progress board. None when the driver skipped the field.
        labour = quote.get("labour") if quote else None

        is_completed = job.get("status") == "completed"
        is_cancelled_mid = bool(job.get("cancelled_mid_job", False))
        has_open_dispute = bool(job.get("has_open_dispute", False))
        pickup_done = bool(job.get("pickup_checkbox", job.get("job_started", False)))
        complete_done = bool(job.get("complete_checkbox", is_completed))
        # Driver drop-off is auto-set when the driver hits "I've Arrived" and
        # uploads photos. Fallback to gps_arrived_at for legacy data.
        dropoff_done = bool(job.get("driver_dropoff_checkbox", bool(job.get("gps_arrived_at"))))

        if is_cancelled_mid:
            badge = "Cancelled Mid-Job"
        elif has_open_dispute:
            badge = "Under Review"
        elif is_completed:
            badge = "Completed"
        else:
            badge = "In Progress"

        result.append({
            "id": str(job["_id"]),
            "job_id_short": str(job["_id"])[:8],
            "user_name": user_name,
            "driver_name": driver_name,
            "amount_paid": amount_paid,
            "labour": labour,
            "currency_symbol": job.get("currency_symbol", "$"),
            "currency": job.get("currency", "USD"),
            "item_type": job.get("item_type", ""),
            "status": job.get("status"),
            "pickup_checkbox": pickup_done,
            "driver_dropoff_checkbox": dropoff_done,
            "complete_checkbox": complete_done,
            "badge": badge,
            "started_at": job.get("started_at", "").isoformat() if isinstance(job.get("started_at"), datetime) else job.get("started_at"),
            "completed_at": job.get("completed_at", "").isoformat() if isinstance(job.get("completed_at"), datetime) else job.get("completed_at"),
            "pickup_location": job.get("pickup_location", ""),
            "dropoff_location": job.get("dropoff_location", ""),
            "pickup_photos": job.get("pickup_photos", []),
            "dropoff_photos": job.get("dropoff_photos", []),
            # Phase 2 GPS / scheduler flags
            "gps_mismatch_at_start": bool(job.get("gps_mismatch_at_start", False)),
            "gps_mismatch_at_arrival": bool(job.get("gps_mismatch_at_arrival", False)),
            "start_gps_distance_m": job.get("start_gps_distance_m"),
            "arrival_gps_distance_m": job.get("arrival_gps_distance_m"),
            "not_started": bool(job.get("not_started", False)),
            "auto_completed": bool(job.get("auto_completed", False)),
            "gps_arrived_at": job.get("gps_arrived_at", "").isoformat() if isinstance(job.get("gps_arrived_at"), datetime) else job.get("gps_arrived_at"),
            # Phase 3 fields
            "cancelled_mid_job": bool(job.get("cancelled_mid_job", False)),
            "cancelled_at": job.get("cancelled_at", "").isoformat() if isinstance(job.get("cancelled_at"), datetime) else job.get("cancelled_at"),
            "cancelled_by": job.get("cancelled_by"),
            "has_open_dispute": has_open_dispute,
        })

    return result


@router.post("/admin/jobs/{job_id}/toggle-checkbox")
async def admin_toggle_checkbox(
    job_id: str,
    payload: dict = Body(...),
    current_user: dict = Depends(get_current_user),
):
    """Admin override: tick/untick pickup_checkbox or complete_checkbox.
    Body: {"checkbox": "pickup" | "complete", "value": true | false}. Audit-logged."""
    if current_user["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")

    checkbox = payload.get("checkbox")
    value = payload.get("value")
    # `dropoff` checkbox added for the Driver Drop-off override (driver
    # auto-sets it when they hit "I've Arrived" with photos, admin can
    # still toggle for corrections).
    if checkbox not in ("pickup", "dropoff", "complete") or not isinstance(value, bool):
        raise HTTPException(status_code=400, detail="Invalid payload. Expected checkbox=pickup|dropoff|complete and value=bool")

    job = await db.jobs.find_one({"_id": ObjectId(job_id)})
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")

    if checkbox == "pickup":
        field = "pickup_checkbox"
    elif checkbox == "dropoff":
        field = "driver_dropoff_checkbox"
    else:
        field = "complete_checkbox"
    previous = bool(job.get(field, False))

    update_doc = {field: value}
    # For the "complete" checkbox, defer all the heavy lifting (status flip,
    # driver payout, notifications, completion emails) to the shared
    # _complete_job_internal helper so admin + user + auto paths stay in
    # sync. We still write the checkbox bool itself and the audit log here.
    trigger_complete = (
        checkbox == "complete" and value and job.get("status") != "completed"
    )
    if checkbox == "pickup" and value and not job.get("job_started"):
        update_doc["job_started"] = True
        update_doc["started_at"] = datetime.utcnow()
        update_doc["job_started_at"] = datetime.utcnow()
    if checkbox == "dropoff" and value and not job.get("gps_arrived_at"):
        update_doc["gps_arrived_at"] = datetime.utcnow()
        update_doc["driver_dropoff_at"] = datetime.utcnow()

    await db.jobs.update_one({"_id": ObjectId(job_id)}, {"$set": update_doc})

    if trigger_complete:
        # Releases driver payout, fires user+driver completion emails, writes
        # transaction + driver notification. Idempotent if already completed.
        await _complete_job_internal(job_id, source="admin")

    await db.audit_logs.insert_one({
        "actor_id": current_user["user_id"],
        "actor_type": "admin",
        "action": "toggle_checkbox",
        "entity": "job",
        "entity_id": job_id,
        "details": {"checkbox": checkbox, "from": previous, "to": value},
        "created_at": datetime.utcnow(),
    })

    return {"message": "Checkbox updated", "checkbox": checkbox, "value": value}


@router.get("/admin/audit-logs")
async def admin_get_audit_logs(
    entity_id: Optional[str] = None,
    limit: int = 100,
    current_user: dict = Depends(get_current_user),
):
    """Audit log feed (most recent first). Optional filter by entity_id (job)."""
    if current_user["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")

    query = {}
    if entity_id:
        query["entity_id"] = entity_id

    logs = await db.audit_logs.find(query).sort("created_at", -1).to_list(min(max(limit, 1), 500))
    out = []
    for log in logs:
        actor_name = "Unknown admin"
        try:
            admin = await db.admins.find_one({"_id": ObjectId(log.get("actor_id"))})
            if admin:
                actor_name = admin.get("email") or admin.get("full_name") or actor_name
        except Exception:
            pass
        out.append({
            "id": str(log["_id"]),
            "actor_id": log.get("actor_id"),
            "actor_name": actor_name,
            "actor_type": log.get("actor_type"),
            "action": log.get("action"),
            "entity": log.get("entity"),
            "entity_id": log.get("entity_id"),
            "details": log.get("details", {}),
            "created_at": log.get("created_at").isoformat() if isinstance(log.get("created_at"), datetime) else log.get("created_at"),
        })
    return out


# ============== DISPUTES (Phase 3) ==============
