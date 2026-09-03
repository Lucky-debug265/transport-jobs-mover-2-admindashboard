"""Countries router — first step of the ``server.py`` monolith split.

These endpoints are read-only, unauthenticated, and depend only on the
static ``COUNTRIES_DATA`` map. Extracting them here proves the router
pattern without touching any stateful or auth-guarded code paths.

Registered from ``server.py`` via ``app.include_router(countries.router)``.
Path prefix ``/api`` is kept identical to the original inline endpoints so
existing clients continue to work unchanged.
"""
from fastapi import APIRouter, HTTPException

from data.countries import COUNTRIES_DATA

router = APIRouter(prefix="/api", tags=["countries"])


@router.get("/countries")
async def get_countries():
    return {
        "countries": list(COUNTRIES_DATA.keys()),
        "data": COUNTRIES_DATA,
    }


@router.get("/countries/{country}/provinces")
async def get_provinces(country: str):
    if country not in COUNTRIES_DATA:
        raise HTTPException(status_code=404, detail="Country not found")
    return {"provinces": COUNTRIES_DATA[country]["provinces"]}


@router.get("/countries/{country}/currency")
async def get_currency(country: str):
    if country not in COUNTRIES_DATA:
        raise HTTPException(status_code=404, detail="Country not found")
    return {
        "currency": COUNTRIES_DATA[country]["currency"],
        "symbol": COUNTRIES_DATA[country]["symbol"],
    }
