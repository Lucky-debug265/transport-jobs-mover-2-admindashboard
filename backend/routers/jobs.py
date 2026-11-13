"""Job CRUD, lifecycle (start/arrive/cancel/complete), late reports, ratings.

Extracted from the server.py monolith; paths unchanged (prefix /api)."""
from routers.common import *  # noqa: F401,F403

router = APIRouter(prefix="/api")

@router.post("/jobs")
async def create_job(data: JobCreate, current_user: dict = Depends(get_current_user)):
    if current_user["user_type"] != "user":
        raise HTTPException(status_code=403, detail="Only users can create jobs")
    
    user = await _user_col(current_user["user_type"]).find_one({"_id": ObjectId(current_user["user_id"])})
    
    job_doc = {
        "user_id": current_user["user_id"],
        "user_name": f"{user['full_name']} {user['surname']}",
        "item_type": data.item_type,
        "pickup_location": data.pickup_location,
        "pickup_lat": data.pickup_lat,
        "pickup_lng": data.pickup_lng,
        "dropoff_location": data.dropoff_location,
        "dropoff_lat": data.dropoff_lat,
        "dropoff_lng": data.dropoff_lng,
        "pickup_date": data.pickup_date,
        "pickup_time": data.pickup_time,
        "vehicle_type": data.vehicle_type,
        "bus_seats": data.bus_seats,
        "bakkie_size": data.bakkie_size,
        "additional_info": data.additional_info,
        "is_fragile": data.is_fragile,
        "photos": data.photos,
        # Bus / Small Vehicle fields
        "trip_type": data.trip_type,
        "number_of_people": data.number_of_people,
        "trip_direction": data.trip_direction,
        "travel_days": data.travel_days,
        "return_date": data.return_date,
        "special_requests": data.special_requests,
        # Staff Transport — per-person pickup locations
        "pickup_locations": data.pickup_locations or [],
        # Staff Transport — billing cycle
        "payment_frequency": data.payment_frequency or "",
        "status": "pending",
        "country": user["country"],
        "province": user["province"],
        "currency": user.get("currency", "USD"),
        "currency_symbol": user.get("currency_symbol", "$"),
        "created_at": datetime.utcnow(),
        "accepted_quote_id": None,
        "assigned_driver_id": None,
        "payment_status": None,
        "payment_reference": None
    }
    
    result = await db.jobs.insert_one(job_doc)
    job_id = str(result.inserted_id)
    
    # Notify nearby drivers matching the job's vehicle type
    drivers = await db.drivers.find({
        "is_verified": True,
        "country": user["country"],
        "province": user["province"],
        "vehicle_type": data.vehicle_type,
        "is_blocked": False
    }).to_list(100)
    
    for driver in drivers:
        notification = {
            "id": str(uuid.uuid4()),
            "type": "new_job",
            "message": f"New {data.item_type.replace('_', ' ')} job available in {user['province']}",
            "job_id": job_id,
            "created_at": datetime.utcnow().isoformat(),
            "read": False
        }
        await db.drivers.update_one(
            {"_id": driver["_id"]},
            {"$push": {"notifications": notification}}
        )
    
    job_doc["id"] = job_id
    return serialize_doc(job_doc)

@router.get("/jobs")
async def get_user_jobs(
    status: Optional[str] = None,
    current_user: dict = Depends(get_current_user)
):
    if current_user["user_type"] != "user":
        raise HTTPException(status_code=403, detail="Only users can view their jobs")
    
    query = {"user_id": current_user["user_id"]}
    if status:
        query["status"] = status
    else:
        # By default, exclude completed jobs from the dashboard
        query["status"] = {"$ne": "completed"}
    
    jobs = await db.jobs.find(query).sort("created_at", -1).to_list(100)
    return [serialize_doc(job) for job in jobs]


@router.get("/jobs/review-pending")
async def get_review_pending_job(current_user: dict = Depends(get_current_user)):
    """Get a job completed 30+ minutes ago that hasn't been review-prompted yet."""
    thirty_min_ago = datetime.utcnow() - timedelta(minutes=30)

    user_id = current_user["user_id"]
    user_type = current_user["user_type"]

    query = {
        "status": "completed",
        "completed_at": {"$lte": thirty_min_ago},
    }

    if user_type == "user":
        query["user_id"] = user_id
        query["user_review_prompted"] = {"$ne": True}
    elif user_type == "driver":
        query["assigned_driver_id"] = user_id
        query["driver_review_prompted"] = {"$ne": True}
    else:
        return {"job": None}

    job = await db.jobs.find_one(query, sort=[("completed_at", -1)])
    if not job:
        return {"job": None}

    return {"job": {"id": str(job["_id"]), "item_type": job.get("item_type", "")}}


@router.post("/jobs/{job_id}/review-prompted")
async def mark_review_prompted(job_id: str, current_user: dict = Depends(get_current_user)):
    """Mark a job as review-prompted for the current user type."""
    user_type = current_user["user_type"]

    update_field = "user_review_prompted" if user_type == "user" else "driver_review_prompted"

    await db.jobs.update_one(
        {"_id": ObjectId(job_id)},
        {"$set": {update_field: True}}
    )

    return {"message": "Review prompted marked"}


