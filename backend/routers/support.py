"""Support chats (general + dispute linked).

Extracted from the server.py monolith; paths unchanged (prefix /api)."""
from routers.common import *  # noqa: F401,F403

router = APIRouter(prefix="/api")

async def _serialize_chat(chat: dict) -> dict:
    """Enrich chat doc with party names for the API."""
    user_name = ""
    driver_name = ""
    try:
        if chat.get("user_id"):
            u = await db.users.find_one({"_id": ObjectId(chat["user_id"])})
            if u:
                user_name = f"{u.get('full_name','')} {u.get('surname','')}".strip()
    except Exception:
        pass
    try:
        if chat.get("driver_id"):
            d = await db.drivers.find_one({"_id": ObjectId(chat["driver_id"])})
            if d:
                driver_name = f"{d.get('full_name','')} {d.get('surname','')}".strip()
    except Exception:
        pass
    # Fallback labels: show "—" for absent party in general chats so the admin
    # UI doesn't display a misleading placeholder name.
    user_name = user_name or ("Customer" if chat.get("user_id") else "—")
    driver_name = driver_name or ("Driver" if chat.get("driver_id") else "—")
    return {
        "id": str(chat["_id"]),
        "dispute_id": chat.get("dispute_id"),
        "job_id": chat.get("job_id"),
        "job_id_short": (chat.get("job_id") or "")[:8],
        "user_id": chat.get("user_id"),
        "driver_id": chat.get("driver_id"),
        "user_name": user_name,
        "driver_name": driver_name,
        "subject": chat.get("subject", ""),
        "status": chat.get("status", "active"),
        "created_at": chat["created_at"].isoformat() if isinstance(chat.get("created_at"), datetime) else chat.get("created_at"),
        "last_message_at": chat["last_message_at"].isoformat() if isinstance(chat.get("last_message_at"), datetime) else chat.get("last_message_at"),
        "last_message_preview": chat.get("last_message_preview", ""),
        "resolved_at": chat["resolved_at"].isoformat() if isinstance(chat.get("resolved_at"), datetime) else chat.get("resolved_at"),
        "resolved_by_type": chat.get("resolved_by_type"),
        "unread_user": int(chat.get("unread_user", 0)),
        "unread_driver": int(chat.get("unread_driver", 0)),
        "unread_admin": int(chat.get("unread_admin", 0)),
    }


def _chat_party_check(chat: dict, current_user: dict) -> bool:
    """True if current_user is a party to this chat."""
    ut = current_user["user_type"]
    uid = current_user["user_id"]
    if ut == "admin":
        return True
    if ut == "user" and chat.get("user_id") == uid:
        return True
    if ut == "driver" and chat.get("driver_id") == uid:
        return True
    return False


@router.post("/support/chats")
async def create_general_support_chat(
    data: GeneralChatCreate,
    current_user: dict = Depends(get_current_user),
):
    """User or driver starts a general support chat with admin (no job/dispute linked).
    Re-uses any existing active general chat from the same party to avoid duplicates.
    """
    if current_user["user_type"] not in ("user", "driver"):
        raise HTTPException(status_code=403, detail="Only users and drivers can start a support chat")

    ut = current_user["user_type"]
    uid = current_user["user_id"]

    # Re-use existing active general chat (no job linked) for this party
    party_field = "user_id" if ut == "user" else "driver_id"
    existing = await db.support_chats.find_one({
        party_field: uid,
        "job_id": None,
        "status": "active",
    })
    if existing:
        return await _serialize_chat(existing)

    now = datetime.utcnow()
    subject = (data.subject or "General Support").strip()[:80] or "General Support"
    initial = (data.initial_message or "").strip()

    me = await _user_col(ut).find_one({"_id": ObjectId(uid)})
    my_name = f"{(me or {}).get('full_name','')} {(me or {}).get('surname','')}".strip() or ut.capitalize()

    chat_doc = {
        "dispute_id": None,
        "job_id": None,
        "user_id": uid if ut == "user" else None,
        "driver_id": uid if ut == "driver" else None,
        "opener_id": uid,
        "opener_type": ut,
        "status": "active",
        "subject": subject,
        "created_at": now,
        "last_message_at": now,
        "last_message_preview": (initial or subject)[:120],
        "resolved_at": None,
        "resolved_by_id": None,
        "resolved_by_type": None,
        "unread_user": 0,
        "unread_driver": 0,
        "unread_admin": 1,  # admin will see this as new
    }
    res = await db.support_chats.insert_one(chat_doc)
    chat_id = str(res.inserted_id)

    sys_msg = {
        "chat_id": chat_id,
        "sender_id": "system",
        "sender_type": "system",
        "sender_name": "Mover",
        "content": f"{my_name} started a support chat. Admin will respond shortly.",
        "created_at": now,
    }
    msgs = [sys_msg]
    if initial:
        msgs.append({
            "chat_id": chat_id,
            "sender_id": uid,
            "sender_type": ut,
            "sender_name": my_name,
            "content": initial,
            "created_at": now,
        })
    await db.support_messages.insert_many(msgs)

    chat = await db.support_chats.find_one({"_id": res.inserted_id})
    return await _serialize_chat(chat)


