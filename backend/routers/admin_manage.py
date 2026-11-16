"""Admin management: users, drivers, withdrawals, refunds, late reports, admins.

Extracted from the server.py monolith; paths unchanged (prefix /api)."""
from routers.common import *  # noqa: F401,F403

router = APIRouter(prefix="/api")

@router.get("/admin/users")
async def admin_get_users(
    country: Optional[str] = None,
    province: Optional[str] = None,
    search: Optional[str] = None,
    current_user: dict = Depends(get_current_user)
):
    if current_user["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    
    query = {}
    if country:
        query["country"] = country
    if province:
        query["province"] = province
    
    users = await db.users.find(query).sort("created_at", -1).to_list(1000)
    
    if search:
        search_lower = search.lower()
        users = [u for u in users if 
            search_lower in u.get("full_name", "").lower() or 
            search_lower in u.get("surname", "").lower() or 
            search_lower in u.get("email", "").lower() or
            search_lower in u.get("phone", "").lower()
        ]
    
    return [serialize_doc(u) for u in users]

@router.get("/admin/drivers/verified")
async def admin_get_verified_drivers(
    vehicle_type: Optional[str] = None,
    search: Optional[str] = None,
    current_user: dict = Depends(get_current_user)
):
    if current_user["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    
    query = {"is_verified": True}
    if vehicle_type:
        query["vehicle_type"] = vehicle_type
    
    drivers = await db.drivers.find(query).to_list(1000)
    
    if search:
        search_lower = search.lower()
        drivers = [d for d in drivers if search_lower in d.get("full_name", "").lower() or search_lower in d.get("email", "").lower()]
    
    return [serialize_doc(d) for d in drivers]

@router.get("/admin/drivers/pending")
async def admin_get_pending_drivers(current_user: dict = Depends(get_current_user)):
    if current_user["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    
    drivers = await db.drivers.find({
        "verification_status": "pending"
    }).to_list(1000)
    
    return [serialize_doc(d) for d in drivers]


@router.get("/admin/drivers/pending/download-all")
async def admin_download_all_pending_docs(token: Optional[str] = None):
    """Download all pending driver verification documents as a ZIP file."""
    if not token:
        raise HTTPException(status_code=401, detail="Token required")

    payload = None
    for secret in _iter_jwt_verification_secrets():
        try:
            payload = jwt.decode(token, secret, algorithms=[JWT_ALGORITHM])
            break
        except jwt.ExpiredSignatureError:
            raise HTTPException(status_code=401, detail="Token expired")
        except jwt.InvalidTokenError:
            continue
    if payload is None:
        raise HTTPException(status_code=401, detail="Invalid token")
    if payload.get("user_type") != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")

    drivers = await db.drivers.find({
        "verification_status": "pending"
    }).to_list(1000)
    
    if not drivers:
        raise HTTPException(status_code=404, detail="No pending drivers found")
    
    zip_buffer = io.BytesIO()
    
    with zipfile.ZipFile(zip_buffer, 'w', zipfile.ZIP_DEFLATED) as zf:
        for driver in drivers:
            driver_name = f"{driver.get('full_name', 'Unknown')}_{driver.get('surname', '')}"
            driver_name = driver_name.replace(" ", "_").replace("/", "_")
            docs = driver.get("verification_docs") or {}
            
            doc_map = {
                "license": "License",
                "roadworthy": "Roadworthy",
                "police_clearance": "Police_Clearance",
                "id_doc": "ID_Document",
                "profile_photo": "Profile_Photo",
                "vehicle_photo": "Vehicle_Photo"
            }
            
            for key, label in doc_map.items():
                doc_data = docs.get(key, "")
                if doc_data and isinstance(doc_data, str) and doc_data.startswith("data:"):
                    try:
                        header, b64_data = doc_data.split(",", 1)
                        ext = "jpg"
                        if "png" in header:
                            ext = "png"
                        elif "pdf" in header:
                            ext = "pdf"
                        file_bytes = base64.b64decode(b64_data)
                        file_path = f"{driver_name}/{label}.{ext}"
                        zf.writestr(file_path, file_bytes)
                    except Exception:
                        pass
    
    zip_buffer.seek(0)
    
    return StreamingResponse(
        zip_buffer,
        media_type="application/zip",
        headers={"Content-Disposition": "attachment; filename=pending_drivers_documents.zip"}
    )


@router.get("/admin/drivers/{driver_id}/download-docs")
async def admin_download_driver_docs(driver_id: str, token: Optional[str] = None):
    """Download all verification documents for ONE driver as a ZIP file.
    Uses a query-string token so the link can be opened in the browser directly.
    """
    if not token:
        raise HTTPException(status_code=401, detail="Token required")
    payload = None
    for secret in _iter_jwt_verification_secrets():
        try:
            payload = jwt.decode(token, secret, algorithms=[JWT_ALGORITHM])
            break
        except jwt.ExpiredSignatureError:
            raise HTTPException(status_code=401, detail="Token expired")
        except jwt.InvalidTokenError:
            continue
    if payload is None:
        raise HTTPException(status_code=401, detail="Invalid token")
    if payload.get("user_type") != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")

    try:
        driver = await db.drivers.find_one({"_id": ObjectId(driver_id)})
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid driver id")
    if not driver:
        raise HTTPException(status_code=404, detail="Driver not found")

    docs = driver.get("verification_docs", {}) or {}
    doc_map = {
        "license": "License",
        "roadworthy": "Roadworthy",
        "police_clearance": "Police_Clearance",
        "id_doc": "ID_Document",
        "profile_photo": "Profile_Photo",
        "vehicle_photo": "Vehicle_Photo",
    }
    has_any = any(
        isinstance(docs.get(k), str) and docs.get(k, "").startswith("data:")
        for k in doc_map.keys()
    )
    if not has_any:
        raise HTTPException(status_code=404, detail="No documents uploaded for this driver")

    driver_name = f"{driver.get('full_name', 'Unknown')}_{driver.get('surname', '')}"
    driver_name = driver_name.replace(" ", "_").replace("/", "_")

    zip_buffer = io.BytesIO()
    with zipfile.ZipFile(zip_buffer, 'w', zipfile.ZIP_DEFLATED) as zf:
        for key, label in doc_map.items():
            doc_data = docs.get(key, "")
            if doc_data and isinstance(doc_data, str) and doc_data.startswith("data:"):
                try:
                    header, b64_data = doc_data.split(",", 1)
                    ext = "jpg"
                    if "png" in header:
                        ext = "png"
                    elif "pdf" in header:
                        ext = "pdf"
                    file_bytes = base64.b64decode(b64_data)
                    zf.writestr(f"{label}.{ext}", file_bytes)
                except Exception:
                    pass
    zip_buffer.seek(0)
    return StreamingResponse(
        zip_buffer,
        media_type="application/zip",
        headers={
            "Content-Disposition": f'attachment; filename="{driver_name}_documents.zip"'
        },
    )


@router.get("/admin/drivers/{driver_id}/details")
async def admin_get_driver_details(driver_id: str, current_user: dict = Depends(get_current_user)):
    """Get full driver details including docs and banking info."""
    if current_user["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    
    driver = await db.drivers.find_one({"_id": ObjectId(driver_id)})
    if not driver:
        raise HTTPException(status_code=404, detail="Driver not found")
    
    return serialize_doc(driver)


@router.post("/admin/drivers/{driver_id}/approve")
async def admin_approve_driver(driver_id: str, current_user: dict = Depends(get_current_user)):
    if current_user["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    
    await db.drivers.update_one(
        {"_id": ObjectId(driver_id)},
        {"$set": {"is_verified": True, "verification_status": "approved", "verified_at": datetime.utcnow()}}
    )
    
    notification = {
        "id": str(uuid.uuid4()),
        "type": "verification_approved",
        "message": "Congratulations! Your account has been verified. You can now receive jobs.",
        "created_at": datetime.utcnow().isoformat(),
        "read": False
    }
    await db.drivers.update_one(
        {"_id": ObjectId(driver_id)},
        {"$push": {"notifications": notification}}
    )
    
    # Send email to approved driver
    driver = await db.drivers.find_one({"_id": ObjectId(driver_id)})
    if driver:
        approval_body = f"""
            <p>Hi {driver.get('full_name', '')},</p>
            <p>Congratulations! Your driver account has been verified and approved.</p>
            <p>You can now browse available jobs in your area and start submitting quotes.</p>
            <p>Start earning today!</p>
        """
        asyncio.create_task(send_email(
            driver['email'],
            "Your Driver Account is Approved!",
            email_template("Account Verified!", approval_body)
        ))
    
    return {"message": "Driver approved successfully"}

@router.post("/admin/drivers/{driver_id}/decline")
async def admin_decline_driver(
    driver_id: str,
    body: Optional[DeclineDriverBody] = None,
    current_user: dict = Depends(get_current_user),
):
    if current_user["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")

    default_reason = (
        "You were declined due to verification documents and information not "
        "matching. Please re-upload documents that match the information you "
        "provided."
    )
    reason = (body.reason if (body and body.reason) else "").strip() or default_reason

    await db.drivers.update_one(
        {"_id": ObjectId(driver_id)},
        {"$set": {
            "verification_status": "declined",
            "decline_reason": reason,
            "declined_at": datetime.utcnow(),
        }},
    )

    # In-app notification so the driver sees the reason next time they open the app
    driver = await db.drivers.find_one({"_id": ObjectId(driver_id)})
    if driver:
        notif = {
            "id": str(uuid.uuid4()),
            "type": "verification_declined",
            "title": "Verification Declined",
            "message": reason,
            "created_at": datetime.utcnow(),
            "read": False,
        }
        await db.drivers.update_one(
        {"_id": ObjectId(driver_id)},
            {"$push": {"notifications": {"$each": [notif], "$position": 0}}},
        )

        # Email with the same reason
        decline_body = f"""
            <p>Hi {driver.get('full_name', '')},</p>
            <p>{reason}</p>
            <p>You can update your documents from your profile and resubmit for review.</p>
            <p>If you have any questions, please contact our support team.</p>
        """
        asyncio.create_task(send_email(
            driver['email'],
            "Driver Verification Update",
            email_template("Verification Not Approved", decline_body)
        ))

    return {"message": "Driver declined", "reason": reason}

@router.post("/admin/drivers/{driver_id}/block")
async def admin_block_driver(driver_id: str, current_user: dict = Depends(get_current_user)):
    if current_user["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    
    blocked_until = datetime.utcnow() + timedelta(days=30)
    
    await db.drivers.update_one(
        {"_id": ObjectId(driver_id)},
        {"$set": {"is_blocked": True, "blocked_until": blocked_until}}
    )
    
    notification = {
        "id": str(uuid.uuid4()),
        "type": "account_blocked",
        "message": f"Your account has been blocked until {blocked_until.strftime('%Y-%m-%d')}",
        "created_at": datetime.utcnow().isoformat(),
        "read": False
    }
    await db.drivers.update_one(
        {"_id": ObjectId(driver_id)},
        {"$push": {"notifications": notification}}
    )
    
    return {"message": "Driver blocked for 30 days"}

@router.post("/admin/drivers/{driver_id}/unblock")
async def admin_unblock_driver(driver_id: str, current_user: dict = Depends(get_current_user)):
    if current_user["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    
    await db.drivers.update_one(
        {"_id": ObjectId(driver_id)},
        {"$set": {"is_blocked": False, "blocked_until": None}}
    )
    
    return {"message": "Driver unblocked"}

@router.delete("/admin/drivers/{driver_id}")
async def admin_remove_driver(driver_id: str, current_user: dict = Depends(get_current_user)):
    if current_user["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    
    await db.drivers.delete_one({"_id": ObjectId(driver_id)})
    return {"message": "Driver removed"}

@router.get("/admin/drivers/blocked")
async def admin_get_blocked_drivers(current_user: dict = Depends(get_current_user)):
    if current_user["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    
    drivers = await db.drivers.find({
        "is_blocked": True
    }).to_list(1000)
    
    return [serialize_doc(d) for d in drivers]

@router.get("/admin/withdrawals")
async def admin_get_withdrawals(current_user: dict = Depends(get_current_user)):
    if current_user["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    
    withdrawals = await db.withdrawals.find().sort("created_at", -1).to_list(1000)
    return [serialize_doc(w) for w in withdrawals]

@router.post("/admin/withdrawals/{withdrawal_id}/approve")
async def admin_approve_withdrawal(withdrawal_id: str, current_user: dict = Depends(get_current_user)):
    if current_user["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    
    withdrawal = await db.withdrawals.find_one({"_id": ObjectId(withdrawal_id)})
    if not withdrawal:
        raise HTTPException(status_code=404, detail="Withdrawal not found")
    
    await db.withdrawals.update_one(
        {"_id": ObjectId(withdrawal_id)},
        {"$set": {"status": "approved", "approved_at": datetime.utcnow()}}
    )
    
    # Notify driver
    currency_symbol = withdrawal.get("currency_symbol", "$")
    notification = {
        "id": str(uuid.uuid4()),
        "type": "withdrawal_approved",
        "message": f"Your withdrawal of {currency_symbol}{withdrawal['amount']:.2f} has been approved",
        "created_at": datetime.utcnow().isoformat(),
        "read": False
    }
    await db.drivers.update_one(
        {"_id": ObjectId(withdrawal["driver_id"])},
        {"$push": {"notifications": notification}}
    )
    
    # Update withdrawal transaction status to approved
    await db.transactions.update_many(
        {
            "driver_id": withdrawal["driver_id"],
            "type": "withdrawal",
            "amount": withdrawal["amount"],
            "status": "pending"
        },
        {"$set": {"status": "approved", "description": f"Withdrawal approved - {currency_symbol}{withdrawal['amount']:.2f}"}}
    )
    
    return {"message": "Withdrawal approved"}

@router.get("/admin/refunds")
async def admin_get_refunds(current_user: dict = Depends(get_current_user)):
    if current_user["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    
    refunds = await db.refunds.find().sort("created_at", -1).to_list(1000)
    
    # Auto-hide refunds the admin has marked as processed (status="refunded")
    # 3 days after `processed_at`. The records stay in the DB for audit, just
    # don't clutter the dashboard. Informational "credited" entries also age
    # out 3 days after creation since no further action is required.
    cutoff_processed = datetime.utcnow() - timedelta(days=3)
    
    out = []
    for r in refunds:
        # Drop aged-out processed records
        if r.get("status") == "refunded":
            processed_at = r.get("processed_at") or r.get("created_at")
            if isinstance(processed_at, datetime) and processed_at < cutoff_processed:
                continue
        # Drop aged-out informational (auto-credited) records
        if r.get("status") == "credited":
            created_at = r.get("created_at")
            if isinstance(created_at, datetime) and created_at < cutoff_processed:
                continue

        data = serialize_doc(r)
        # Backfill `source` on legacy records that pre-date the tagged refund
        # work so the admin UI always has something sensible to render.
        if not data.get("source"):
            if data.get("type") == "wallet_refund":
                data["source"] = "wallet_cashout"
            else:
                data["source"] = "job_refund"

        # ZAR equivalent for non-ZAR refunds — admins always see the canonical
        # billing currency alongside the local amount so reconciliation is
        # straightforward.
        cur = (data.get("currency") or "ZAR").upper()
        if cur and cur != "ZAR":
            try:
                amt = float(data.get("amount") or 0)
                data["amount_zar"] = await convert_to_zar(amt, cur)
            except Exception:
                data["amount_zar"] = None
        out.append(data)
    return out

@router.post("/admin/refunds/{refund_id}/process")
async def admin_process_refund(refund_id: str, current_user: dict = Depends(get_current_user)):
    if current_user["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    
    refund = await db.refunds.find_one({"_id": ObjectId(refund_id)})
    if not refund:
        raise HTTPException(status_code=404, detail="Refund not found")
    
    await db.refunds.update_one(
        {"_id": ObjectId(refund_id)},
        {"$set": {"status": "refunded", "processed_at": datetime.utcnow()}}
    )
    
    # Notify user
    notification = {
        "id": str(uuid.uuid4()),
        "type": "refund_processed",
        "message": f"Your refund of {refund['amount']} has been processed",
        "created_at": datetime.utcnow().isoformat(),
        "read": False
    }
    await db.users.update_one(
        {"_id": ObjectId(refund["user_id"])},
        {"$push": {"notifications": notification}}
    )
    
    return {"message": "Refund processed"}

@router.get("/admin/accepted-quotes")
async def admin_get_accepted_quotes(current_user: dict = Depends(get_current_user)):
    if current_user["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    
    quotes = await db.quotes.find({"status": {"$in": ["accepted", "paid", "completed"]}}).sort("created_at", -1).to_list(1000)
    
    result = []
    for quote in quotes:
        quote_data = serialize_doc(quote)
        job = await db.jobs.find_one({"_id": ObjectId(quote["job_id"])})
        if job:
            quote_data["job"] = serialize_doc(job)
            quote_data["payment_status"] = job.get("payment_status", "pending")

            # ZAR equivalents for the driver-currency figures. Prefer the
            # canonical `amount_zar` snapshot stored at quote creation; fall
            # back to live conversion for legacy quotes that pre-date that
            # field.
            driver_currency = quote.get("driver_currency", "ZAR")
            amount = float(quote.get("amount") or 0)
            amount_zar = quote.get("amount_zar")
            if not isinstance(amount_zar, (int, float)) or amount_zar <= 0:
                amount_zar = await convert_to_zar(amount, driver_currency)
            commission_zar = float(amount_zar) * APP_COMMISSION_RATE
            driver_earnings_zar = float(amount_zar) - commission_zar
            quote_data["amount_zar"] = float(amount_zar)
            quote_data["commission_zar"] = commission_zar
            quote_data["driver_earnings_zar"] = driver_earnings_zar

            # Attach the user's local-currency-paid snapshot from platform_revenue
            rev = await db.platform_revenue.find_one(
                {"quote_id": str(quote["_id"])},
                sort=[("created_at", -1)],
            )
            if rev:
                quote_data["paid_amount_local"] = rev.get("paid_amount_local")
                quote_data["paid_amount_zar"] = rev.get("paid_amount_zar")
                quote_data["user_currency"] = rev.get("user_currency")
                quote_data["user_currency_symbol"] = rev.get("user_currency_symbol")
                quote_data["user_country"] = rev.get("user_country")
            else:
                # Fallback for legacy data: derive from job's currency snapshot
                quote_data["user_currency"] = job.get("currency", "ZAR")
                quote_data["user_currency_symbol"] = job.get("currency_symbol", "R")
                quote_data["user_country"] = job.get("country")
        result.append(quote_data)
    
    return result

@router.get("/admin/late-reports")
async def admin_get_late_reports(current_user: dict = Depends(get_current_user)):
    if current_user["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    
    reports = await db.late_reports.find().sort("created_at", -1).to_list(1000)
    return [serialize_doc(r) for r in reports]

@router.get("/admin/late-report-offenders")
async def admin_late_report_offenders(current_user: dict = Depends(get_current_user)):
    """Get drivers with 3+ late reports in the current month."""
    if current_user["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    
    # Current month window
    now = datetime.utcnow()
    month_start = datetime(now.year, now.month, 1)
    
    # Aggregate late reports by driver for this month
    pipeline = [
        {"$match": {"created_at": {"$gte": month_start}}},
        {"$group": {
            "_id": "$driver_id",
            "count": {"$sum": 1},
            "driver_name": {"$first": "$driver_name"},
            "reports": {"$push": {
                "job_id": "$job_id",
                "user_name": "$user_name",
                "pickup_date": "$pickup_date",
                "created_at": "$created_at"
            }}
        }},
        {"$match": {"count": {"$gte": 3}}},
        {"$sort": {"count": -1}}
    ]
    
    offenders = await db.late_reports.aggregate(pipeline).to_list(100)
    
    result = []
    for o in offenders:
        driver = await db.drivers.find_one({"_id": ObjectId(o["_id"])})
        is_blocked = driver.get("is_blocked", False) if driver else False
        block_reason = driver.get("block_reason", "") if driver else ""
        result.append({
            "driver_id": o["_id"],
            "driver_name": o["driver_name"],
            "report_count": o["count"],
            "phone": driver.get("phone", "") if driver else "",
            "email": driver.get("email", "") if driver else "",
            "is_blocked": is_blocked,
            "block_reason": block_reason,
            "reports": [{
                "job_id": r["job_id"],
                "user_name": r["user_name"],
                "pickup_date": r.get("pickup_date", ""),
                "created_at": r["created_at"].isoformat() if isinstance(r["created_at"], datetime) else str(r["created_at"])
            } for r in o["reports"]]
        })
    
    return result

@router.post("/admin/drivers/{driver_id}/block-late")
async def admin_block_driver_late(driver_id: str, current_user: dict = Depends(get_current_user)):
    """Block a driver for 2 weeks due to multiple late reports."""
    if current_user["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    
    driver = await db.drivers.find_one({"_id": ObjectId(driver_id)})
    if not driver:
        raise HTTPException(status_code=404, detail="Driver not found")
    
    if driver.get("is_blocked"):
        raise HTTPException(status_code=400, detail="Driver is already blocked")
    
    blocked_until = datetime.utcnow() + timedelta(weeks=2)
    
    await db.drivers.update_one(
        {"_id": ObjectId(driver_id)},
        {"$set": {
            "is_blocked": True,
            "blocked_until": blocked_until,
            "block_reason": "late_reports"
        }}
    )
    
    notification = {
        "id": str(uuid.uuid4()),
        "type": "account_blocked",
        "message": "You have been blocked for two weeks due to multiple reports late on jobs. You will be unblocked after 2 weeks to receive jobs again.",
        "created_at": datetime.utcnow().isoformat(),
        "read": False
    }
    await db.drivers.update_one(
        {"_id": ObjectId(driver_id)},
        {"$push": {"notifications": notification}}
    )
    
    return {"message": f"Driver blocked for 2 weeks until {blocked_until.strftime('%Y-%m-%d %H:%M')}"}

@router.get("/admin/late-blocked-drivers")
async def admin_late_blocked_drivers(current_user: dict = Depends(get_current_user)):
    """Get drivers currently blocked due to late reports."""
    if current_user["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    
    blocked_drivers = await db.drivers.find({
        "is_blocked": True,
        "block_reason": "late_reports"
    }).to_list(100)
    
    result = []
    for d in blocked_drivers:
        # Count total late reports for this driver
        report_count = await db.late_reports.count_documents({"driver_id": str(d["_id"])})
        
        result.append({
            "driver_id": str(d["_id"]),
            "driver_name": f"{d.get('full_name', '')} {d.get('surname', '')}".strip(),
            "email": d.get("email", ""),
            "phone": d.get("phone", ""),
            "blocked_until": d.get("blocked_until").isoformat() if isinstance(d.get("blocked_until"), datetime) else str(d.get("blocked_until", "")),
            "report_count": report_count,
        })
    
    return result



@router.get("/admin/suggestions")
async def admin_get_suggestions(current_user: dict = Depends(get_current_user)):
    if current_user["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    
    suggestions = await db.suggestions.find().sort("created_at", -1).to_list(1000)
    return [serialize_doc(s) for s in suggestions]

@router.post("/admin/suggestions/{suggestion_id}/respond")
async def admin_respond_suggestion(suggestion_id: str, response: str, current_user: dict = Depends(get_current_user)):
    if current_user["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    
    suggestion = await db.suggestions.find_one({"_id": ObjectId(suggestion_id)})
    if not suggestion:
        raise HTTPException(status_code=404, detail="Suggestion not found")
    
    await db.suggestions.update_one(
        {"_id": ObjectId(suggestion_id)},
        {"$set": {"admin_response": response, "status": "responded", "responded_at": datetime.utcnow()}}
    )
    
    # Notify user
    notification = {
        "id": str(uuid.uuid4()),
        "type": "suggestion_response",
        "message": f"Admin responded to your {suggestion['suggestion_type']}: {response[:50]}...",
        "created_at": datetime.utcnow().isoformat(),
        "read": False
    }
    _sug_col = db.drivers if suggestion.get("user_type") == "driver" else db.users
    await _sug_col.update_one(
        {"_id": ObjectId(suggestion["user_id"])},
        {"$push": {"notifications": notification}}
    )
    
    return {"message": "Response sent"}

@router.get("/admin/admins")
async def admin_get_admins(current_user: dict = Depends(get_current_user)):
    if current_user["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    
    admins = await db.admins.find().to_list(100)
    return [{"id": str(a["_id"]), "email": a["email"], "role": a["role"]} for a in admins]

@router.post("/admin/admins")
async def admin_create_admin(data: AdminCreate, current_user: dict = Depends(get_current_user)):
    if current_user["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    
    existing = await db.admins.find_one({"email": data.email})
    if existing:
        raise HTTPException(status_code=400, detail="Admin already exists")
    
    admin_doc = {
        "email": data.email,
        "password": get_password_hash(data.password),
        "role": data.role,
        "created_at": datetime.utcnow()
    }
    
    await db.admins.insert_one(admin_doc)
    return {"message": "Admin created successfully"}

@router.put("/admin/admins/{admin_id}")
async def admin_update_admin(admin_id: str, role: str, current_user: dict = Depends(get_current_user)):
    if current_user["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    
    await db.admins.update_one(
        {"_id": ObjectId(admin_id)},
        {"$set": {"role": role}}
    )
    return {"message": "Admin updated successfully"}

@router.delete("/admin/admins/{admin_id}")
async def admin_delete_admin(admin_id: str, current_user: dict = Depends(get_current_user)):
    if current_user["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    
    await db.admins.delete_one({"_id": ObjectId(admin_id)})
    return {"message": "Admin deleted"}