@router.get("/review-prompt-check")
async def review_prompt_check(current_user: dict = Depends(get_current_user)):
    """
    Return {show: true} when the Rate-the-App modal should be displayed.
    Rules:
      - Never show for admins.
      - Never show if the user has already tapped "Rate Us" (has_rated_app=True).
      - Show when login_count is a positive multiple of 5 (i.e. every 5 logins).
    """
    if current_user["user_type"] not in ("user", "driver"):
        return {"show": False}
    account = await _user_col(current_user["user_type"]).find_one(
        {"_id": ObjectId(current_user["user_id"])},
        {"has_rated_app": 1, "login_count": 1},
    )
    if not account:
        return {"show": False}
    has_rated = account.get("has_rated_app", False)
    count     = account.get("login_count", 0)
    show = bool(not has_rated and count > 0 and count % 5 == 0)
    return {"show": show}


@router.post("/mark-app-rated")
async def mark_app_rated(current_user: dict = Depends(get_current_user)):
    """Permanently mark the current user/driver as having rated the app."""
    if current_user["user_type"] not in ("user", "driver"):
        return {"message": "OK"}
    await _user_col(current_user["user_type"]).update_one(
        {"_id": ObjectId(current_user["user_id"])},
        {"$set": {"has_rated_app": True}},
    )
    return {"message": "Thank you for rating the app!"}


@router.get("/jobs/{job_id}")
async def get_job(job_id: str, current_user: dict = Depends(get_current_user)):
    try:
        job = await db.jobs.find_one({"_id": ObjectId(job_id)})
    except Exception:
        raise HTTPException(status_code=404, detail="Job not found")
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    
    job_data = serialize_doc(job)
    
    # Get quotes for this job
    quotes = await db.quotes.find({"job_id": job_id}).to_list(50)
    quotes_data = []
    
    for quote in quotes:
        quote_data = serialize_doc(quote)
        driver = await db.drivers.find_one({"_id": ObjectId(quote["driver_id"])})
        if driver:
            quote_data["driver"] = {
                "id": str(driver["_id"]),
                "full_name": driver["full_name"],
                "surname": driver["surname"],
                "profile_photo": driver.get("profile_photo"),
                "rating": driver.get("rating", 0),
                "vehicle_type": driver.get("vehicle_type"),
                "vehicle_photo": driver.get("vehicle_photo"),
                "bus_seats": driver.get("bus_seats")
            }
            # Show full driver details after payment (phone, license plate, vehicle photo)
            if job.get("payment_status") == "paid" and quote.get("status") == "accepted":
                quote_data["driver"]["phone"] = driver.get("phone")
                quote_data["driver"]["license_plate"] = driver.get("license_plate")
                quote_data["driver"]["vehicle_photo"] = driver.get("vehicle_photo")
                quote_data["driver"]["vehicle_registration"] = driver.get("vehicle_registration")
        quotes_data.append(quote_data)
    
    job_data["quotes"] = quotes_data
    
    # Add assigned driver info directly to job data if paid
    if job.get("payment_status") == "paid" and job.get("assigned_driver_id"):
        assigned_driver = await db.drivers.find_one({"_id": ObjectId(job["assigned_driver_id"])})
        if assigned_driver:
            job_data["assigned_driver"] = {
                "id": str(assigned_driver["_id"]),
                "full_name": assigned_driver["full_name"],
                "surname": assigned_driver["surname"],
                "profile_photo": assigned_driver.get("profile_photo"),
                "phone": assigned_driver.get("phone"),
                "license_plate": assigned_driver.get("license_plate"),
                "vehicle_photo": assigned_driver.get("vehicle_photo"),
                "vehicle_type": assigned_driver.get("vehicle_type"),
                "rating": assigned_driver.get("rating", 0),
            }
    
    # Add job poster's contact info for the driver when paid or reported late
    if job.get("payment_status") == "paid" or job.get("reported_late"):
        job_poster = await db.users.find_one({"_id": ObjectId(job["user_id"])})
        if job_poster:
            job_data["job_poster"] = {
                "full_name": job_poster.get("full_name"),
                "surname": job_poster.get("surname"),
                "phone": job_poster.get("phone"),
            }
    
    # Get chat messages if payment is made
    if job.get("payment_status") == "paid":
        messages = await db.messages.find({"job_id": job_id}).sort("created_at", 1).to_list(100)
        job_data["messages"] = [serialize_doc(msg) for msg in messages]
    
    return job_data

@router.put("/jobs/{job_id}")
async def update_job(job_id: str, data: JobUpdate, current_user: dict = Depends(get_current_user)):
    job = await db.jobs.find_one({"_id": ObjectId(job_id)})
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    
    if job["user_id"] != current_user["user_id"]:
        raise HTTPException(status_code=403, detail="Not authorized")
    
    if job["status"] != "pending":
        raise HTTPException(status_code=400, detail="Can only edit pending jobs")
    
    update_data = {k: v for k, v in data.dict().items() if v is not None}
    if update_data:
        await db.jobs.update_one({"_id": ObjectId(job_id)}, {"$set": update_data})
    
    return {"message": "Job updated successfully"}

