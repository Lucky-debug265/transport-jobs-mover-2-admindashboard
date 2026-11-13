"""Wallet + Paystack payment endpoints and webhook.

Extracted from the server.py monolith; paths unchanged (prefix /api)."""
from routers.common import *  # noqa: F401,F403
from routers.jobs import _recalculate_driver_pending_balance

router = APIRouter(prefix="/api")

@router.post("/payment/wallet")
async def pay_with_wallet(job_id: str, current_user: dict = Depends(get_current_user)):
    """Pay for a job using wallet credits instead of Paystack."""
    if current_user["user_type"] != "user":
        raise HTTPException(status_code=403, detail="Only users can pay")
    
    job = await db.jobs.find_one({"_id": ObjectId(job_id)})
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    
    if job["user_id"] != current_user["user_id"]:
        raise HTTPException(status_code=403, detail="Not authorized")
    
    if not job.get("accepted_quote_id"):
        raise HTTPException(status_code=400, detail="No quote accepted yet")
    
    if job.get("payment_status") == "paid":
        raise HTTPException(status_code=400, detail="Job is already paid")
    
    quote = await db.quotes.find_one({"_id": ObjectId(job["accepted_quote_id"])})
    if not quote:
        raise HTTPException(status_code=404, detail="Quote not found")
    
    user = await _user_col(current_user["user_type"]).find_one({"_id": ObjectId(current_user["user_id"])})
    user_credits = user.get("credits", 0)
    quote_amount = quote["amount"]
    currency_symbol = user.get("currency_symbol", "$")
    
    if user_credits < quote_amount:
        raise HTTPException(
            status_code=400, 
            detail=f"Insufficient wallet credits. You have {currency_symbol}{user_credits:.2f} but need {currency_symbol}{quote_amount:.2f}"
        )
    
    # 1. Deduct credits from user
    await _user_col(current_user["user_type"]).update_one(
        {"_id": ObjectId(current_user["user_id"])},
        {"$inc": {"credits": -quote_amount}}
    )
    
    # 2. Update job status to paid
    await db.jobs.update_one(
        {"_id": ObjectId(job_id)},
        {"$set": {
            "status": "paid",
            "payment_status": "paid",
            "payment_method": "wallet",
            "paid_at": datetime.utcnow()
        }}
    )
    
    # 3. Update quote status
    await db.quotes.update_one(
        {"_id": quote["_id"]},
        {"$set": {"status": "paid", "paid_at": datetime.utcnow()}}
    )
    
    # 4. Calculate commission; recompute driver pending from in-flight quotes
    # Use stored commission from quote (already calculated at correct rate for item_type)
    commission = quote.get("commission", quote_amount * get_commission_rate(job.get("item_type")))
    driver_amount = quote.get("driver_earnings", quote_amount - commission)
    
    await _recalculate_driver_pending_balance(quote["driver_id"])
    
    # 5. Add platform revenue (snapshot user country/currency + local price paid)
    payer = await _user_col(current_user["user_type"]).find_one({"_id": ObjectId(current_user["user_id"])})
    user_currency = (payer or {}).get("currency", "ZAR")
    user_country = (payer or {}).get("country", "South Africa")
    paid_local = await convert_from_zar(quote_amount, user_currency)
    await db.platform_revenue.insert_one({
        "job_id": str(job["_id"]),
        "quote_id": str(quote["_id"]),
        "commission": commission,
        "payment_method": "wallet",
        "paid_amount_zar": quote_amount,
        "paid_amount_local": paid_local,
        "user_currency": user_currency,
        "user_currency_symbol": (payer or {}).get("currency_symbol", "R"),
        "user_country": user_country,
        "user_id": current_user["user_id"],
        "created_at": datetime.utcnow()
    })
    
    # 6. Add transaction record for driver
    await db.transactions.insert_one({
        "driver_id": quote["driver_id"],
        "job_id": job_id,
        "type": "earning",
        "amount": driver_amount,
        "description": f"Payment for job #{job_id[:8]} (wallet)",
        "created_at": datetime.utcnow()
    })
    
    # 7. Notify driver
    driver_notification = {
        "id": str(uuid.uuid4()),
        "type": "payment_received",
        "message": f"Payment confirmed! {currency_symbol}{driver_amount:.2f} added to pending balance (wallet payment)",
        "job_id": job_id,
        "created_at": datetime.utcnow().isoformat(),
        "read": False
    }
    await db.drivers.update_one(
            {"_id": ObjectId(quote["driver_id"])},
        {"$push": {"notifications": driver_notification}}
    )
    
    # 8. Notify user
    user_notification = {
        "id": str(uuid.uuid4()),
        "type": "wallet_payment",
        "message": f"Paid {currency_symbol}{quote_amount:.2f} from wallet for your move",
        "job_id": job_id,
        "created_at": datetime.utcnow().isoformat(),
        "read": False
    }
    await _user_col(current_user["user_type"]).update_one(
        {"_id": ObjectId(current_user["user_id"])},
        {"$push": {"notifications": user_notification}}
    )
    
    return {
        "status": "success",
        "message": f"Paid {currency_symbol}{quote_amount:.2f} from wallet",
        "remaining_credits": user_credits - quote_amount
    }

