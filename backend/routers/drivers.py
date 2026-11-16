"""Driver verification, fleet, bank details, jobs list, withdrawals.

Extracted from the server.py monolith; paths unchanged (prefix /api)."""
from routers.common import *  # noqa: F401,F403

router = APIRouter(prefix="/api")

_REQUIRED_DOC_KEYS = ["license", "roadworthy", "police_clearance", "id_doc", "profile_photo"]


@router.get("/driver/verification")
async def get_verification_status(current_user: dict = Depends(get_current_user)):
    """Return which verification documents have already been uploaded (no base64 payloads)."""
    if current_user["user_type"] != "driver":
        raise HTTPException(status_code=403, detail="Only drivers can access this endpoint")

    driver = await _user_col(current_user["user_type"]).find_one({"_id": ObjectId(current_user["user_id"])})
    if not driver:
        raise HTTPException(status_code=404, detail="Driver not found")

    existing_docs = driver.get("verification_docs") or {}
    docs_present = {k: bool(existing_docs.get(k)) for k in _REQUIRED_DOC_KEYS}
    docs_present["vehicle_photo"] = bool(existing_docs.get("vehicle_photo"))
    all_docs_complete = all(docs_present.get(k, False) for k in _REQUIRED_DOC_KEYS)

    submitted_at = driver.get("verification_submitted_at")
    return {
        "verification_status": driver.get("verification_status", "pending"),
        "docs_present": docs_present,
        "all_docs_complete": all_docs_complete,
        "vehicle_type": driver.get("vehicle_type"),
        "bus_seats": driver.get("bus_seats"),
        "bakkie_size": driver.get("bakkie_size"),
        "phone": driver.get("phone"),
        "license_plate": driver.get("license_plate"),
        "verification_submitted_at": submitted_at.isoformat() if submitted_at else None,
        "decline_reason": driver.get("decline_reason"),
    }