@router.delete("/jobs/{job_id}")
async def delete_job(job_id: str, current_user: dict = Depends(get_current_user)):
    job = await db.jobs.find_one({"_id": ObjectId(job_id)})
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    
    if job["user_id"] != current_user["user_id"]:
        raise HTTPException(status_code=403, detail="Not authorized")
    
    if job["status"] != "pending":
        raise HTTPException(status_code=400, detail="Can only delete pending jobs")
    
    await db.jobs.delete_one({"_id": ObjectId(job_id)})
    await db.quotes.delete_many({"job_id": job_id})
    
    return {"message": "Job deleted successfully"}

@router.post("/jobs/{job_id}/complete")
async def mark_job_complete(job_id: str, current_user: dict = Depends(get_current_user)):
    job = await db.jobs.find_one({"_id": ObjectId(job_id)})
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    
    if job["user_id"] != current_user["user_id"]:
        raise HTTPException(status_code=403, detail="Not authorized")
    
    if job["status"] != "paid":
        raise HTTPException(status_code=400, detail="Job must be paid first")
    
    await _complete_job_internal(job_id, source="user")
    return {"message": "Job marked as completed"}


async def _recalculate_driver_pending_balance(driver_id: str) -> float:
    """
    Recompute and persist a driver's pending_balance as the sum of driver-side
    earnings for all quotes currently in flight (accepted/paid but not yet
    completed/cancelled/refunded). This avoids floating-point drift from $inc
    operations and ensures pending hits 0 when no in-flight payouts remain.
    """
    if not driver_id:
        return 0.0
    in_flight_quotes = await db.quotes.find({
        "driver_id": driver_id,
        "status": {"$in": ["accepted", "paid"]}
    }).to_list(length=None)

    total_pending = 0.0
    for q in in_flight_quotes:
        job = await db.jobs.find_one({"_id": ObjectId(q["job_id"])})
        if not job:
            continue
        # Only count jobs whose payout has NOT yet been released to available.
        if job.get("status") in ("completed", "cancelled", "refunded"):
            continue
        amount = q.get("amount", 0) or 0
        # Use stored driver_earnings if available (already calculated at correct rate)
        driver_share = q.get("driver_earnings", amount - (amount * get_commission_rate(None)))
        total_pending += driver_share

    # Round to 2 dp to avoid float artifacts on the wallet UI.
    total_pending = round(total_pending, 2)
    await db.drivers.update_one(
        {"_id": ObjectId(driver_id)},
        {"$set": {"pending_balance": total_pending}}
    )
    return total_pending