# ============== PAYMENT ENDPOINTS ==============
@router.post("/payment/initialize")
async def initialize_payment(job_id: str, current_user: dict = Depends(get_current_user)):
    job = await db.jobs.find_one({"_id": ObjectId(job_id)})
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    
    if job["user_id"] != current_user["user_id"]:
        raise HTTPException(status_code=403, detail="Not authorized")
    
    if not job.get("accepted_quote_id"):
        raise HTTPException(status_code=400, detail="No quote accepted yet")
    
    quote = await db.quotes.find_one({"_id": ObjectId(job["accepted_quote_id"])})
    if not quote:
        raise HTTPException(status_code=404, detail="Quote not found")
    
    user = await _user_col(current_user["user_type"]).find_one({"_id": ObjectId(current_user["user_id"])})
    
    # IMPORTANT: Paystack merchant is registered in ZAR. We ALWAYS charge in
    # ZAR regardless of where the driver/user is. Use the canonical
    # `amount_zar` snapshot (taken at quote creation) when present; otherwise
    # convert the legacy amount from the driver's currency to ZAR at call time.
    driver_currency = quote.get("driver_currency", "ZAR")
    zar_amount = quote.get("amount_zar")
    if not zar_amount or zar_amount <= 0:
        zar_amount = await convert_to_zar(quote["amount"], driver_currency)
    zar_amount = round(float(zar_amount), 2)
    amount_smallest = int(round(zar_amount * 100))  # cents (ZAR has 2 decimals)
    reference = f"mover_{job_id}_{uuid.uuid4().hex[:8]}"
    logger.info(
        f"Paystack init → currency=ZAR amount_cents={amount_smallest} (R{zar_amount:.2f}) "
        f"driver_currency={driver_currency} driver_amount={quote['amount']} user_id={current_user['user_id']}"
    )
    
    # Build callback URL that will redirect back to the app after payment
    callback_url = f"/api/payment/callback?reference={reference}&job_id={job_id}"
    
    async with httpx.AsyncClient() as client:
        response = await client.post(
            "https://api.paystack.co/transaction/initialize",
            headers={
                "Authorization": f"Bearer {PAYSTACK_SECRET_KEY}",
                "Content-Type": "application/json"
            },
            json={
                "email": user["email"],
                "amount": amount_smallest,
                "reference": reference,
                "currency": "ZAR",  # hardcoded — merchant is ZAR-only
                "callback_url": callback_url,
                "metadata": {
                    "job_id": job_id,
                    "user_id": current_user["user_id"],
                    "quote_id": str(quote["_id"]),
                    "user_currency": user.get("currency", "ZAR"),
                    "user_country": user.get("country", ""),
                    "zar_amount": zar_amount,
                    "driver_currency": driver_currency,
                    "driver_amount": quote["amount"],
                }
            }
        )
        result = response.json()
    
    if result.get("status"):
        # Save payment reference
        await db.jobs.update_one(
            {"_id": ObjectId(job_id)},
            {"$set": {"payment_reference": reference}}
        )
        
        return {
            "authorization_url": result["data"]["authorization_url"],
            "reference": result["data"]["reference"],
            "access_code": result["data"]["access_code"]
        }
    
    raise HTTPException(status_code=400, detail=result.get("message", "Payment initialization failed"))

@router.get("/payment/verify/{reference}")
async def verify_payment(reference: str, current_user: dict = Depends(get_current_user)):
    async with httpx.AsyncClient() as client:
        response = await client.get(
            f"https://api.paystack.co/transaction/verify/{reference}",
            headers={"Authorization": f"Bearer {PAYSTACK_SECRET_KEY}"}
        )
        result = response.json()
    
    if result.get("status") and result["data"]["status"] == "success":
        # Get job by reference
        job = await db.jobs.find_one({"payment_reference": reference})
        if job:
            # Update job status
            await db.jobs.update_one(
                {"_id": job["_id"]},
                {"$set": {"status": "paid", "payment_status": "paid", "paid_at": datetime.utcnow()}}
            )
            
            # Update quote status and add to driver pending balance
            quote = await db.quotes.find_one({"_id": ObjectId(job["accepted_quote_id"])})
            if quote:
                # Use stored commission from quote (already calculated at correct rate)
                commission = quote.get("commission", quote["amount"] * get_commission_rate(job.get("item_type")))
                driver_amount = quote.get("driver_earnings", quote["amount"] - commission)
                
                await db.quotes.update_one(
                    {"_id": quote["_id"]},
                    {"$set": {"status": "paid", "paid_at": datetime.utcnow()}}
                )
                
                # Recompute driver pending from in-flight quotes (source of truth)
                await _recalculate_driver_pending_balance(quote["driver_id"])
                
                # Add platform revenue (snapshot user country/currency)
                payer = await db.users.find_one({"_id": ObjectId(job["user_id"])})
                user_currency = (payer or {}).get("currency", "ZAR")
                paid_local = await convert_from_zar(quote["amount"], user_currency)
                await db.platform_revenue.insert_one({
                    "job_id": str(job["_id"]),
                    "quote_id": str(quote["_id"]),
                    "commission": commission,
                    "payment_method": "paystack",
                    "paid_amount_zar": quote["amount"],
                    "paid_amount_local": paid_local,
                    "user_currency": user_currency,
                    "user_currency_symbol": (payer or {}).get("currency_symbol", "R"),
                    "user_country": (payer or {}).get("country", "South Africa"),
                    "user_id": job["user_id"],
                    "created_at": datetime.utcnow()
                })
                
                # Notify driver
                notification = {
                    "id": str(uuid.uuid4()),
                    "type": "payment_received",
                    "message": f"Payment confirmed! {job.get('currency_symbol', '$')}{driver_amount:.2f} added to pending balance",
                    "job_id": str(job["_id"]),
                    "created_at": datetime.utcnow().isoformat(),
                    "read": False
                }
                await db.drivers.update_one(
            {"_id": ObjectId(quote["driver_id"])},
                    {"$push": {"notifications": notification}}
                )
            
            # Notify user
            user_notification = {
                "id": str(uuid.uuid4()),
                "type": "payment_success",
                "message": "Payment is successful and is kept in the app until the job is marked as completed",
                "job_id": str(job["_id"]),
                "created_at": datetime.utcnow().isoformat(),
                "read": False
            }
            await db.users.update_one(
                {"_id": ObjectId(job["user_id"])},
                {"$push": {"notifications": user_notification}}
            )
        
        return {"status": "success", "message": "Payment verified successfully"}
    
    return {"status": "failed", "message": "Payment verification failed"}

