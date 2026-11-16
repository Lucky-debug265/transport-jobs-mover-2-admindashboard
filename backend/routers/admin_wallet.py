"""Admin wallet management: search accounts, view balance, credit/debit with an audit trail.

Users hold wallet money in ``credits``; drivers in ``available_balance`` (withdrawable).
Every adjustment is written to ``wallet_adjustments`` and ``audit_logs`` and the
account holder gets an in-app notification.
"""
import re
from typing import Literal

from routers.common import *  # noqa: F401,F403

router = APIRouter(prefix="/api")

WALLET_FIELD = {"user": "credits", "driver": "available_balance"}
REASONS = {"refund": "Refund", "bonus": "Bonus", "correction": "Correction", "other": "Other"}


class WalletAdjustRequest(BaseModel):
    direction: Literal["credit", "debit"]
    amount: float = Field(gt=0, le=1_000_000)
    reason: Literal["refund", "bonus", "correction", "other"]
    note: Optional[str] = Field(default=None, max_length=300)


async def _require_admin(current_user: dict) -> dict:
    if current_user["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    admin = await db.admins.find_one({"_id": ObjectId(current_user["user_id"])}, {"email": 1})
    return admin or {}


def _collection(account_type: str):
    if account_type not in WALLET_FIELD:
        raise HTTPException(status_code=400, detail="account_type must be 'user' or 'driver'")
    return db.users if account_type == "user" else db.drivers


def _account_summary(doc: dict, account_type: str) -> dict:
    return {
        "id": str(doc["_id"]),
        "account_type": account_type,
        "full_name": f"{doc.get('full_name', '')} {doc.get('surname', '')}".strip() or doc.get("email", ""),
        "email": doc.get("email", ""),
        "phone": doc.get("phone", ""),
        "country": doc.get("country", ""),
        "currency": doc.get("currency", "ZAR"),
        "currency_symbol": doc.get("currency_symbol", "R"),
        "balance": round(float(doc.get(WALLET_FIELD[account_type], 0) or 0), 2),
    }


def _serialize_adjustment(a: dict) -> dict:
    out = {k: v for k, v in a.items() if k != "_id"}
    out["id"] = str(a["_id"])
    if isinstance(a.get("created_at"), datetime):
        out["created_at"] = a["created_at"].isoformat() + "Z"
    return out


@router.get("/admin/wallets/search")
async def admin_wallet_search(q: str = Query("", max_length=100), current_user: dict = Depends(get_current_user)):
    await _require_admin(current_user)
    q = q.strip()
    if len(q) < 2:
        return []
    rx = {"$regex": re.escape(q), "$options": "i"}
    query = {"$or": [{"full_name": rx}, {"surname": rx}, {"email": rx}]}
    projection = {"full_name": 1, "surname": 1, "email": 1, "phone": 1, "country": 1,
                  "currency": 1, "currency_symbol": 1, "credits": 1, "available_balance": 1}
    users = await db.users.find(query, projection).limit(15).to_list(15)
    drivers = await db.drivers.find(query, projection).limit(15).to_list(15)
    return [_account_summary(u, "user") for u in users] + [_account_summary(d, "driver") for d in drivers]


@router.get("/admin/wallets/adjustments")
async def admin_wallet_recent_adjustments(limit: int = Query(30, ge=1, le=100), current_user: dict = Depends(get_current_user)):
    await _require_admin(current_user)
    rows = await db.wallet_adjustments.find().sort("created_at", -1).limit(limit).to_list(limit)
    return [_serialize_adjustment(r) for r in rows]


@router.get("/admin/wallets/{account_type}/{account_id}")
async def admin_wallet_detail(account_type: str, account_id: str, current_user: dict = Depends(get_current_user)):
    await _require_admin(current_user)
    col = _collection(account_type)
    try:
        doc = await col.find_one({"_id": ObjectId(account_id)})
    except Exception:
        doc = None
    if not doc:
        raise HTTPException(status_code=404, detail="Account not found")
    rows = await db.wallet_adjustments.find(
        {"account_type": account_type, "account_id": account_id}
    ).sort("created_at", -1).limit(50).to_list(50)
    return {"account": _account_summary(doc, account_type), "adjustments": [_serialize_adjustment(r) for r in rows]}


@router.post("/admin/wallets/{account_type}/{account_id}/adjust")
async def admin_wallet_adjust(
    account_type: str,
    account_id: str,
    data: WalletAdjustRequest,
    current_user: dict = Depends(get_current_user),
):
    admin = await _require_admin(current_user)
    col = _collection(account_type)
    field = WALLET_FIELD[account_type]
    amount = round(data.amount, 2)
    try:
        oid = ObjectId(account_id)
    except Exception:
        raise HTTPException(status_code=404, detail="Account not found")

    # Atomic update; debits only succeed when the balance covers the amount.
    flt = {"_id": oid}
    if data.direction == "debit":
        flt[field] = {"$gte": amount}
    delta = amount if data.direction == "credit" else -amount
    updated = await col.find_one_and_update(flt, {"$inc": {field: delta}}, return_document=True)
    if not updated:
        if not await col.find_one({"_id": oid}, {"_id": 1}):
            raise HTTPException(status_code=404, detail="Account not found")
        raise HTTPException(status_code=400, detail="Insufficient wallet balance for this deduction")

    summary = _account_summary(updated, account_type)
    balance_after = summary["balance"]
    now = datetime.utcnow()
    entry = {
        "account_type": account_type,
        "account_id": account_id,
        "account_name": summary["full_name"],
        "account_email": summary["email"],
        "direction": data.direction,
        "amount": amount,
        "reason": data.reason,
        "note": (data.note or "").strip(),
        "balance_before": round(balance_after - delta, 2),
        "balance_after": balance_after,
        "currency_symbol": summary["currency_symbol"],
        "admin_id": current_user["user_id"],
        "admin_email": admin.get("email", ""),
        "created_at": now,
    }
    res = await db.wallet_adjustments.insert_one(entry)
    await db.audit_logs.insert_one({
        "actor_id": current_user["user_id"],
        "actor_type": "admin",
        "action": "wallet_adjustment",
        "entity": account_type,
        "entity_id": account_id,
        "details": {k: entry[k] for k in ("direction", "amount", "reason", "note", "balance_before", "balance_after")},
        "created_at": now,
    })

    sym = summary["currency_symbol"]
    verb = "added to" if data.direction == "credit" else "deducted from"
    await col.update_one({"_id": oid}, {"$push": {"notifications": {
        "id": str(uuid.uuid4()),
        "type": "wallet_adjustment",
        "message": f"{sym}{amount:.2f} was {verb} your wallet by Mover ({REASONS[data.reason]}). New balance: {sym}{balance_after:.2f}.",
        "created_at": now.isoformat(),
        "read": False,
    }}})

    entry["_id"] = res.inserted_id
    return {"account": summary, "adjustment": _serialize_adjustment(entry)}