async def _complete_job_internal(job_id: str, source: str = "user"):
    """Mark job complete, move balances, notify driver, write transaction. source = user|auto|admin."""
    job = await db.jobs.find_one({"_id": ObjectId(job_id)})
    if not job or job.get("status") == "completed":
        return False
    
    now = datetime.utcnow()
    update = {"status": "completed", "completed_at": now, "complete_checkbox": True}
    if source == "auto":
        update["auto_completed"] = True
    await db.jobs.update_one({"_id": ObjectId(job_id)}, {"$set": update})
    
    # Move pending balance to available for driver
    quote = await db.quotes.find_one({"job_id": job_id, "status": {"$in": ["accepted", "paid"]}})
    driver_doc = None
    quote_amount = 0.0
    if quote:
        # Use stored commission/earnings from quote (already calculated at correct rate)
        commission = quote.get("commission", quote["amount"] * get_commission_rate(job.get("item_type")))
        driver_amount = quote.get("driver_earnings", quote["amount"] - commission)
        quote_amount = quote["amount"]
        # Credit available + revenue. Mark quote completed FIRST so recompute
        # below correctly excludes this job from pending.
        await db.quotes.update_one({"_id": quote["_id"]}, {"$set": {"status": "completed"}})
        await db.drivers.update_one(
            {"_id": ObjectId(quote["driver_id"])},
            {"$inc": {"available_balance": driver_amount, "total_revenue": driver_amount}}
        )
        # Recompute pending from the source of truth (in-flight quotes).
        # If driver has no other in-flight jobs, pending becomes exactly 0.
        await _recalculate_driver_pending_balance(quote["driver_id"])
        
        # Notify driver
        await db.drivers.update_one(
            {"_id": ObjectId(quote["driver_id"])},
            {"$push": {"notifications": {
                "id": str(uuid.uuid4()),
                "type": "job_completed",
                "message": "Job has been marked complete. Payment released to available balance" + (" (auto-completed)." if source == "auto" else "."),
                "job_id": job_id,
                "created_at": now.isoformat(),
                "read": False,
            }}}
        )
        # Transaction
        await db.transactions.insert_one({
            "driver_id": quote["driver_id"],
            "job_id": job_id,
            "type": "earning",
            "amount": driver_amount,
            "description": f"Payment for job #{job_id[:8]}" + (" (auto-completed)" if source == "auto" else ""),
            "created_at": now,
        })

        # Cache driver document for email dispatch below.
        try:
            driver_doc = await db.drivers.find_one({"_id": ObjectId(quote["driver_id"])})
        except Exception:
            driver_doc = None

    # ----- Send completion emails (user + driver) — best-effort, never blocks -----
    try:
        user_doc = await db.users.find_one({"_id": ObjectId(job["user_id"])})
        currency_symbol = job.get("currency_symbol") or "R"
        short_id = job_id[:8]
        source_label = {
            "user": "you marked the job as complete",
            "auto": "the job was auto-completed (3-hour window elapsed)",
            "admin": "an admin marked the job as complete",
        }.get(source, "the job was marked as complete")

        # Email to USER (customer)
        if user_doc and user_doc.get("email"):
            user_name = user_doc.get("full_name") or "there"
            driver_name = (
                f"{driver_doc.get('full_name','')} {driver_doc.get('surname','')}".strip()
                if driver_doc else "your driver"
            ) or "your driver"
            user_body = (
                f"<p>Hi {user_name},</p>"
                f"<p>Great news — <strong>{source_label}</strong> for job <strong>#{short_id}</strong>.</p>"
                f"<p>Your driver <strong>{driver_name}</strong> has been paid and the job is now closed.</p>"
                f"<p><strong>Pickup:</strong> {job.get('pickup_location','—')}<br/>"
                f"<strong>Drop-off:</strong> {job.get('dropoff_location','—')}<br/>"
                + (f"<strong>Amount:</strong> {currency_symbol}{quote_amount:.2f}<br/>" if quote_amount else "")
                + "</p>"
                f"<p>If you have a moment, please rate your driver from the Mover app — it helps other customers find great drivers.</p>"
                f"<p>Thanks for choosing Mover!</p>"
            )
            asyncio.create_task(send_email(
                user_doc["email"],
                f"Job #{short_id} completed — thanks for using Mover",
                email_template("Job completed", user_body),
                category="transactional",
            ))

        # Email to DRIVER
        if driver_doc and driver_doc.get("email"):
            driver_name = driver_doc.get("full_name") or "there"
            driver_share = quote.get("driver_earnings", (quote_amount - quote_amount * APP_COMMISSION_RATE)) if quote_amount else 0.0
            driver_body = (
                f"<p>Hi {driver_name},</p>"
                f"<p><strong>Job #{short_id}</strong> has been completed{' automatically' if source == 'auto' else ''}.</p>"
                f"<p>Your earnings of <strong>{currency_symbol}{driver_share:.2f}</strong> have been released to your available balance and are ready to withdraw from your Mover wallet.</p>"
                f"<p><strong>Pickup:</strong> {job.get('pickup_location','—')}<br/>"
                f"<strong>Drop-off:</strong> {job.get('dropoff_location','—')}</p>"
                f"<p>Thanks for delivering with Mover — keep up the great work!</p>"
            )
            asyncio.create_task(send_email(
                driver_doc["email"],
                f"Job #{short_id} completed — payout released",
                email_template("Payout released", driver_body),
                category="transactional",
            ))
    except Exception as e:
        logger.error(f"Failed to dispatch job-completion emails for {job_id}: {e}")

    return True


# ============== DRIVER START JOB ENDPOINT ==============
@router.post("/driver/jobs/{job_id}/start")
async def driver_start_job(job_id: str, payload: dict = Body(default={}), current_user: dict = Depends(get_current_user)):
    """Driver marks a paid job as started. Requires 1-3 pickup photos (base64). Optional GPS lat/lng compared to pickup address; mismatch >200m is allowed but flagged."""
    if current_user["user_type"] != "driver":
        raise HTTPException(status_code=403, detail="Only drivers can start jobs")
    
    pickup_photos = payload.get("pickup_photos") or []
    if not isinstance(pickup_photos, list) or len(pickup_photos) < 1 or len(pickup_photos) > 3:
        raise HTTPException(status_code=400, detail="Please upload between 1 and 3 pickup photos")
    
    job = await db.jobs.find_one({"_id": ObjectId(job_id)})
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    
    if job.get("assigned_driver_id") != current_user["user_id"]:
        raise HTTPException(status_code=403, detail="You are not assigned to this job")
    
    if job["status"] != "paid":
        raise HTTPException(status_code=400, detail="Job must be in paid status to start")
    
    if job.get("job_started"):
        raise HTTPException(status_code=400, detail="Job has already been started")
    
    now = datetime.utcnow()
    update_doc = {
        "job_started": True,
        "job_started_at": now,
        "started_at": now,
        "pickup_photos": pickup_photos,
        "pickup_checkbox": True,
        "not_started": False,  # clear flag if it was set
    }
    
    # GPS verification (optional but encouraged)
    driver_lat = payload.get("lat")
    driver_lng = payload.get("lng")
    if isinstance(driver_lat, (int, float)) and isinstance(driver_lng, (int, float)):
        update_doc["start_gps"] = {"lat": float(driver_lat), "lng": float(driver_lng), "captured_at": now}
        # Geocode pickup_location and compute distance
        pickup_addr = job.get("pickup_location", "")
        pickup_coords = await geocode_address(pickup_addr)
        if pickup_coords:
            distance_m = haversine_distance_m(
                float(driver_lat), float(driver_lng), pickup_coords["lat"], pickup_coords["lng"]
            )
            update_doc["start_gps_distance_m"] = round(distance_m, 1)
            if distance_m > GPS_TOLERANCE_M:
                update_doc["gps_mismatch_at_start"] = True
                # audit log
                await db.audit_logs.insert_one({
                    "actor_id": current_user["user_id"],
                    "actor_type": "driver",
                    "action": "gps_mismatch_at_start",
                    "entity": "job",
                    "entity_id": job_id,
                    "details": {
                        "distance_m": round(distance_m, 1),
                        "tolerance_m": GPS_TOLERANCE_M,
                        "driver_gps": {"lat": float(driver_lat), "lng": float(driver_lng)},
                        "pickup_gps": pickup_coords,
                    },
                    "created_at": now,
                })
            else:
                update_doc["gps_mismatch_at_start"] = False
    
    await db.jobs.update_one({"_id": ObjectId(job_id)}, {"$set": update_doc})
    
    # Notify user that driver has started the job
    user_notification = {
        "id": str(uuid.uuid4()),
        "type": "job_started",
        "message": "Your driver has started the job! The move is now in progress.",
        "job_id": job_id,
        "created_at": datetime.utcnow().isoformat(),
        "read": False
    }
    await db.users.update_one(
        {"_id": ObjectId(job["user_id"])},
        {"$push": {"notifications": user_notification}}
    )
    
    return {"message": "Job started successfully", "gps_mismatch": update_doc.get("gps_mismatch_at_start", False)}


