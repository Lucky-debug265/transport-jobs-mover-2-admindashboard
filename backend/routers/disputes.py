"""Job disputes (user/driver open, admin resolve).

Extracted from the server.py monolith; paths unchanged (prefix /api)."""
from routers.common import *  # noqa: F401,F403

router = APIRouter(prefix="/api")

@router.post("/jobs/{job_id}/disputes")
async def open_dispute(
    job_id: str,
    payload: dict = Body(...),
    current_user: dict = Depends(get_current_user),
):
    """Open a dispute on a job. Either user or driver may open. Body: {description: str, photos?: [base64]}"""
    if current_user["user_type"] not in ("user", "driver"):
        raise HTTPException(status_code=403, detail="Only users or drivers may open disputes")

    description = (payload.get("description") or "").strip()
    if len(description) < 10:
        raise HTTPException(status_code=400, detail="Please describe the issue (at least 10 characters)")
    photos = payload.get("photos") or []
    if not isinstance(photos, list) or len(photos) > 5:
        raise HTTPException(status_code=400, detail="Maximum 5 photos allowed")

    job = await db.jobs.find_one({"_id": ObjectId(job_id)})
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")

    # Authorize: opener must be the user or the assigned driver
    if current_user["user_type"] == "user" and job.get("user_id") != current_user["user_id"]:
        raise HTTPException(status_code=403, detail="Not authorized for this job")
    if current_user["user_type"] == "driver" and job.get("assigned_driver_id") != current_user["user_id"]:
        raise HTTPException(status_code=403, detail="Not authorized for this job")

    # Disallow opening if job already has an open dispute
    existing = await db.disputes.find_one({"job_id": job_id, "status": "open"})
    if existing:
        raise HTTPException(status_code=400, detail="A dispute is already open for this job")

    now = datetime.utcnow()
    doc = {
        "job_id": job_id,
        "opened_by_id": current_user["user_id"],
        "opened_by_type": current_user["user_type"],
        "description": description,
        "photos": photos,
        "status": "open",
        "created_at": now,
        "resolved_at": None,
        "resolved_by": None,
        "resolution_notes": None,
    }
    res = await db.disputes.insert_one(doc)

    # Phase 4: auto-create a linked support chat (one-to-one with dispute)
    # Only the OPENER (the person who reported the problem) + admin are parties
    # to this chat. The other side of the job does NOT see it in their
    # Help & Feedback list nor receive bell notifications for its messages.
    opener_type = current_user["user_type"]
    opener_id = current_user["user_id"]
    chat_doc = {
        "dispute_id": str(res.inserted_id),
        "job_id": job_id,
        "user_id": opener_id if opener_type == "user" else None,
        "driver_id": opener_id if opener_type == "driver" else None,
        "opener_id": opener_id,
        "opener_type": opener_type,
        "status": "active",  # active | resolved
        "subject": description[:80],
        "created_at": now,
        "last_message_at": now,
        "last_message_preview": description[:120],
        "resolved_at": None,
        "resolved_by_id": None,
        "resolved_by_type": None,
        # unread tracking per party
        "unread_user": 0,
        "unread_driver": 0,
        "unread_admin": 1,  # admin should see the new report as unread
    }
    chat_res = await db.support_chats.insert_one(chat_doc)

    # First system + opener message in chat
    sys_msg = {
        "chat_id": str(chat_res.inserted_id),
        "sender_id": "system",
        "sender_type": "system",
        "sender_name": "Mover",
        "content": "Support chat opened from a reported problem. Admin will assist shortly.",
        "created_at": now,
    }
    opener_msg = {
        "chat_id": str(chat_res.inserted_id),
        "sender_id": current_user["user_id"],
        "sender_type": current_user["user_type"],
        "sender_name": "Reporter",
        "content": description,
        "photos": photos,
        "created_at": now,
    }
    await db.support_messages.insert_many([sys_msg, opener_msg])

    # Mark dispute with chat id
    await db.disputes.update_one(
        {"_id": res.inserted_id},
        {"$set": {"chat_id": str(chat_res.inserted_id)}}
    )

    # Mark job has_open_dispute
    await db.jobs.update_one(
        {"_id": ObjectId(job_id)},
        {"$set": {"has_open_dispute": True, "last_dispute_id": str(res.inserted_id)}}
    )

    # Notify counterparty (the OTHER side)
    if current_user["user_type"] == "user" and job.get("assigned_driver_id"):
        try:
            await db.drivers.update_one(
            {"_id": ObjectId(job["assigned_driver_id"])},
                {"$push": {"notifications": {
                    "id": str(uuid.uuid4()),
                    "type": "dispute_opened",
                    "message": "A dispute has been opened on one of your jobs. Admin will review.",
                    "job_id": job_id,
                    "created_at": now.isoformat(),
                    "read": False,
                }}}
            )
        except Exception:
            pass
    elif current_user["user_type"] == "driver":
        try:
            await db.users.update_one(
                {"_id": ObjectId(job["user_id"])},
                {"$push": {"notifications": {
                    "id": str(uuid.uuid4()),
                    "type": "dispute_opened",
                    "message": "A dispute has been opened on your job. Admin will review.",
                    "job_id": job_id,
                    "created_at": now.isoformat(),
                    "read": False,
                }}}
            )
        except Exception:
            pass

    return {"message": "Dispute opened", "id": str(res.inserted_id), "chat_id": str(chat_res.inserted_id)}


