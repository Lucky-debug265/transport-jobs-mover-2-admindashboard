"""Regression: every Paystack initialize request must use currency=ZAR with the
ZAR-converted amount in cents, regardless of the user's profile currency or the
driver's quote currency. The Paystack merchant is registered in ZAR only.
"""

import os
import sys
import asyncio
import importlib
import pytest
from unittest.mock import patch, AsyncMock, MagicMock

# Add backend/ to import path
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))


@pytest.fixture
def server_module(monkeypatch):
    # Required env so module-level constants load cleanly
    monkeypatch.setenv("JWT_SECRET", "test-secret")
    monkeypatch.setenv("PAYSTACK_SECRET_KEY", "sk_test_paystack")
    monkeypatch.setenv("PAYSTACK_PUBLIC_KEY", "pk_test_paystack")
    monkeypatch.setenv("MONGODB_URI", "mongodb://localhost:27017")
    if "server" in sys.modules:
        importlib.reload(sys.modules["server"])
    import server  # noqa: E402
    return server


def _run(coro):
    return asyncio.get_event_loop().run_until_complete(coro)


def test_paystack_initialize_always_uses_zar(server_module):
    s = server_module

    async def scenario():
        job_id = "650000000000000000000001"
        quote_id = "650000000000000000000002"
        user_id = "650000000000000000000003"

        mock_job = {"_id": s.ObjectId(job_id), "user_id": user_id, "accepted_quote_id": quote_id}
        mock_quote = {"_id": s.ObjectId(quote_id), "amount": 2800.0, "amount_zar": 2800.0, "driver_currency": "GHS"}
        mock_user = {"_id": s.ObjectId(user_id), "email": "sarah@test.com", "currency": "USD", "country": "United States"}

        async def fake_find_one(query, **kwargs):
            oid = query.get("_id")
            if str(oid) == job_id:
                return mock_job
            if str(oid) == quote_id:
                return mock_quote
            if str(oid) == user_id:
                return mock_user
            return None

        s.db.jobs.find_one = AsyncMock(side_effect=fake_find_one)
        s.db.quotes.find_one = AsyncMock(side_effect=fake_find_one)
        s.db.users.find_one = AsyncMock(side_effect=fake_find_one)
        s.db.jobs.update_one = AsyncMock(return_value=MagicMock(modified_count=1))

        captured = {}

        class _PsResp:
            status_code = 200
            def json(self):
                return {"status": True, "data": {"authorization_url": "x", "reference": "x", "access_code": "x"}}

        class _PsClient:
            async def __aenter__(self):
                return self
            async def __aexit__(self, *a):
                return False
            async def post(self, url, headers=None, json=None):
                captured["url"] = url
                captured["json"] = json
                return _PsResp()

        with patch.object(s.httpx, "AsyncClient", lambda *a, **k: _PsClient()):
            await s.initialize_payment(job_id=job_id, current_user={"user_id": user_id, "user_type": "user"})

        assert captured["url"] == "https://api.paystack.co/transaction/initialize"
        assert captured["json"]["currency"] == "ZAR", (
            f"Paystack currency MUST be ZAR. Got: {captured['json']['currency']}"
        )
        assert captured["json"]["amount"] == int(round(2800.0 * 100))
        meta = captured["json"]["metadata"]
        assert meta["user_currency"] == "USD"
        assert meta["driver_currency"] == "GHS"
        assert meta["zar_amount"] == 2800.0

    _run(scenario())


def test_paystack_initialize_converts_legacy_quote(server_module):
    s = server_module

    async def scenario():
        job_id = "650000000000000000000011"
        quote_id = "650000000000000000000012"
        user_id = "650000000000000000000013"

        mock_job = {"_id": s.ObjectId(job_id), "user_id": user_id, "accepted_quote_id": quote_id}
        mock_quote = {"_id": s.ObjectId(quote_id), "amount": 100.0, "driver_currency": "USD"}  # no amount_zar
        mock_user = {"_id": s.ObjectId(user_id), "email": "x@test.com", "currency": "USD", "country": "USA"}

        async def fake_find_one(query, **kwargs):
            oid = query.get("_id")
            if str(oid) == job_id:
                return mock_job
            if str(oid) == quote_id:
                return mock_quote
            if str(oid) == user_id:
                return mock_user
            return None

        s.db.jobs.find_one = AsyncMock(side_effect=fake_find_one)
        s.db.quotes.find_one = AsyncMock(side_effect=fake_find_one)
        s.db.users.find_one = AsyncMock(side_effect=fake_find_one)
        s.db.jobs.update_one = AsyncMock(return_value=MagicMock(modified_count=1))

        s._RATES_CACHE["to_zar"] = {"ZAR": 1.0, "USD": 18.0}
        import time as _t
        s._RATES_CACHE["fetched_at"] = _t.time()

        captured = {}

        class _PsResp:
            status_code = 200
            def json(self):
                return {"status": True, "data": {"authorization_url": "x", "reference": "x", "access_code": "x"}}

        class _PsClient:
            async def __aenter__(self):
                return self
            async def __aexit__(self, *a):
                return False
            async def post(self, url, headers=None, json=None):
                captured["json"] = json
                return _PsResp()

        with patch.object(s.httpx, "AsyncClient", lambda *a, **k: _PsClient()):
            await s.initialize_payment(job_id=job_id, current_user={"user_id": user_id, "user_type": "user"})

        assert captured["json"]["currency"] == "ZAR"
        # 100 USD * 18 = 1800 ZAR = 180000 cents
        assert captured["json"]["amount"] == 180000

    _run(scenario())
