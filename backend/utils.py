"""General-purpose helpers: serialization, geocoding, distance."""
import logging
import math
from typing import Optional

import httpx

from config import NOMINATIM_HEADERS, NOMINATIM_URL

logger = logging.getLogger(__name__)

_geocode_cache: dict = {}


def serialize_doc(doc):
    """Convert a Motor document to a JSON-serialisable dict."""
    if doc is None:
        return None
    doc = dict(doc)
    if "_id" in doc:
        doc["id"] = str(doc["_id"])
        del doc["_id"]
    return doc


async def geocode_address(address: str) -> Optional[dict]:
    """Convert a text address to {lat, lng} via OpenStreetMap Nominatim. Cached in-memory."""
    if not address or not isinstance(address, str):
        return None
    key = address.strip().lower()
    if key in _geocode_cache:
        return _geocode_cache[key]
    try:
        async with httpx.AsyncClient(timeout=8.0, headers=NOMINATIM_HEADERS) as client:
            r = await client.get(
                NOMINATIM_URL, params={"q": address, "format": "json", "limit": 1}
            )
            if r.status_code == 200:
                data = r.json()
                if data and isinstance(data, list):
                    coords = {"lat": float(data[0]["lat"]), "lng": float(data[0]["lon"])}
                    _geocode_cache[key] = coords
                    return coords
    except Exception as e:
        logger.warning(f"Geocoding failed for '{address}': {e}")
    _geocode_cache[key] = None
    return None


def haversine_distance_m(
    lat1: float, lng1: float, lat2: float, lng2: float
) -> float:
    """Great-circle distance in metres between two GPS points."""
    R = 6_371_000.0
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlambda = math.radians(lng2 - lng1)
    a = (
        math.sin(dphi / 2) ** 2
        + math.cos(phi1) * math.cos(phi2) * math.sin(dlambda / 2) ** 2
    )
    return 2 * R * math.asin(math.sqrt(a))