@router.get("/payment/callback", response_class=HTMLResponse)
async def payment_callback(reference: str = "", job_id: str = ""):
    """Paystack redirects here after payment. Shows a success page and auto-closes."""
    return f"""
    <!DOCTYPE html>
    <html>
    <head>
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>Payment Successful - Mover</title>
        <style>
            * {{ margin: 0; padding: 0; box-sizing: border-box; }}
            body {{ 
                font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
                background: #F9FAFB;
                display: flex;
                align-items: center;
                justify-content: center;
                min-height: 100vh;
                padding: 20px;
            }}
            .container {{
                background: white;
                border-radius: 20px;
                padding: 40px 32px;
                max-width: 400px;
                width: 100%;
                text-align: center;
                box-shadow: 0 4px 24px rgba(0,0,0,0.08);
            }}
            .success-icon {{
                width: 80px;
                height: 80px;
                border-radius: 50%;
                background: #16A34A;
                display: flex;
                align-items: center;
                justify-content: center;
                margin: 0 auto 24px;
            }}
            .success-icon svg {{ width: 40px; height: 40px; }}
            h1 {{
                color: #16A34A;
                font-size: 24px;
                margin-bottom: 12px;
            }}
            p {{
                color: #6B7280;
                font-size: 15px;
                line-height: 1.5;
                margin-bottom: 24px;
            }}
            .btn {{
                display: inline-block;
                background: #16A34A;
                color: white;
                padding: 14px 32px;
                border-radius: 12px;
                text-decoration: none;
                font-weight: 600;
                font-size: 16px;
                cursor: pointer;
                border: none;
            }}
            .ref {{ color: #9CA3AF; font-size: 12px; margin-top: 16px; }}
        </style>
    </head>
    <body>
        <div class="container">
            <div class="success-icon">
                <svg viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
                    <polyline points="20 6 9 17 4 12"></polyline>
                </svg>
            </div>
            <h1>Payment Successful!</h1>
            <p>Your payment has been confirmed. You can now return to the Mover app to chat with your driver and track your job.</p>
            <button class="btn" onclick="window.close(); setTimeout(function(){{ window.location.href='/'; }}, 500);">Return to App</button>
            <p class="ref">Reference: {reference}</p>
        </div>
        <script>
            // Try to close the browser window after a short delay (works for in-app browsers)
            setTimeout(function() {{
                try {{ window.close(); }} catch(e) {{}}
            }}, 5000);
        </script>
    </body>
    </html>
    """

@router.post("/payment/webhook")
async def paystack_webhook(request: Request):
    signature = request.headers.get("x-paystack-signature", "")
    body = await request.body()
    
    computed_signature = hmac.new(
        PAYSTACK_SECRET_KEY.encode('utf-8'),
        body,
        hashlib.sha512
    ).hexdigest()
    
    if not hmac.compare_digest(computed_signature, signature):
        raise HTTPException(status_code=401, detail="Invalid signature")
    
    event = await request.json()
    
    if event.get("event") == "charge.success":
        reference = event["data"]["reference"]
        # Process the same way as verify
        job = await db.jobs.find_one({"payment_reference": reference})
        if job and job.get("payment_status") != "paid":
            await db.jobs.update_one(
                {"_id": job["_id"]},
                {"$set": {"status": "paid", "payment_status": "paid", "paid_at": datetime.utcnow()}}
            )
    
    return {"status": "ok"}

# ============== CHAT ENDPOINTS ==============
