"""Driver quotes: create, update, accept.

Extracted from the server.py monolith; paths unchanged (prefix /api)."""
from routers.common import *  # noqa: F401,F403

router = APIRouter(prefix="/api")

@router.post("/quotes")
async def create_quote(data: QuoteCreate, current_user: dict = Depends(get_current_user)):
    if current_user["user_type"] != "driver":
        raise HTTPException(status_code=403, detail="Only drivers can create quotes")
    
    driver = await _user_col(current_user["user_type"]).find_one({"_id": ObjectId(current_user["user_id"])})
    if not driver.get("is_verified"):
        raise HTTPException(status_code=403, detail="Only verified drivers can create quotes")
    
    job = await db.jobs.find_one({"_id": ObjectId(data.job_id)})
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    
    if job.get("accepted_quote_id"):
        raise HTTPException(status_code=400, detail="This job already has an accepted quote")
    
    # Check if driver already submitted an active quote. Legacy cancelled or
    # rejected quotes shouldn't block re-quoting; the cancellation flow now
    # hard-deletes the quote, but this guard adds belt-and-braces protection.
    existing = await db.quotes.find_one({
        "job_id": data.job_id,
        "driver_id": current_user["user_id"],
        "status": {"$nin": ["cancelled", "rejected"]},
    })
    if existing:
        raise HTTPException(status_code=400, detail="You already submitted a quote for this job")
    
    commission = data.amount * get_commission_rate(job.get("item_type"))
    driver_earnings = data.amount - commission
    driver_currency = driver.get("currency", "ZAR")
    driver_currency_symbol = driver.get("currency_symbol", "R")
    amount_zar = await convert_to_zar(data.amount, driver_currency)
    
    quote_doc = {
        "job_id": data.job_id,
        "driver_id": current_user["user_id"],
        "driver_name": f"{driver['full_name']} {driver['surname']}",
        "amount": data.amount,
        "amount_zar": amount_zar,
        "driver_currency": driver_currency,
        "driver_currency_symbol": driver_currency_symbol,
        "commission": commission,
        "driver_earnings": driver_earnings,
        "message": data.message,
        "labour": (data.labour if isinstance(data.labour, int) and data.labour >= 0 else None),
        "status": "pending",
        "created_at": datetime.utcnow()
    }
    
    result = await db.quotes.insert_one(quote_doc)
    
    # Update job status
    await db.jobs.update_one(
        {"_id": ObjectId(data.job_id)},
        {"$set": {"status": "has_quote"}}
    )
    
    # Notify user
    user = await db.users.find_one({"_id": ObjectId(job["user_id"])})
    notification = {
        "id": str(uuid.uuid4()),
        "type": "quote_received",
        "message": f"New quote received: {job.get('currency_symbol', '$')}{data.amount} from {driver['full_name']}",
        "job_id": data.job_id,
        "created_at": datetime.utcnow().isoformat(),
        "read": False
    }
    await db.users.update_one(
        {"_id": ObjectId(job["user_id"])},
        {"$push": {"notifications": notification}}
    )
    
    # Send email notification for new quote
    if user:
        quote_email_body = f"""
            <p>Hi {user.get('full_name', '')},</p>
            <p>Great news! You've received a new quote for your job.</p>
            <p><strong>Quote Amount:</strong> {job.get('currency_symbol', '$')}{data.amount:.2f}</p>
            <p><strong>Driver:</strong> {driver['full_name']} {driver['surname']}</p>
            <p>Log in to review the quote and accept it to get moving!</p>
        """
        asyncio.create_task(send_email(
            user['email'],
            f"New Quote Received - {job.get('currency_symbol', '$')}{data.amount:.2f}",
            email_template("New Quote Received!", quote_email_body)
        ))
    
    quote_doc["id"] = str(result.inserted_id)
    rate_pct = int(get_commission_rate(job.get("item_type")) * 100)
    quote_doc["commission_notice"] = f"Note: {rate_pct}% app commission ({job.get('currency_symbol', '$')}{commission:.2f}) will be deducted from your earnings"
    
    return serialize_doc(quote_doc)

@router.put("/quotes/{quote_id}")
async def update_quote(quote_id: str, data: QuoteUpdate, current_user: dict = Depends(get_current_user)):
    quote = await db.quotes.find_one({"_id": ObjectId(quote_id)})
    if not quote:
        raise HTTPException(status_code=404, detail="Quote not found")
    
    if quote["driver_id"] != current_user["user_id"]:
        raise HTTPException(status_code=403, detail="Not authorized")
    
    if quote["status"] != "pending":
        raise HTTPException(status_code=400, detail="Can only modify pending quotes")
    
    # Look up job to determine correct commission rate (staff_transport = 20%, others = 8%)
    job_doc = await db.jobs.find_one({"_id": ObjectId(quote["job_id"])})
    commission = data.amount * get_commission_rate((job_doc or {}).get("item_type"))
    driver_earnings = data.amount - commission

    update_doc = {
        "amount": data.amount,
        "commission": commission,
        "driver_earnings": driver_earnings,
        "message": data.message,
        "updated_at": datetime.utcnow(),
    }
    # Only overwrite `labour` when the driver actively supplied a value on
    # this update. `None` should be treated as "no change" so drivers who
    # skip the field don't accidentally wipe a previously-entered value.
    if isinstance(data.labour, int) and data.labour >= 0:
        update_doc["labour"] = data.labour

    await db.quotes.update_one(
        {"_id": ObjectId(quote_id)},
        {"$set": update_doc},
    )
    
    return {"message": "Quote updated successfully"}

@router.post("/quotes/{quote_id}/accept")
async def accept_quote(quote_id: str, current_user: dict = Depends(get_current_user)):
    quote = await db.quotes.find_one({"_id": ObjectId(quote_id)})
    if not quote:
        raise HTTPException(status_code=404, detail="Quote not found")
    
    job = await db.jobs.find_one({"_id": ObjectId(quote["job_id"])})
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    
    if job["user_id"] != current_user["user_id"]:
        raise HTTPException(status_code=403, detail="Not authorized")
    
    if job.get("accepted_quote_id"):
        raise HTTPException(status_code=400, detail="A quote has already been accepted")
    
    # Update quote status
    await db.quotes.update_one(
        {"_id": ObjectId(quote_id)},
        {"$set": {"status": "accepted"}}
    )
    
    # Update job
    await db.jobs.update_one(
        {"_id": ObjectId(quote["job_id"])},
        {"$set": {
            "status": "driver_assigned",
            "accepted_quote_id": quote_id,
            "assigned_driver_id": quote["driver_id"]
        }}
    )
    
    # Notify driver
    notification = {
        "id": str(uuid.uuid4()),
        "type": "quote_accepted",
        "message": "Your quote has been accepted! Awaiting payment.",
        "job_id": quote["job_id"],
        "created_at": datetime.utcnow().isoformat(),
        "read": False
    }
    await db.drivers.update_one(
            {"_id": ObjectId(quote["driver_id"])},
        {"$push": {"notifications": notification}}
    )
    
    return {"message": "Quote accepted. Please proceed to payment."}


# ============== WALLET PAYMENT ENDPOINT ==============
