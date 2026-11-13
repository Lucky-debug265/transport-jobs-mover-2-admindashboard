"""Geocoding, live driver location and WebSocket endpoints.

Extracted from the server.py monolith; paths unchanged (prefix /api)."""
from routers.common import *  # noqa: F401,F403
from routers.support import _chat_party_check

router = APIRouter(prefix="/api")

@router.get("/geocode")
async def geocode_endpoint(address: str = Query(...)):
    """Geocode an address string to {lat, lng} via Nominatim (cached)."""
    coords = await geocode_address(address)
    if not coords:
        raise HTTPException(status_code=404, detail="Address could not be geocoded")
    return coords


@router.get("/jobs/{job_id}/driver-location")
async def get_driver_location(job_id: str, current_user: dict = Depends(get_current_user)):
    """Return the last persisted driver GPS position for a job."""
    try:
        job = await db.jobs.find_one({"_id": ObjectId(job_id)})
    except Exception:
        raise HTTPException(status_code=404, detail="Job not found")
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")

    user_id = current_user.get("user_id")
    user_type = current_user.get("user_type")
    is_authorized = (
        user_type == "admin"
        or job.get("user_id") == user_id
        or job.get("assigned_driver_id") == user_id
    )
    if not is_authorized:
        raise HTTPException(status_code=403, detail="Not authorized")

    loc = job.get("driver_current_location")
    if not loc:
        return {"lat": None, "lng": None, "timestamp": None}
    return loc


# ============================================================
# WEBSOCKET: REAL-TIME DRIVER LOCATION STREAMING
# ============================================================
#
# Auth: JWT is passed as ?token=<jwt> because browsers/RN can't set custom
# Authorization headers on WebSocket handshakes.
#
# Client protocol:
#   → server sends {"type":"connected"} on handshake
#   → server sends {"type":"location_update","lat":f,"lng":f,"timestamp":s}
#   ← driver client sends {"type":"location_update","lat":f,"lng":f}
#   ← any client sends "ping" periodically to keep alive

@router.websocket("/ws/location/{job_id}")
async def ws_location(websocket: WebSocket, job_id: str, token: str = Query("")):
    """
    Live driver-location WebSocket room.
    - Assigned driver: joins and emits location_update messages.
    - User / Admin: join to receive those broadcasts.
    - Backend persists the latest coordinates in db.jobs so new joiners
      receive the last-known position immediately on connect.
    """
    await websocket.accept()
    user = _authenticate_ws_token(token)
    if not user:
        await websocket.close(code=4401)
        return

    try:
        job = await db.jobs.find_one({"_id": ObjectId(job_id)})
    except Exception:
        await websocket.close(code=4404)
        return

    if not job:
        await websocket.close(code=4404)
        return

    user_id   = user.get("user_id")
    user_type = user.get("user_type")
    is_driver = job.get("assigned_driver_id") == user_id
    is_user   = job.get("user_id") == user_id
    is_admin  = user_type == "admin"

    if not (is_driver or is_user or is_admin):
        await websocket.close(code=4403)
        return

    room = f"location:{job_id}"
    async with ws_manager._lock:
        ws_manager.rooms.setdefault(room, set()).add(websocket)

    try:
        await websocket.send_json({"type": "connected", "room": room})

        # Replay last-known location immediately so the map renders without
        # waiting for the next driver position update.
        last_loc = job.get("driver_current_location")
        if last_loc and last_loc.get("lat") is not None:
            await websocket.send_json({
                "type": "location_update",
                "lat": last_loc["lat"],
                "lng": last_loc["lng"],
                "timestamp": last_loc.get("timestamp"),
            })

        while True:
            try:
                msg = await asyncio.wait_for(websocket.receive_text(), timeout=60.0)
            except asyncio.TimeoutError:
                # Send a heartbeat and let the client decide whether to pong.
                try:
                    await websocket.send_json({"type": "ping"})
                except Exception:
                    break
                continue

            if msg == "ping" or (msg.startswith("{") and '"ping"' in msg):
                try:
                    await websocket.send_json({"type": "pong"})
                except Exception:
                    break
                continue

            # Only the assigned driver may emit location updates.
            if not is_driver:
                continue

            try:
                data = json.loads(msg)
                if data.get("type") == "location_update":
                    lat = float(data["lat"])
                    lng = float(data["lng"])
                    ts  = datetime.utcnow().isoformat()

                    # Persist so new subscribers get it immediately.
                    await db.jobs.update_one(
                        {"_id": ObjectId(job_id)},
                        {"$set": {"driver_current_location": {
                            "lat": lat, "lng": lng, "timestamp": ts
                        }}},
                    )

                    # Broadcast to user / admin in the same room.
                    await ws_manager.broadcast(room, {
                        "type": "location_update",
                        "lat": lat,
                        "lng": lng,
                        "timestamp": ts,
                    })
            except Exception as e:
                logger.debug(f"location WS parse error: {e}")

    except WebSocketDisconnect:
        pass
    except Exception as e:
        logger.debug(f"location WS closed: {e}")
    finally:
        await ws_manager.disconnect(room, websocket)