@router.post("/driver/verify")
async def submit_verification(data: DriverVerification, current_user: dict = Depends(get_current_user)):
    if current_user["user_type"] != "driver":
        raise HTTPException(status_code=403, detail="Only drivers can submit verification")

    # Fetch existing driver record so we can merge docs instead of overwriting
    driver = await _user_col(current_user["user_type"]).find_one({"_id": ObjectId(current_user["user_id"])})
    existing_docs = driver.get("verification_docs") or {}

    # Were all required docs already present BEFORE this call?
    all_complete_before = all(bool(existing_docs.get(k)) for k in _REQUIRED_DOC_KEYS)

    # Merge: keep existing doc if a new one is not provided
    merged_docs = {
        "license":           data.license_doc            if data.license_doc            is not None else existing_docs.get("license"),
        "roadworthy":        data.roadworthy_doc         if data.roadworthy_doc         is not None else existing_docs.get("roadworthy"),
        "police_clearance":  data.police_clearance_doc   if data.police_clearance_doc   is not None else existing_docs.get("police_clearance"),
        "id_doc":            data.id_doc                 if data.id_doc                 is not None else existing_docs.get("id_doc"),
        "profile_photo":     data.profile_photo          if data.profile_photo          is not None else existing_docs.get("profile_photo"),
        "vehicle_photo":     data.vehicle_photo          if data.vehicle_photo          is not None else existing_docs.get("vehicle_photo"),
    }

    update_fields: dict = {
        "vehicle_type": data.vehicle_type,
        "verification_docs": merged_docs,
        "verification_status": "pending",
        "verification_submitted_at": datetime.utcnow(),
    }
    # Only overwrite optional scalar fields when explicitly provided
    if data.bus_seats is not None:
        update_fields["bus_seats"] = data.bus_seats
    if data.bakkie_size is not None:
        update_fields["bakkie_size"] = data.bakkie_size
    if data.phone is not None:
        update_fields["phone"] = data.phone
    if data.license_plate is not None:
        update_fields["license_plate"] = data.license_plate
    if data.vehicle_photo is not None:
        update_fields["vehicle_photo"] = data.vehicle_photo
    if data.profile_photo is not None:
        # Keep top-level profile_photo in sync with the docs entry
        update_fields["profile_photo"] = data.profile_photo

    await _user_col(current_user["user_type"]).update_one(
        {"_id": ObjectId(current_user["user_id"])},
        {
            "$set": update_fields,
            # Clear any previous decline reason so the driver app doesn't keep
            # showing the "declined" modal after a fresh submission.
            "$unset": {"decline_reason": "", "declined_at": ""},
        }
    )

    # Check completion AFTER the merge
    all_complete_after = all(bool(merged_docs.get(k)) for k in _REQUIRED_DOC_KEYS)
    admin_notified = False

    # Email full-access admins whenever documents are submitted or updated
    if all_complete_after:
        driver_name = f"{driver.get('full_name', '')} {driver.get('surname', '')}".strip() or driver.get("email", "Unknown")
        driver_email = driver.get("email", "")
        vehicle = data.vehicle_type
        now_str = datetime.utcnow().strftime("%Y-%m-%d %H:%M UTC")
        is_update = all_complete_before  # True when re-submitting after prior complete set
        action_label = "Updated" if is_update else "Submitted"
        subject_line = f"Driver Docs {action_label} — {driver_name}"
        admin_body = f"""
            <p>A driver has {'updated' if is_update else 'completed'} their verification document submission and is awaiting review:</p>
            <table style="border-collapse:collapse;width:100%;margin-top:12px;">
              <tr><td style="padding:8px;border:1px solid #e5e7eb;font-weight:600;">Name</td>
                  <td style="padding:8px;border:1px solid #e5e7eb;">{driver_name}</td></tr>
              <tr><td style="padding:8px;border:1px solid #e5e7eb;font-weight:600;">Email</td>
                  <td style="padding:8px;border:1px solid #e5e7eb;">{driver_email}</td></tr>
              <tr><td style="padding:8px;border:1px solid #e5e7eb;font-weight:600;">Vehicle Type</td>
                  <td style="padding:8px;border:1px solid #e5e7eb;">{vehicle}</td></tr>
              <tr><td style="padding:8px;border:1px solid #e5e7eb;font-weight:600;">{action_label} At</td>
                  <td style="padding:8px;border:1px solid #e5e7eb;">{now_str}</td></tr>
            </table>
            <p style="margin-top:16px;">Please log in to the admin panel to review and approve or decline this driver.</p>
        """
        full_access_admins = await db.admins.find(
            {"role": {"$in": ["full_access", "superadmin"]}}
        ).to_list(None)
        for adm in full_access_admins:
            aemail = adm.get("email")
            if aemail:
                asyncio.create_task(send_email(
                    aemail,
                    subject_line,
                    email_template(
                        f"Driver Verification {action_label}",
                        admin_body,
                        cta_text="Review Driver",
                        cta_url="https://mover-driver-app.emergent.host/pending-drivers",
                    ),
                ))
        admin_notified = True

    docs_present = {k: bool(merged_docs.get(k)) for k in _REQUIRED_DOC_KEYS}
    docs_present["vehicle_photo"] = bool(merged_docs.get("vehicle_photo"))

    msg = (
        "All documents submitted. We will verify in the next 24 to 48 hours."
        if all_complete_after
        else "Documents saved. Please upload the remaining documents to complete your verification."
    )
    return {
        "message": msg,
        "docs_present": docs_present,
        "all_docs_complete": all_complete_after,
        "admin_notified": admin_notified,
    }

@router.post("/driver/fleet")
async def register_fleet(data: FleetRegistration, current_user: dict = Depends(get_current_user)):
    if current_user["user_type"] != "driver":
        raise HTTPException(status_code=403, detail="Only drivers can register fleet")
    
    await _user_col(current_user["user_type"]).update_one(
        {"_id": ObjectId(current_user["user_id"])},
        {"$set": {
            "fleet_info": {
                "company_name": data.company_name,
                "cipc": data.cipc,
                "vehicles_count": data.vehicles_count,
                "vehicle_types": data.vehicle_types
            }
        }}
    )
    
    return {"message": "Fleet registered successfully"}

