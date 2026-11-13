"""Job chat REST endpoints.

Extracted from the server.py monolith; paths unchanged (prefix /api)."""
from routers.common import *  # noqa: F401,F403

router = APIRouter(prefix="/api")

@router.post("/chat/send")
async def send_message(data: ChatMessage, current_user: dict = Depends(get_current_user)):
    job = await db.jobs.find_one({"_id": ObjectId(data.job_id)})
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    
    if job.get("payment_status") != "paid":
        raise HTTPException(status_code=403, detail="Chat is locked until payment is made")
    
    if job.get("status") == "completed":
        raise HTTPException(status_code=403, detail="Chat is locked for completed jobs")
    
    # Verify user is part of this job
    is_user = job["user_id"] == current_user["user_id"]
    is_driver = job.get("assigned_driver_id") == current_user["user_id"]
    
    if not is_user and not is_driver:
        raise HTTPException(status_code=403, detail="Not authorized")
    
    user = await _user_col(current_user["user_type"]).find_one({"_id": ObjectId(current_user["user_id"])})
    
    message_doc = {
        "job_id": data.job_id,
        "sender_id": current_user["user_id"],
        "sender_name": f"{user['full_name']} {user['surname']}",
        "sender_type": current_user["user_type"],
        "message": data.message,
        "created_at": datetime.utcnow()
    }
    
    await db.messages.insert_one(message_doc)

    # Broadcast to any live WebSocket subscribers in this job's room.
    # Non-blocking failure — REST still returned success and the receiver
    # will pick this up on their next poll if the broadcast dropped.
    try:
        await ws_manager.broadcast(f"job:{data.job_id}", {
            "type": "message",
            "data": {
                "id": str(message_doc.get("_id")) if message_doc.get("_id") else None,
                "job_id": data.job_id,
                "sender_id": current_user["user_id"],
                "sender_name": f"{user['full_name']} {user['surname']}",
                "sender_type": current_user["user_type"],
                "message": data.message,
                "created_at": message_doc["created_at"].isoformat(),
            },
        })
    except Exception as e:
        logger.debug(f"job-chat WS broadcast failed: {e}")

    # Notify the other party
    recipient_id = job["assigned_driver_id"] if is_user else job["user_id"]
    notification = {
        "id": str(uuid.uuid4()),
        "type": "new_message",
        "message": f"New message from {user['full_name']}",
        "job_id": data.job_id,
        "created_at": datetime.utcnow().isoformat(),
        "read": False
    }
    # Route: if sender is user → recipient is driver, and vice-versa
    _recipient_col = db.drivers if is_user else db.users
    await _recipient_col.update_one(
        {"_id": ObjectId(recipient_id)},
        {"$push": {"notifications": notification}}
    )
    
    return {"message": "Message sent"}

@router.get("/chat/{job_id}")
async def get_chat_messages(job_id: str, current_user: dict = Depends(get_current_user)):
    job = await db.jobs.find_one({"_id": ObjectId(job_id)})
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    
    if job.get("payment_status") != "paid":
        raise HTTPException(status_code=403, detail="Chat is locked until payment is made")
    
    messages = await db.messages.find({"job_id": job_id}).sort("created_at", 1).to_list(100)
    return [serialize_doc(msg) for msg in messages]

# ============== REFUND ENDPOINTS ==============
