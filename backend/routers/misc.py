"""Exchange rates, revenue by country, user locale.

Extracted from the server.py monolith; paths unchanged (prefix /api)."""
from routers.common import *  # noqa: F401,F403

router = APIRouter(prefix="/api")

# `routers/countries.py` and are wired in via `app.include_router` below.
# The route paths (`/api/countries`, `/api/countries/{country}/provinces`,
# `/api/countries/{country}/currency`) and response shapes are unchanged.


@router.get("/exchange-rates")
async def get_exchange_rates_endpoint():
    """Public read-only endpoint returning the current "1 <currency> = X ZAR"
    rate map and the timestamp of the last successful fetch. Cached server-side
    for 1 hour to stay well under the free ExchangeRate-API limits.
    """
    rates = await get_all_rates_to_zar()
    return {
        "base": "ZAR",
        "fetched_at": _RATES_CACHE.get("fetched_at"),
        "rates_to_zar": rates,
    }


@router.get("/admin/revenue/by-country")
async def admin_revenue_by_country(current_user: dict = Depends(get_current_user)):
    """Aggregate platform_revenue by the paying user's country/currency.
    Used by the admin Revenue tab to break earnings out per country."""
    if current_user["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")

    pipeline = [
        {"$group": {
            "_id": {
                "country": {"$ifNull": ["$user_country", "Unknown"]},
                "currency": {"$ifNull": ["$user_currency", "ZAR"]},
                "symbol": {"$ifNull": ["$user_currency_symbol", "R"]},
            },
            "commission_zar": {"$sum": {"$ifNull": ["$commission", 0]}},
            "gross_zar": {"$sum": {"$ifNull": ["$paid_amount_zar", 0]}},
            "gross_local": {"$sum": {"$ifNull": ["$paid_amount_local", 0]}},
            "payments": {"$sum": 1},
        }},
        {"$sort": {"commission_zar": -1}},
    ]
    rows = await db.platform_revenue.aggregate(pipeline).to_list(length=None)
    return [
        {
            "country": r["_id"].get("country", "Unknown"),
            "currency": r["_id"].get("currency", "ZAR"),
            "currency_symbol": r["_id"].get("symbol", "R"),
            "commission_zar": round(r.get("commission_zar", 0), 2),
            "gross_zar": round(r.get("gross_zar", 0), 2),
            "gross_local": round(r.get("gross_local", 0), 2),
            "payments": r.get("payments", 0),
        }
        for r in rows
    ]


@router.patch("/auth/me/locale")
async def update_user_locale(
    payload: Dict[str, Any] = Body(...),
    current_user: dict = Depends(get_current_user),
):
    """Allow a user/driver to switch their country and currency from Profile.
    Falls back gracefully if the provided country isn't in COUNTRIES_DATA."""
    country = (payload.get("country") or "").strip()
    currency = (payload.get("currency") or "").strip().upper()
    symbol = (payload.get("currency_symbol") or "").strip()

    update: Dict[str, Any] = {}
    if country:
        update["country"] = country
        cd = COUNTRIES_DATA.get(country)
        if cd:
            update.setdefault("currency", cd["currency"])
            update.setdefault("currency_symbol", cd["symbol"])
    if currency:
        update["currency"] = currency
    if symbol:
        update["currency_symbol"] = symbol

    if not update:
        raise HTTPException(status_code=400, detail="Nothing to update")

    await _user_col(current_user["user_type"]).update_one(
        {"_id": ObjectId(current_user["user_id"])},
        {"$set": update},
    )
    user = await _user_col(current_user["user_type"]).find_one({"_id": ObjectId(current_user["user_id"])})
    return {
        "country": (user or {}).get("country"),
        "currency": (user or {}).get("currency"),
        "currency_symbol": (user or {}).get("currency_symbol"),
    }

# ============== ADMIN ENDPOINTS ==============
