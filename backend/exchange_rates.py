"""Live exchange-rate cache and conversion helpers."""
import logging
import time
from typing import Any, Dict, Optional

import httpx

logger = logging.getLogger(__name__)

_RATES_CACHE: Dict[str, Any] = {"fetched_at": 0, "to_zar": {"ZAR": 1.0}}


async def _refresh_rates_if_stale() -> None:
    """Hit the free ExchangeRate-API community endpoint once per hour."""
    now = time.time()
    if (
        now - _RATES_CACHE["fetched_at"] < 3600
        and "ZAR" in _RATES_CACHE["to_zar"]
        and len(_RATES_CACHE["to_zar"]) > 1
    ):
        return
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            resp = await client.get("https://open.er-api.com/v6/latest/USD")
            if resp.status_code == 200:
                data = resp.json()
                rates_usd = data.get("rates", {}) or {}
                usd_per_zar = rates_usd.get("ZAR")
                if isinstance(usd_per_zar, (int, float)) and usd_per_zar > 0:
                    to_zar: Dict[str, float] = {"ZAR": 1.0}
                    for code, r_usd in rates_usd.items():
                        if not isinstance(r_usd, (int, float)) or r_usd <= 0:
                            continue
                        to_zar[code] = usd_per_zar / r_usd
                    _RATES_CACHE["to_zar"] = to_zar
                    _RATES_CACHE["fetched_at"] = now
    except Exception as e:
        logger.warning(f"Exchange rate fetch failed, keeping previous cache: {e}")


async def convert_to_zar(amount: float, from_currency: str) -> float:
    if not amount:
        return 0.0
    code = (from_currency or "ZAR").upper()
    if code == "ZAR":
        return float(amount)
    await _refresh_rates_if_stale()
    rate = _RATES_CACHE["to_zar"].get(code)
    if not rate or rate <= 0:
        return float(amount)
    return float(amount) * float(rate)


async def convert_from_zar(amount_zar: float, to_currency: str) -> float:
    if not amount_zar:
        return 0.0
    code = (to_currency or "ZAR").upper()
    if code == "ZAR":
        return float(amount_zar)
    await _refresh_rates_if_stale()
    rate = _RATES_CACHE["to_zar"].get(code)
    if not rate or rate <= 0:
        return float(amount_zar)
    return float(amount_zar) / float(rate)


async def get_all_rates_to_zar() -> Dict[str, float]:
    await _refresh_rates_if_stale()
    return dict(_RATES_CACHE["to_zar"])
