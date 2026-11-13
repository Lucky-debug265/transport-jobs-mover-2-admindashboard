"""Refund requests and suggestions.

Extracted from the server.py monolith; paths unchanged (prefix /api)."""
from routers.common import *  # noqa: F401,F403

router = APIRouter(prefix="/api")

@router.post("/refunds/request")
async def request_refund(data: RefundRequest, current_user: dict = Depends(get_current_user)):
    job = await db.jobs.find_one({"_id": ObjectId(data.job_id)})
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    
    if job["user_id"] != current_user["user_id"]:
        raise HTTPException(status_code=403, detail="Not authorized")
    
    if job.get("status") == "completed":
        raise HTTPException(status_code=400, detail="Cannot request refund for completed jobs")
    
    user = await _user_col(current_user["user_type"]).find_one({"_id": ObjectId(current_user["user_id"])})
    
    quote = await db.quotes.find_one({"job_id": data.job_id, "status": {"$in": ["accepted", "paid"]}})
    
    refund_doc = {
        "job_id": data.job_id,
        "user_id": current_user["user_id"],
        "user_name": f"{user['full_name']} {user['surname']}",
        "user_email": user["email"],
        "user_phone": user.get("phone", ""),
        "amount": quote["amount"] if quote else 0,
        "currency": job.get("currency", "USD"),
        "currency_symbol": job.get("currency_symbol", "$"),
        # `source` lets the admin tell at a glance whether a refund came from a
        # voluntary job-cancellation request, a wallet cash-out, a driver-side
        # cancellation, or a driver no-show. Values:
        #   "job_refund"        – user-initiated refund for a posted/cancelled job
        #   "wallet_cashout"    – user is cashing out wallet credits to bank
        #   "driver_cancelled"  – driver cancelled the job (mid-job or pre-start)
        #   "driver_no_show"    – user reported late driver and chose refund
        "source": "job_refund",
        "type": "job_refund",
        "reason": data.reason,
        "status": "pending",
        "created_at": datetime.utcnow()
    }
    
    await db.refunds.insert_one(refund_doc)
    
    return {"message": "Refund request submitted"}


@router.post("/refunds/wallet-request")
async def wallet_refund_request(data: WalletRefundRequest, current_user: dict = Depends(get_current_user)):
    """Request a refund of wallet credits with banking details."""
    user = await _user_col(current_user["user_type"]).find_one({"_id": ObjectId(current_user["user_id"])})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    
    credits = user.get("credits", 0)
    if credits <= 0:
        raise HTTPException(status_code=400, detail="No credits available for refund")
    
    currency_symbol = user.get("currency_symbol", "$")
    currency = user.get("currency", "USD")
    
    refund_doc = {
        "user_id": current_user["user_id"],
        "user_name": f"{user['full_name']} {user['surname']}",
        "user_email": user["email"],
        "user_phone": user.get("phone", ""),
        "amount": credits,
        "currency": currency,
        "currency_symbol": currency_symbol,
        "reason": "Wallet credit refund request",
        "type": "wallet_refund",
        "source": "wallet_cashout",
        "bank_details": {
            "bank_name": data.bank_name,
            "account_holder": data.account_holder,
            "account_number": data.account_number,
            "branch_code": data.branch_code or ""
        },
        "status": "pending",
        "created_at": datetime.utcnow()
    }
    
    await db.refunds.insert_one(refund_doc)
    
    # Zero out user credits
    await _user_col(current_user["user_type"]).update_one(
        {"_id": ObjectId(current_user["user_id"])},
        {"$set": {"credits": 0}}
    )
    
    return {
        "message": "Refund request successful. You will receive your refund within 3 to 5 days.",
        "amount": credits,
        "currency_symbol": currency_symbol
    }


@router.get("/refunds")
async def get_user_refunds(current_user: dict = Depends(get_current_user)):
    refunds = await db.refunds.find({"user_id": current_user["user_id"]}).to_list(50)
    return [serialize_doc(r) for r in refunds]

# ============== SUGGESTION ENDPOINTS ==============
@router.post("/suggestions")
async def create_suggestion(data: SuggestionCreate, current_user: dict = Depends(get_current_user)):
    user = await _user_col(current_user["user_type"]).find_one({"_id": ObjectId(current_user["user_id"])})
    
    suggestion_doc = {
        "user_id": current_user["user_id"],
        "user_name": f"{user['full_name']} {user['surname']}",
        "user_type": user["user_type"],
        "message": data.message,
        "suggestion_type": data.suggestion_type,
        "status": "pending",
        "admin_response": None,
        "created_at": datetime.utcnow()
    }
    
    await db.suggestions.insert_one(suggestion_doc)
    
    return {"message": "Suggestion submitted successfully"}

# ============== DATA ENDPOINTS ==============
# Country / province / currency endpoints have moved to