@router.post("/driver/jobs/{job_id}/arrived")
async def driver_arrived_at_dropoff(job_id: str, payload: dict = Body(default={}), current_user: dict = Depends(get_current_user)):
    """Driver marks arrival at dropoff. Captures GPS, starts the 3-hour auto-complete timer."""
    if current_user["user_type"] != "driver":
        raise HTTPException(status_code=403, detail="Only drivers can mark arrival")
    
    job = await db.jobs.find_one({"_id": ObjectId(job_id)})
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    if job.get("assigned_driver_id") != current_user["user_id"]:
        raise HTTPException(status_code=403, detail="You are not assigned to this job")
    if not job.get("job_started"):
        raise HTTPException(status_code=400, detail="Job must be started first")
    if job.get("status") == "completed":
        raise HTTPException(status_code=400, detail="Job already completed")
    if job.get("gps_arrived_at"):
        raise HTTPException(status_code=400, detail="Arrival already marked")
    
    # Driver MUST upload at least 2 drop-off proof photos before arrival can
    # be marked. These are surfaced to the admin in the In-Progress dashboard.
    dropoff_photos = payload.get("dropoff_photos") or []
    if not isinstance(dropoff_photos, list) or len(dropoff_photos) < 2:
        raise HTTPException(
            status_code=400,
            detail="At least 2 drop-off proof photos are required.",
        )
    # Best-effort guard: drop empty/invalid entries.
    dropoff_photos = [p for p in dropoff_photos if isinstance(p, str) and p.strip()]
    if len(dropoff_photos) < 2:
        raise HTTPException(
            status_code=400,
            detail="At least 2 drop-off proof photos are required.",
        )
    
    now = datetime.utcnow()
    update_doc = {
        "gps_arrived_at": now,
        "dropoff_photos": dropoff_photos,
        # New: ticks the admin's "Driver Drop-off" indicator on the
        # In-Progress dashboard the moment the driver completes their leg
        # (photos uploaded + GPS recorded). Admin can still toggle it
        # manually if they need to override.
        "driver_dropoff_checkbox": True,
        "driver_dropoff_at": now,
    }
    driver_lat = payload.get("lat")
    driver_lng = payload.get("lng")
    if isinstance(driver_lat, (int, float)) and isinstance(driver_lng, (int, float)):
        update_doc["arrival_gps"] = {"lat": float(driver_lat), "lng": float(driver_lng), "captured_at": now}
        dropoff_addr = job.get("dropoff_location", "")
        dropoff_coords = await geocode_address(dropoff_addr)
        if dropoff_coords:
            distance_m = haversine_distance_m(
                float(driver_lat), float(driver_lng), dropoff_coords["lat"], dropoff_coords["lng"]
            )
            update_doc["arrival_gps_distance_m"] = round(distance_m, 1)
            update_doc["gps_mismatch_at_arrival"] = distance_m > GPS_TOLERANCE_M
    
    await db.jobs.update_one({"_id": ObjectId(job_id)}, {"$set": update_doc})
    
    # Notify customer
    notif = {
        "id": str(uuid.uuid4()),
        "type": "driver_arrived",
        "message": "Your driver has arrived at the dropoff location. Please confirm completion within 3 hours.",
        "job_id": job_id,
        "created_at": now.isoformat(),
        "read": False,
    }
    await db.users.update_one({"_id": ObjectId(job["user_id"])}, {"$push": {"notifications": notif}})
    
    return {"message": "Arrival marked", "gps_arrived_at": now.isoformat()}