@router.get("/support/my-chats")
async def list_my_support_chats(
    status: Optional[str] = None,
    current_user: dict = Depends(get_current_user),
):
    """Lists support chats for the current user/driver. status: active|resolved|all (default all)."""
    if current_user["user_type"] == "admin":
        raise HTTPException(status_code=403, detail="Use /api/admin/support/chats")
    ut = current_user["user_type"]
    uid = current_user["user_id"]

    query: dict = {}
    if ut == "user":
        query["user_id"] = uid
    elif ut == "driver":
        query["driver_id"] = uid
    if status in ("active", "resolved"):
        query["status"] = status
    # Filter out chats that have been archived by the 30-day cleanup job so
    # they disappear from user/driver views (soft-delete semantics).
    query["archived_at"] = {"$exists": False}

    cursor = db.support_chats.find(query).sort("last_message_at", -1)
    out = []
    async for c in cursor:
        out.append(await _serialize_chat(c))
    return out


@router.get("/admin/support/chats")
async def admin_list_support_chats(
    status: Optional[str] = None,
    current_user: dict = Depends(get_current_user),
):
    """Admin: list all support chats. Optional status filter active|resolved."""
    if current_user["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    query: dict = {}
    if status in ("active", "resolved"):
        query["status"] = status
    # Hide archived (30-day cleanup) rows from the admin list too.
    query["archived_at"] = {"$exists": False}
    cursor = db.support_chats.find(query).sort("last_message_at", -1)
    out = []
    async for c in cursor:
        out.append(await _serialize_chat(c))
    return out


@router.get("/support/chats/{chat_id}")
async def get_support_chat(chat_id: str, current_user: dict = Depends(get_current_user)):
    """Get a chat's details + messages. Marks the caller's unread counter to 0."""
    try:
        chat = await db.support_chats.find_one({"_id": ObjectId(chat_id)})
    except Exception:
        raise HTTPException(status_code=404, detail="Chat not found")
    if not chat:
        raise HTTPException(status_code=404, detail="Chat not found")
    if not _chat_party_check(chat, current_user):
        raise HTTPException(status_code=403, detail="Not authorized")

    # Clear unread for this party
    ut = current_user["user_type"]
    field = {"user": "unread_user", "driver": "unread_driver", "admin": "unread_admin"}.get(ut)
    if field:
        await db.support_chats.update_one({"_id": ObjectId(chat_id)}, {"$set": {field: 0}})

    msgs_cursor = db.support_messages.find({"chat_id": chat_id}).sort("created_at", 1)
    messages = []
    async for m in msgs_cursor:
        messages.append({
            "id": str(m["_id"]),
            "sender_id": m.get("sender_id"),
            "sender_type": m.get("sender_type"),
            "sender_name": m.get("sender_name", ""),
            "content": m.get("content", ""),
            "photos": m.get("photos", []),
            "created_at": m["created_at"].isoformat() if isinstance(m.get("created_at"), datetime) else m.get("created_at"),
        })
    chat_doc = await _serialize_chat(chat)
    chat_doc["messages"] = messages
    return chat_doc


@router.post("/support/chats/{chat_id}/messages")
async def send_support_message(
    chat_id: str,
    payload: dict = Body(...),
    current_user: dict = Depends(get_current_user),
):
    """Send a message in a support chat. Any of the 3 parties may post (when status=active)."""
    content = (payload.get("content") or "").strip()
    photos = payload.get("photos") or []
    if not content and not photos:
        raise HTTPException(status_code=400, detail="Message content required")
    if not isinstance(photos, list) or len(photos) > 5:
        raise HTTPException(status_code=400, detail="Max 5 photos")

    try:
        chat = await db.support_chats.find_one({"_id": ObjectId(chat_id)})
    except Exception:
        raise HTTPException(status_code=404, detail="Chat not found")
    if not chat:
        raise HTTPException(status_code=404, detail="Chat not found")
    if not _chat_party_check(chat, current_user):
        raise HTTPException(status_code=403, detail="Not authorized")
    if chat.get("status") != "active":
        raise HTTPException(status_code=400, detail="Chat is resolved (read-only)")

    # Sender display name
    ut = current_user["user_type"]
    sender_name = ut.capitalize()
    if ut in ("user", "driver"):
        u = await _user_col(current_user["user_type"]).find_one({"_id": ObjectId(current_user["user_id"])})
        if u:
            sender_name = f"{u.get('full_name','')} {u.get('surname','')}".strip() or sender_name
    elif ut == "admin":
        sender_name = "Mover Admin"

    now = datetime.utcnow()
    msg = {
        "chat_id": chat_id,
        "sender_id": current_user["user_id"],
        "sender_type": ut,
        "sender_name": sender_name,
        "content": content,
        "photos": photos,
        "created_at": now,
    }
    res = await db.support_messages.insert_one(msg)

    # Broadcast to any live WebSocket subscribers in this support room.
    # Additive to unread counters + notifications below.
    try:
        await ws_manager.broadcast(f"support:{chat_id}", {
            "type": "message",
            "data": {
                "id": str(res.inserted_id),
                "chat_id": chat_id,
                "sender_id": current_user["user_id"],
                "sender_type": ut,
                "sender_name": sender_name,
                "content": content,
                "photos": photos,
                "created_at": now.isoformat(),
            },
        })
    except Exception as e:
        logger.debug(f"support-chat WS broadcast failed: {e}")

    # Update chat metadata + unread counters for the OTHER parties + bell notifications
    preview = (content or "[photo]")[:120]
    update = {
        "last_message_at": now,
        "last_message_preview": preview,
    }
    if ut == "user":
        await db.support_chats.update_one(
            {"_id": ObjectId(chat_id)},
            {"$set": update, "$inc": {"unread_driver": 1, "unread_admin": 1}}
        )
        # bell notification to driver
        if chat.get("driver_id"):
            try:
                await db.drivers.update_one(
                    {"_id": ObjectId(chat["driver_id"])},
                    {"$push": {"notifications": {
                        "id": str(uuid.uuid4()),
                        "type": "support_message",
                        "message": f"New support message: {preview}",
                        "chat_id": chat_id,
                        "created_at": now.isoformat(),
                        "read": False,
                    }}}
                )
            except Exception:
                pass
    elif ut == "driver":
        await db.support_chats.update_one(
            {"_id": ObjectId(chat_id)},
            {"$set": update, "$inc": {"unread_user": 1, "unread_admin": 1}}
        )
        if chat.get("user_id"):
            try:
                await db.users.update_one(
                    {"_id": ObjectId(chat["user_id"])},
                    {"$push": {"notifications": {
                        "id": str(uuid.uuid4()),
                        "type": "support_message",
                        "message": f"New support message: {preview}",
                        "chat_id": chat_id,
                        "created_at": now.isoformat(),
                        "read": False,
                    }}}
                )
            except Exception:
                pass
    elif ut == "admin":
        await db.support_chats.update_one(
            {"_id": ObjectId(chat_id)},
            {"$set": update, "$inc": {"unread_user": 1, "unread_driver": 1}}
        )
        # bell notify both user and driver
        _id_col_pairs = [
            (chat.get("user_id"), db.users),
            (chat.get("driver_id"), db.drivers),
        ]
        for uid, _col in _id_col_pairs:
            if not uid:
                continue
            try:
                await _col.update_one(
                    {"_id": ObjectId(uid)},
                    {"$push": {"notifications": {
                        "id": str(uuid.uuid4()),
                        "type": "support_message",
                        "message": f"Mover Admin: {preview}",
                        "chat_id": chat_id,
                        "created_at": now.isoformat(),
                        "read": False,
                    }}}
                )
            except Exception:
                pass

    return {
        "id": str(res.inserted_id),
        "sender_id": current_user["user_id"],
        "sender_type": ut,
        "sender_name": sender_name,
        "content": content,
        "photos": photos,
        "created_at": now.isoformat(),
    }


@router.post("/support/chats/{chat_id}/resolve")
async def resolve_support_chat(chat_id: str, current_user: dict = Depends(get_current_user)):
    """Resolve a support chat. Any party (user, driver, admin) can resolve.
    Also resolves the linked dispute (if still open) and clears job.has_open_dispute when no other open disputes remain."""
    try:
        chat = await db.support_chats.find_one({"_id": ObjectId(chat_id)})
    except Exception:
        raise HTTPException(status_code=404, detail="Chat not found")
    if not chat:
        raise HTTPException(status_code=404, detail="Chat not found")
    if not _chat_party_check(chat, current_user):
        raise HTTPException(status_code=403, detail="Not authorized")
    if chat.get("status") == "resolved":
        raise HTTPException(status_code=400, detail="Chat already resolved")

    now = datetime.utcnow()
    await db.support_chats.update_one(
        {"_id": ObjectId(chat_id)},
        {"$set": {
            "status": "resolved",
            "resolved_at": now,
            "resolved_by_id": current_user["user_id"],
            "resolved_by_type": current_user["user_type"],
        }}
    )

    # Also resolve the linked dispute (if any and still open)
    dispute_id = chat.get("dispute_id")
    if dispute_id:
        try:
            dispute = await db.disputes.find_one({"_id": ObjectId(dispute_id)})
            if dispute and dispute.get("status") == "open":
                await db.disputes.update_one(
                    {"_id": ObjectId(dispute_id)},
                    {"$set": {
                        "status": "resolved",
                        "resolved_at": now,
                        "resolved_by": current_user["user_id"],
                        "resolution_notes": f"Closed via support chat by {current_user['user_type']}",
                    }}
                )
                # If no other open disputes for that job, clear has_open_dispute
                job_id = dispute.get("job_id")
                if job_id:
                    other_open = await db.disputes.find_one({"job_id": job_id, "status": "open"})
                    if not other_open:
                        try:
                            await db.jobs.update_one({"_id": ObjectId(job_id)}, {"$set": {"has_open_dispute": False}})
                        except Exception:
                            pass
        except Exception as e:
            logger.warning(f"Failed to cascade-resolve dispute {dispute_id}: {e}")

    # Audit
    await db.audit_logs.insert_one({
        "actor_id": current_user["user_id"],
        "actor_type": current_user["user_type"],
        "action": "resolve_support_chat",
        "entity": "support_chat",
        "entity_id": chat_id,
        "details": {"dispute_id": dispute_id},
        "created_at": now,
    })

    return {"message": "Chat resolved", "id": chat_id}


# ============== WEBSOCKET ENDPOINTS (Real-time chat) ==============
# These are ADDITIVE: they complement the REST endpoints above without
# replacing them. Clients still POST via REST for auth/persistence and
# receive an instant echo via the WS room they subscribed to.
# ============================================================
# GEOCODING & DRIVER LOCATION REST ENDPOINTS
# ============================================================


@router.get("/support/unread-count")
async def support_unread_count(current_user: dict = Depends(get_current_user)):
    """Total unread support messages for the current party."""
    ut = current_user["user_type"]
    uid = current_user["user_id"]
    if ut == "admin":
        cursor = db.support_chats.find({"status": "active", "unread_admin": {"$gt": 0}})
        total = 0
        async for c in cursor:
            total += int(c.get("unread_admin", 0))
        return {"unread": total}
    field = "unread_user" if ut == "user" else "unread_driver"
    party_field = "user_id" if ut == "user" else "driver_id"
    cursor = db.support_chats.find({party_field: uid, "status": "active", field: {"$gt": 0}})
    total = 0
    async for c in cursor:
        total += int(c.get(field, 0))
    return {"unread": total}