#
# Auth: JWT is passed as ?token=<jwt> because browsers/RN can't set custom
# Authorization headers on WebSocket handshakes.
#
# Client protocol (both endpoints):
#   → server sends {"type":"connected"} on handshake
#   → server sends {"type":"message", "data": {...msg}} for every new msg
#   ← client sends {"type":"ping"} periodically to keep the socket warm

@router.websocket("/ws/support-chat/{chat_id}")
async def ws_support_chat(websocket: WebSocket, chat_id: str, token: str = Query("")):
    # Accept first, then close with a specific code. Some ingresses collapse
    # pre-accept close codes into a generic HTTP 403 during the WebSocket
    # handshake — accepting first ensures the client sees our 4-digit reason.
    await websocket.accept()
    user = _authenticate_ws_token(token)
    if not user:
        await websocket.close(code=4401)
        return
    # Verify caller is a party to the chat
    try:
        chat = await db.support_chats.find_one({"_id": ObjectId(chat_id)})
    except Exception:
        await websocket.close(code=4404)
        return
    if not chat or not _chat_party_check(chat, user):
        await websocket.close(code=4403)
        return

    room = f"support:{chat_id}"
    # Already accepted — register into the room directly without re-accepting.
    async with ws_manager._lock:
        ws_manager.rooms.setdefault(room, set()).add(websocket)
    try:
        await websocket.send_json({"type": "connected", "room": room})
        while True:
            # We don't require any client → server message, but drain pings.
            msg = await websocket.receive_text()
            if msg == "ping" or (msg.startswith("{") and '"ping"' in msg):
                try:
                    await websocket.send_json({"type": "pong"})
                except Exception:
                    break
    except WebSocketDisconnect:
        pass
    except Exception as e:
        logger.debug(f"support WS closed: {e}")
    finally:
        await ws_manager.disconnect(room, websocket)


@router.websocket("/ws/job-chat/{job_id}")
async def ws_job_chat(websocket: WebSocket, job_id: str, token: str = Query("")):
    # Accept first (see note on support-chat WS above).
    await websocket.accept()
    user = _authenticate_ws_token(token)
    if not user:
        await websocket.close(code=4401)
        return
    try:
        job = await db.jobs.find_one({"_id": ObjectId(job_id)})
    except Exception:
        await websocket.close(code=4404)
        return
    if not job:
        await websocket.close(code=4404)
        return
    if job.get("payment_status") != "paid":
        await websocket.close(code=4403)
        return
    is_user = job.get("user_id") == user["user_id"]
    is_driver = job.get("assigned_driver_id") == user["user_id"]
    if not is_user and not is_driver:
        await websocket.close(code=4403)
        return

    room = f"job:{job_id}"
    async with ws_manager._lock:
        ws_manager.rooms.setdefault(room, set()).add(websocket)
    try:
        await websocket.send_json({"type": "connected", "room": room})
        while True:
            msg = await websocket.receive_text()
            if msg == "ping" or (msg.startswith("{") and '"ping"' in msg):
                try:
                    await websocket.send_json({"type": "pong"})
                except Exception:
                    break
    except WebSocketDisconnect:
        pass
    except Exception as e:
        logger.debug(f"job WS closed: {e}")
    finally:
        await ws_manager.disconnect(room, websocket)