# ============== DRIVER CANCEL JOB ENDPOINT ==============
@router.post("/driver/jobs/{job_id}/cancel")
async def driver_cancel_job(job_id: str, current_user: dict = Depends(get_current_user)):
    """Driver cancels an assigned/paid job. 
    - If job NOT yet started: blocked within 2 days of pickup; otherwise resets to pending so other drivers can quote.
    - If job ALREADY STARTED: mid-job cancellation. Job stays visible in admin In Progress tab for 24h with "Cancelled Mid-Job" badge. Refund customer per policy."""
    if current_user["user_type"] != "driver":
        raise HTTPException(status_code=403, detail="Only drivers can cancel")
    
    job = await db.jobs.find_one({"_id": ObjectId(job_id)})
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    
    if job.get("assigned_driver_id") != current_user["user_id"]:
        raise HTTPException(status_code=403, detail="You are not assigned to this job")
    
    if job["status"] not in ["driver_assigned", "paid"]:
        raise HTTPException(status_code=400, detail="Job cannot be cancelled in its current status")
    
    is_mid_job = bool(job.get("job_started"))
    
    # Pre-pickup window: cannot cancel within 2 days of pickup (unless mid-job — driver may have an emergency mid-move)
    if not is_mid_job:
        try:
            pickup_date = datetime.strptime(job["pickup_date"], "%Y-%m-%d")
            days_until_pickup = (pickup_date - datetime.utcnow()).days
            if days_until_pickup < 2:
                raise HTTPException(
                    status_code=400, 
                    detail="Cannot cancel within 2 days of pickup date"
                )
        except (ValueError, KeyError):
            pass
    
    user = await db.users.find_one({"_id": ObjectId(job["user_id"])})
    currency_symbol = user.get("currency_symbol", "$") if user else "$"
    
    quote = await db.quotes.find_one({"job_id": job_id, "status": {"$in": ["accepted", "paid"]}})
    refund_amount = 0
    
    if quote:
        refund_amount = quote["amount"]
        await db.users.update_one(
            {"_id": ObjectId(job["user_id"])},
            {"$inc": {"credits": refund_amount}}
        )
        if is_mid_job:
            # Mid-job: keep the quote in audit trail tagged as cancelled.
            await db.quotes.update_one(
                {"_id": quote["_id"]},
                {"$set": {"status": "cancelled"}}
            )
        else:
            # Pre-start cancel: hard-delete the cancelling driver's quote so
            # (a) the job vanishes from this driver's "My Jobs" tab,
            # (b) the job re-appears clean in "Available Jobs" for all
            #     verified drivers in the area (including the cancelling
            #     driver, who can then submit a fresh quote),
            # (c) the create_quote duplicate guard no longer blocks them.
            await db.quotes.delete_one({"_id": quote["_id"]})
        # Recompute driver pending after the quote is finalised so this
        # job's amount is excluded; pending hits 0 if no other in-flight jobs.
        await _recalculate_driver_pending_balance(current_user["user_id"])
        await db.platform_revenue.delete_many({"job_id": job_id})
        await db.transactions.delete_many({"job_id": job_id, "driver_id": current_user["user_id"]})
    
    now = datetime.utcnow()
    
    if is_mid_job:
        # Mid-job cancellation: keep visible in In Progress for 24h with badge
        await db.jobs.update_one(
            {"_id": ObjectId(job_id)},
            {"$set": {
                "status": "cancelled",
                "cancelled_mid_job": True,
                "cancelled_at": now,
                "cancelled_by": "driver",
            }}
        )
        await db.audit_logs.insert_one({
            "actor_id": current_user["user_id"],
            "actor_type": "driver",
            "action": "cancel_mid_job",
            "entity": "job",
            "entity_id": job_id,
            "details": {"refund_amount": refund_amount},
            "created_at": now,
        })
        notif_msg = (
            f"Your driver has cancelled the job mid-move. {currency_symbol}{refund_amount:.2f} "
            f"has been refunded to your wallet. We're sorry for the inconvenience — please contact support if you need further assistance."
        )
    else:
        # Pre-start cancel: reset to pending so the job can be re-quoted
        await db.jobs.update_one(
            {"_id": ObjectId(job_id)},
            {"$set": {
                "status": "pending",
                "payment_status": None,
                "assigned_driver_id": None,
                "accepted_quote_id": None,
                "paid_at": None,
                "reported_late": False,
                "reported_late_at": None,
            }}
        )
        notif_msg = (
            f"Your driver has cancelled the job. {currency_symbol}{refund_amount:.2f} "
            f"has been refunded to your wallet. The job is now open for new quotes."
        )
    
    notification = {
        "id": str(uuid.uuid4()),
        "type": "driver_cancelled_mid_job" if is_mid_job else "driver_cancelled",
        "message": notif_msg,
        "job_id": job_id,
        "created_at": now.isoformat(),
        "read": False
    }
    await db.users.update_one(
        {"_id": ObjectId(job["user_id"])},
        {"$push": {"notifications": notification}}
    )
    
    # Log an informational refund entry so the admin Refunds page also shows
    # driver-cancelled events in the audit trail. status="credited" means the
    # user already has the credit in their wallet — no action required.
    if refund_amount > 0 and user:
        try:
            await db.refunds.insert_one({
                "job_id": job_id,
                "user_id": job["user_id"],
                "user_name": f"{user.get('full_name', '')} {user.get('surname', '')}".strip() or "Unknown",
                "user_email": user.get("email", ""),
                "user_phone": user.get("phone", ""),
                "amount": refund_amount,
                "currency": job.get("currency", "USD"),
                "currency_symbol": currency_symbol,
                "source": "driver_cancelled",
                "type": "driver_cancelled",
                "reason": (
                    "Driver cancelled the job mid-move. Refund credited to user's wallet."
                    if is_mid_job
                    else "Driver cancelled the job before pickup. Refund credited to user's wallet."
                ),
                "status": "credited",
                "created_at": datetime.utcnow(),
                "mid_job": is_mid_job,
            })
        except Exception:
            # Refund logging must never block the actual cancel flow.
            pass
    
    return {
        "message": "Job cancelled successfully",
        "refund_amount": refund_amount,
        "currency_symbol": currency_symbol,
        "mid_job": is_mid_job,
    }