@router.put("/driver/bank-details")
async def update_bank_details(data: BankDetails, current_user: dict = Depends(get_current_user)):
    if current_user["user_type"] != "driver":
        raise HTTPException(status_code=403, detail="Only drivers can update bank details")
    
    await _user_col(current_user["user_type"]).update_one(
        {"_id": ObjectId(current_user["user_id"])},
        {"$set": {
            "bank_details": {
                "bank_name": data.bank_name,
                "account_number": data.account_number,
                "account_holder": data.account_holder,
                "branch_code": data.branch_code
            }
        }}
    )
    
    return {"message": "Bank details updated successfully"}

@router.get("/driver/available-jobs")
async def get_available_jobs(current_user: dict = Depends(get_current_user)):
    if current_user["user_type"] != "driver":
        raise HTTPException(status_code=403, detail="Only drivers can view available jobs")
    
    driver = await _user_col(current_user["user_type"]).find_one({"_id": ObjectId(current_user["user_id"])})
    if not driver.get("is_verified"):
        raise HTTPException(status_code=403, detail="Only verified drivers can view jobs")
    
    # Get jobs that match driver's location and vehicle type
    jobs = await db.jobs.find({
        "status": {"$in": ["pending", "has_quote"]},
        "country": driver["country"],
        "province": driver["province"],
        "vehicle_type": driver.get("vehicle_type"),
        "accepted_quote_id": None
    }).to_list(100)
    
    return [serialize_doc(job) for job in jobs]


@router.get("/driver/late-reports")
async def get_driver_late_reports(current_user: dict = Depends(get_current_user)):
    """Check if the driver has any active late reports that haven't been acknowledged."""
    if current_user["user_type"] != "driver":
        raise HTTPException(status_code=403, detail="Only drivers can view this")
    
    # Find unacknowledged late reports for this driver
    reports = await db.late_reports.find({
        "driver_id": current_user["user_id"],
        "acknowledged": {"$ne": True}
    }).sort("created_at", -1).to_list(10)
    
    result = []
    for report in reports:
        # Get user contact info
        user = await db.users.find_one({"_id": ObjectId(report["user_id"])})
        result.append({
            "id": str(report["_id"]),
            "job_id": report["job_id"],
            "user_name": report.get("user_name", "Unknown"),
            "user_phone": user.get("phone", "") if user else "",
            "created_at": report.get("created_at", "").isoformat() if report.get("created_at") else "",
        })
    
    return result

@router.post("/driver/late-reports/{report_id}/acknowledge")
async def acknowledge_late_report(report_id: str, current_user: dict = Depends(get_current_user)):
    """Mark a late report as acknowledged so the modal doesn't show again."""
    if current_user["user_type"] != "driver":
        raise HTTPException(status_code=403, detail="Only drivers can do this")
    
    await db.late_reports.update_one(
        {"_id": ObjectId(report_id), "driver_id": current_user["user_id"]},
        {"$set": {"acknowledged": True}}
    )
    
    return {"message": "Report acknowledged"}

@router.get("/driver/my-jobs")
async def get_driver_jobs(current_user: dict = Depends(get_current_user)):
    if current_user["user_type"] != "driver":
        raise HTTPException(status_code=403, detail="Only drivers can view their jobs")
    
    # Only include quotes that are still actionable for the driver. Cancelled
    # quotes (e.g. driver pre-start cancellation) and rejected quotes shouldn't
    # keep the job pinned to the driver's "My Jobs" tab — those jobs are now
    # back in the open pool.
    quotes = await db.quotes.find({
        "driver_id": current_user["user_id"],
        "status": {"$nin": ["cancelled", "rejected"]},
    }).to_list(100)
    job_ids = [ObjectId(q["job_id"]) for q in quotes]
    
    # Exclude completed jobs from dashboard - they go to history
    jobs = await db.jobs.find({
        "_id": {"$in": job_ids},
        "status": {"$ne": "completed"}
    }).to_list(100)
    
    result = []
    for job in jobs:
        job_data = serialize_doc(job)
        quote = next((q for q in quotes if q["job_id"] == str(job["_id"])), None)
        if quote:
            job_data["my_quote"] = serialize_doc(quote)
        result.append(job_data)
    
    return result