@router.get("/jobs/{job_id}/disputes")
async def list_job_disputes(job_id: str, current_user: dict = Depends(get_current_user)):
    """Get the dispute list for a job. User/driver involved, or admin."""
    job = await db.jobs.find_one({"_id": ObjectId(job_id)})
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")

    user_type = current_user["user_type"]
    user_id = current_user["user_id"]
    if user_type == "user" and job.get("user_id") != user_id:
        raise HTTPException(status_code=403, detail="Not authorized")
    if user_type == "driver" and job.get("assigned_driver_id") != user_id:
        raise HTTPException(status_code=403, detail="Not authorized")

    cursor = db.disputes.find({"job_id": job_id}).sort("created_at", -1)
    out = []
    async for d in cursor:
        out.append({
            "id": str(d["_id"]),
            "job_id": d["job_id"],
            "opened_by_type": d.get("opened_by_type"),
            "description": d.get("description"),
            "photos": d.get("photos", []),
            "status": d.get("status"),
            "created_at": d["created_at"].isoformat() if isinstance(d.get("created_at"), datetime) else d.get("created_at"),
            "resolved_at": d["resolved_at"].isoformat() if isinstance(d.get("resolved_at"), datetime) else d.get("resolved_at"),
            "resolution_notes": d.get("resolution_notes"),
        })
    return out


@router.get("/admin/disputes")
async def admin_list_disputes(
    status: Optional[str] = None,
    current_user: dict = Depends(get_current_user),
):
    """Admin: list disputes (optional filter by status: open|resolved). Most recent first."""
    if current_user["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    query = {}
    if status:
        query["status"] = status
    # Hide disputes archived by the 30-day cleanup job (soft-delete).
    query["archived_at"] = {"$exists": False}
    cursor = db.disputes.find(query).sort("created_at", -1)
    out = []
    async for d in cursor:
        # enrich with opener and counterparty names
        opener_name = "Unknown"
        try:
            opener = await _user_col(d.get("opened_by_type", "user")).find_one(
                {"_id": ObjectId(d.get("opened_by_id"))}
            )
            if opener:
                opener_name = f"{opener.get('full_name','')} {opener.get('surname','')}".strip()
        except Exception:
            pass
        job = None
        try:
            job = await db.jobs.find_one({"_id": ObjectId(d.get("job_id"))})
        except Exception:
            pass
        out.append({
            "id": str(d["_id"]),
            "job_id": d.get("job_id"),
            "job_id_short": (d.get("job_id") or "")[:8],
            "opened_by_id": d.get("opened_by_id"),
            "opened_by_type": d.get("opened_by_type"),
            "opened_by_name": opener_name,
            "description": d.get("description"),
            "photos": d.get("photos", []),
            "status": d.get("status"),
            "created_at": d["created_at"].isoformat() if isinstance(d.get("created_at"), datetime) else d.get("created_at"),
            "resolved_at": d["resolved_at"].isoformat() if isinstance(d.get("resolved_at"), datetime) else d.get("resolved_at"),
            "resolution_notes": d.get("resolution_notes"),
            "job_status": job.get("status") if job else None,
            "item_type": job.get("item_type") if job else None,
        })
    return out


@router.post("/admin/disputes/{dispute_id}/resolve")
async def admin_resolve_dispute(
    dispute_id: str,
    payload: dict = Body(default={}),
    current_user: dict = Depends(get_current_user),
):
    """Admin closes a dispute. Body: {resolution_notes: str}"""
    if current_user["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    notes = (payload.get("resolution_notes") or "").strip()

    dispute = await db.disputes.find_one({"_id": ObjectId(dispute_id)})
    if not dispute:
        raise HTTPException(status_code=404, detail="Dispute not found")
    if dispute.get("status") == "resolved":
        raise HTTPException(status_code=400, detail="Dispute already resolved")

    now = datetime.utcnow()
    await db.disputes.update_one(
        {"_id": ObjectId(dispute_id)},
        {"$set": {"status": "resolved", "resolved_at": now, "resolved_by": current_user["user_id"], "resolution_notes": notes}}
    )

    # Clear has_open_dispute on the job IF no other open disputes remain
    job_id = dispute.get("job_id")
    other_open = await db.disputes.find_one({"job_id": job_id, "status": "open"})
    if not other_open:
        await db.jobs.update_one({"_id": ObjectId(job_id)}, {"$set": {"has_open_dispute": False}})

    # Audit
    await db.audit_logs.insert_one({
        "actor_id": current_user["user_id"],
        "actor_type": "admin",
        "action": "resolve_dispute",
        "entity": "dispute",
        "entity_id": dispute_id,
        "details": {"job_id": job_id, "resolution_notes": notes},
        "created_at": now,
    })

    # Also resolve linked support chat if any
    chat_id = dispute.get("chat_id")
    if chat_id:
        await db.support_chats.update_one(
            {"_id": ObjectId(chat_id), "status": "active"},
            {"$set": {
                "status": "resolved",
                "resolved_at": now,
                "resolved_by_id": current_user["user_id"],
                "resolved_by_type": "admin",
            }}
        )

    return {"message": "Dispute resolved", "id": dispute_id}


# ============== SUPPORT CHAT (Phase 4) ==============