@router.post("/jobs/{job_id}/report-late")
async def report_late_driver(job_id: str, current_user: dict = Depends(get_current_user)):
    job = await db.jobs.find_one({"_id": ObjectId(job_id)})
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    
    if job["user_id"] != current_user["user_id"]:
        raise HTTPException(status_code=403, detail="Not authorized")
    
    if not job.get("assigned_driver_id"):
        raise HTTPException(status_code=400, detail="No driver assigned")
    
    driver = await db.drivers.find_one({"_id": ObjectId(job["assigned_driver_id"])})
    user = await _user_col(current_user["user_type"]).find_one({"_id": ObjectId(current_user["user_id"])})
    
    report = {
        "job_id": job_id,
        "driver_id": job["assigned_driver_id"],
        "driver_name": f"{driver['full_name']} {driver['surname']}" if driver else "Unknown",
        "user_id": current_user["user_id"],
        "user_name": f"{user['full_name']} {user['surname']}",
        "pickup_date": job["pickup_date"],
        "pickup_time": job["pickup_time"],
        "status": "pending",
        "created_at": datetime.utcnow()
    }
    
    await db.late_reports.insert_one(report)
    
    # Mark job as reported late
    await db.jobs.update_one(
        {"_id": ObjectId(job_id)},
        {"$set": {"reported_late": True, "reported_late_at": datetime.utcnow()}}
    )
    
    # Notify driver with user contact info
    notification = {
        "id": str(uuid.uuid4()),
        "type": "late_report",
        "message": "You have been reported late by the user. Contact the user immediately.",
        "job_id": job_id,
        "user_name": f"{user['full_name']} {user['surname']}",
        "user_phone": user.get("phone", ""),
        "created_at": datetime.utcnow().isoformat(),
        "read": False
    }
    await db.drivers.update_one(
            {"_id": ObjectId(job["assigned_driver_id"])},
        {"$push": {"notifications": notification}}
    )
    
    # Get quote amount for UI display
    quote = await db.quotes.find_one({"job_id": job_id, "status": "paid"})
    amount = quote["amount"] if quote else 0
    currency_symbol = job.get("currency_symbol", "$")
    
    return {
        "message": "Driver reported as late.",
        "amount": amount,
        "currency_symbol": currency_symbol,
        "driver_name": f"{driver['full_name']} {driver['surname']}" if driver else "Unknown",
        "driver_phone": driver.get("phone", "") if driver else "",
        "reported_late_at": datetime.utcnow().isoformat()
    }


@router.post("/jobs/{job_id}/late-action/refund")
async def late_action_refund(job_id: str, current_user: dict = Depends(get_current_user)):
    """User chooses refund after reporting late driver. Credits wallet, deletes job, reverses commission."""
    job = await db.jobs.find_one({"_id": ObjectId(job_id)})
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    
    if job["user_id"] != current_user["user_id"]:
        raise HTTPException(status_code=403, detail="Not authorized")
    
    quote = await db.quotes.find_one({"job_id": job_id, "status": "paid"})
    if not quote:
        raise HTTPException(status_code=400, detail="No paid quote found for this job")
    
    amount = quote["amount"]
    currency_symbol = job.get("currency_symbol", "$")
    currency = job.get("currency", "USD")
    
    # Pull user context BEFORE we delete the job so we can log a refund-
    # history entry (informational, status="credited") for the admin.
    refund_user = await _user_col(current_user["user_type"]).find_one({"_id": ObjectId(current_user["user_id"])})
    
    # 1. Credit user wallet with the full paid amount
    await _user_col(current_user["user_type"]).update_one(
        {"_id": ObjectId(current_user["user_id"])},
        {"$inc": {"credits": amount}}
    )
    
    return {
        "message": f"Refund of {currency_symbol}{amount:.2f} has been credited to your wallet. You can request a refund from the Wallet page.",
        "amount": amount,
        "currency_symbol": currency_symbol
    }