@router.get("/driver/history")
async def get_driver_history(current_user: dict = Depends(get_current_user)):
    if current_user["user_type"] != "driver":
        raise HTTPException(status_code=403, detail="Only drivers can view history")
    
    # Get all quotes by this driver that are associated with completed jobs
    quotes = await db.quotes.find({
        "driver_id": current_user["user_id"],
        "status": {"$in": ["accepted", "paid", "completed"]}
    }).to_list(100)
    
    job_ids = [ObjectId(q["job_id"]) for q in quotes]
    jobs = await db.jobs.find({
        "_id": {"$in": job_ids},
        "status": "completed"
    }).sort("completed_at", -1).to_list(100)
    
    result = []
    for job in jobs:
        job_data = serialize_doc(job)
        quote = next((q for q in quotes if q["job_id"] == str(job["_id"])), None)
        if quote:
            job_data["my_quote"] = serialize_doc(quote)
        result.append(job_data)
    
    return result

@router.post("/driver/withdrawal")
async def request_withdrawal(data: WithdrawalRequest, current_user: dict = Depends(get_current_user)):
    if current_user["user_type"] != "driver":
        raise HTTPException(status_code=403, detail="Only drivers can request withdrawals")
    
    # Check if it's Monday, Tuesday, or Thursday (any time of day).
    # NOTE: The 8am–5pm time window was intentionally removed. Drivers can now
    # request withdrawals at any time on the eligible days; banks still take
    # 3–5 business days to actually transfer funds.
    now = datetime.utcnow()
    if now.weekday() not in [0, 1, 3]:  # Monday=0, Tuesday=1, Thursday=3
        raise HTTPException(status_code=400, detail="Withdrawals only allowed on Mondays, Tuesdays, and Thursdays")
    
    driver = await _user_col(current_user["user_type"]).find_one({"_id": ObjectId(current_user["user_id"])})
    if driver.get("available_balance", 0) < data.amount:
        raise HTTPException(status_code=400, detail="Insufficient balance")
    
    if not driver.get("bank_details"):
        raise HTTPException(status_code=400, detail="Please add bank details first")
    
    withdrawal = {
        "driver_id": current_user["user_id"],
        "driver_name": f"{driver['full_name']} {driver['surname']}",
        "driver_email": driver.get("email", ""),
        "driver_phone": driver.get("phone", ""),
        "driver_vehicle_type": driver.get("vehicle_type", ""),
        "amount": data.amount,
        "currency": driver.get("currency", "USD"),
        "currency_symbol": driver.get("currency_symbol", "$"),
        "bank_details": driver["bank_details"],
        "status": "pending",
        "created_at": datetime.utcnow()
    }
    
    await db.withdrawals.insert_one(withdrawal)
    
    await _user_col(current_user["user_type"]).update_one(
        {"_id": ObjectId(current_user["user_id"])},
        {"$inc": {"available_balance": -data.amount}}
    )
    
    # Add transaction record for withdrawal
    await db.transactions.insert_one({
        "driver_id": current_user["user_id"],
        "type": "withdrawal",
        "amount": data.amount,
        "description": f"Withdrawal request - {driver.get('currency_symbol', '$')}{data.amount:.2f}",
        "status": "pending",
        "created_at": datetime.utcnow()
    })
    
    return {"message": "Withdrawal request submitted"}

@router.get("/driver/transactions")
async def get_driver_transactions(current_user: dict = Depends(get_current_user)):
    if current_user["user_type"] != "driver":
        raise HTTPException(status_code=403, detail="Only drivers can view transactions")
    
    transactions = await db.transactions.find({
        "driver_id": current_user["user_id"]
    }).sort("created_at", -1).to_list(100)
    
    return [serialize_doc(t) for t in transactions]

# ============== JOB ENDPOINTS ==============
