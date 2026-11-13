"""User profile, wallet and notification endpoints.

Extracted from the server.py monolith; paths unchanged (prefix /api)."""
from routers.common import *  # noqa: F401,F403
from routers.jobs import _recalculate_driver_pending_balance

router = APIRouter(prefix="/api")

@router.get("/user/profile")
async def get_profile(current_user: dict = Depends(get_current_user)):
    user = await _user_col(current_user["user_type"]).find_one({"_id": ObjectId(current_user["user_id"])})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    return serialize_doc(user)

@router.put("/user/profile")
async def update_profile(
    data: ProfileUpdate,
    current_user: dict = Depends(get_current_user)
):
    update_data = {}
    if data.full_name:
        update_data["full_name"] = data.full_name
    if data.surname:
        update_data["surname"] = data.surname
    if data.physical_address:
        update_data["physical_address"] = data.physical_address
    if data.profile_photo:
        update_data["profile_photo"] = data.profile_photo
    if data.vehicle_photo is not None:
        update_data["vehicle_photo"] = data.vehicle_photo
        # Keep verification_docs.vehicle_photo in sync
        update_data["verification_docs.vehicle_photo"] = data.vehicle_photo
    
    if update_data:
        await _user_col(current_user["user_type"]).update_one(
        {"_id": ObjectId(current_user["user_id"])},
            {"$set": update_data}
        )
    
    return {"message": "Profile updated successfully"}

@router.get("/user/wallet")
async def get_wallet(current_user: dict = Depends(get_current_user)):
    user = await _user_col(current_user["user_type"]).find_one({"_id": ObjectId(current_user["user_id"])})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    
    if user["user_type"] == "driver":
        # Always recompute pending from source of truth (in-flight quotes) so the
        # wallet UI stays accurate and self-heals from any historical drift.
        pending_balance = await _recalculate_driver_pending_balance(current_user["user_id"])
        return {
            "available_balance": user.get("available_balance", 0),
            "pending_balance": pending_balance,
            "total_revenue": user.get("total_revenue", 0),
            "currency": user.get("currency", "USD"),
            "currency_symbol": user.get("currency_symbol", "$")
        }
    else:
        return {
            "credits": user.get("credits", 0),
            "currency": user.get("currency", "USD"),
            "currency_symbol": user.get("currency_symbol", "$")
        }

@router.get("/user/notifications")
async def get_notifications(current_user: dict = Depends(get_current_user)):
    user = await _user_col(current_user["user_type"]).find_one({"_id": ObjectId(current_user["user_id"])})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    return {"notifications": user.get("notifications", [])}

@router.post("/user/notifications/mark-read")
async def mark_notifications_read(notification_ids: List[str] = [], current_user: dict = Depends(get_current_user)):
    user = await _user_col(current_user["user_type"]).find_one({"_id": ObjectId(current_user["user_id"])})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    
    notifications = user.get("notifications", [])
    for notif in notifications:
        if str(notif.get("id")) in notification_ids or not notification_ids:
            notif["read"] = True
    
    await _user_col(current_user["user_type"]).update_one(
        {"_id": ObjectId(current_user["user_id"])},
        {"$set": {"notifications": notifications}}
    )
    return {"message": "Notifications marked as read"}

@router.post("/user/notifications/clear")
async def clear_all_notifications(current_user: dict = Depends(get_current_user)):
    user = await _user_col(current_user["user_type"]).find_one({"_id": ObjectId(current_user["user_id"])})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    
    await _user_col(current_user["user_type"]).update_one(
        {"_id": ObjectId(current_user["user_id"])},
        {"$set": {"notifications": []}}
    )
    return {"message": "All notifications cleared"}


# ============== DRIVER ENDPOINTS ==============