@router.post("/jobs/{job_id}/late-action/reopen")
async def late_action_reopen(job_id: str, current_user: dict = Depends(get_current_user)):
    """User chooses to continue getting quotes. Credits wallet, resets job to pending."""
    job = await db.jobs.find_one({"_id": ObjectId(job_id)})
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    
    if job["user_id"] != current_user["user_id"]:
        raise HTTPException(status_code=403, detail="Not authorized")
    
    quote = await db.quotes.find_one({"job_id": job_id, "status": "paid"})
    if not quote:
        raise HTTPException(status_code=400, detail="No paid quote found for this job")
    
    amount = quote["amount"]
    currency_symbol = job.get("currency_symbol", "$")
    currency = job.get("currency", "USD")
    refund_user = await _user_col(current_user["user_type"]).find_one({"_id": ObjectId(current_user["user_id"])})
    
    # 1. Credit user wallet with the full paid amount
    await _user_col(current_user["user_type"]).update_one(
        {"_id": ObjectId(current_user["user_id"])},
        {"$inc": {"credits": amount}}
    )
    
    # 2. Driver pending balance will be recomputed below after quote deletion
    driver_id_to_recalc = job.get("assigned_driver_id")
    
    # 3. Remove platform revenue for this job
    await db.platform_revenue.delete_many({"job_id": job_id})
    
    # 4. Reset job to pending status
    await db.jobs.update_one(
        {"_id": ObjectId(job_id)},
        {"$set": {
            "status": "pending",
            "assigned_driver_id": None,
            "accepted_quote_id": None,
            "payment_status": None,
            "payment_reference": None,
            "paid_at": None
        }}
    )
    
    # 5. Delete all previous quotes for this job
    await db.quotes.delete_many({"job_id": job_id})
    
    # 6. Delete chat messages for this job
    await db.messages.delete_many({"job_id": job_id})
    
    if driver_id_to_recalc:
        await _recalculate_driver_pending_balance(driver_id_to_recalc)
    
    # 7. Notify user
    credit_notification = {
        "id": str(uuid.uuid4()),
        "type": "credit_issued",
        "message": f"{currency_symbol}{amount:.2f} credited to your wallet. Your job is now open for new quotes. You can pay with your wallet credit.",
        "created_at": datetime.utcnow().isoformat(),
        "read": False
    }
    await _user_col(current_user["user_type"]).update_one(
        {"_id": ObjectId(current_user["user_id"])},
        {"$push": {"notifications": credit_notification}}
    )
    
    # 8. Log an informational refund entry so the admin Refunds page shows
    # the driver-no-show event in their audit trail. status="credited" means
    # no further admin action is required — the user already has the credit.
    try:
        await db.refunds.insert_one({
            "job_id": job_id,
            "user_id": current_user["user_id"],
            "user_name": f"{(refund_user or {}).get('full_name', '')} {(refund_user or {}).get('surname', '')}".strip() or "Unknown",
            "user_email": (refund_user or {}).get("email", ""),
            "user_phone": (refund_user or {}).get("phone", ""),
            "amount": amount,
            "currency": currency,
            "currency_symbol": currency_symbol,
            "source": "driver_no_show",
            "type": "driver_no_show",
            "reason": "Driver was reported late and did not show up. Refund automatically credited to user's wallet.",
            "status": "credited",
            "created_at": datetime.utcnow(),
        })
    except Exception:
        # Refund logging must never block the actual refund flow.
        pass
    
    return {
        "message": f"{currency_symbol}{amount:.2f} has been credited to your wallet. Your job is now open for new quotes from other drivers. You can use your wallet credit to pay.",
        "amount": amount,
        "currency_symbol": currency_symbol
    }

@router.post("/jobs/{job_id}/rate")
async def rate_driver(job_id: str, data: DriverRating, current_user: dict = Depends(get_current_user)):
    job = await db.jobs.find_one({"_id": ObjectId(job_id)})
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    
    if job["user_id"] != current_user["user_id"]:
        raise HTTPException(status_code=403, detail="Not authorized")
    
    if job["status"] != "completed":
        raise HTTPException(status_code=400, detail="Job must be completed first")
    
    if not job.get("assigned_driver_id"):
        raise HTTPException(status_code=400, detail="No driver assigned")
    
    # Update driver rating
    driver = await db.drivers.find_one({"_id": ObjectId(job["assigned_driver_id"])})
    if driver:
        current_rating = driver.get("rating", 0)
        total_ratings = driver.get("total_ratings", 0)
        new_total = total_ratings + 1
        new_rating = ((current_rating * total_ratings) + data.rating) / new_total
        
        await db.drivers.update_one(
            {"_id": ObjectId(job["assigned_driver_id"])},
            {"$set": {"rating": round(new_rating, 1), "total_ratings": new_total}}
        )
    
    # Save rating
    await db.ratings.insert_one({
        "job_id": job_id,
        "driver_id": job["assigned_driver_id"],
        "user_id": current_user["user_id"],
        "rating": data.rating,
        "comment": data.comment,
        "created_at": datetime.utcnow()
    })
    
    await db.jobs.update_one(
        {"_id": ObjectId(job_id)},
        {"$set": {"rated": True}}
    )
    
    return {"message": "Rating submitted successfully"}

@router.get("/jobs/history/user")
async def get_user_history(current_user: dict = Depends(get_current_user)):
    jobs = await db.jobs.find({
        "user_id": current_user["user_id"],
        "status": "completed"
    }).sort("completed_at", -1).to_list(100)
    
    return [serialize_doc(job) for job in jobs]

# ============== QUOTE ENDPOINTS ==============
