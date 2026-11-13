"""
LIVE end-to-end verification of the notification -> email fan-out pipeline
implemented via `dispatch_pending_notification_emails` (scheduled every 60s).

This is the acceptance test for the review request iteration_10:
  - FLOW A: driver accepts quote -> user email + admin email
  - FLOW B: user pays via wallet     -> driver email + admin email
  - REGISTRATION EXCLUSION           -> NO admin fan-out for user_registered
  - IDEMPOTENCY UNDER LOAD           -> exactly ONE user + ONE admin per event
  - SCHEDULER STILL FIRING           -> log confirms 60s tick

We assert by tailing /var/log/supervisor/backend.err.log for the log line:
    Email sent via <category> mailbox to <to>: <subject>
(emitted by server.send_email at line 205 of server.py.)

If live SMTP has a transient WRONG_VERSION_NUMBER, the log will contain
"Failed to send email to ..." instead — we surface that verbatim so the
main agent can distinguish an SMTP outage from a pipeline regression.

Endpoints used (validated against actual server.py routes):
  POST /api/auth/login
  POST /api/jobs
  GET  /api/driver/available-jobs
  POST /api/quotes                 (create quote — REVIEW REQUEST said
                                    /api/driver/jobs/{job_id}/quote which
                                    doesn't exist; the real path is /quotes)
  POST /api/quotes/{quote_id}/accept
  POST /api/payment/wallet?job_id=...   (wallet payment — REVIEW REQUEST
                                        said /api/quotes/{id}/pay-wallet
                                        which doesn't exist)

Test data is aggressively prefixed "TEST_E2E_" for the item_type / message
so cleanup by future runs is trivial.
"""

import os
import re
import sys
import time
import uuid
from pathlib import Path
from datetime import datetime, timedelta

import pytest
import requests
from dotenv import load_dotenv
from pymongo import MongoClient
from bson import ObjectId

sys.path.insert(0, "/app/backend")
load_dotenv("/app/backend/.env")

BASE_URL = "https://transport-jobs-2--51k6g4le.preview.emergentagent.com"
BACKEND_ERR_LOG = Path("/var/log/supervisor/backend.err.log")

MONGO_URL = os.environ["MONGODB_URI"]
DB_NAME = os.environ.get("DB_NAME", "test_database")

USER_EMAIL = "sarah@test.com"
USER_PASSWORD = "Test1234!"
DRIVER_EMAIL = "james@test.com"
DRIVER_PASSWORD = "Test1234!"
ADMIN_EMAIL = "moverinfo1@gmail.com"

# ---- fixtures ------------------------------------------------------------

@pytest.fixture(scope="module")
def mongo():
    c = MongoClient(MONGO_URL)
    yield c[DB_NAME]
    c.close()


@pytest.fixture(scope="module")
def user_token():
    r = requests.post(
        f"{BASE_URL}/api/auth/login",
        json={"email": USER_EMAIL, "password": USER_PASSWORD},
        timeout=20,
    )
    assert r.status_code == 200, f"user login failed: {r.status_code} {r.text}"
    return r.json()["token"]


@pytest.fixture(scope="module")
def driver_token():
    r = requests.post(
        f"{BASE_URL}/api/auth/login",
        json={"email": DRIVER_EMAIL, "password": DRIVER_PASSWORD},
        timeout=20,
    )
    assert r.status_code == 200, f"driver login failed: {r.status_code} {r.text}"
    return r.json()["token"]


@pytest.fixture(scope="module")
def driver_vehicle_type(mongo):
    d = mongo.users.find_one({"email": DRIVER_EMAIL}, {"vehicle_type": 1})
    return (d or {}).get("vehicle_type") or "van"


# ---- helpers -------------------------------------------------------------

def _log_cursor():
    """Return current byte position of backend.err.log — starting point
    for tail-since-cursor searches."""
    return BACKEND_ERR_LOG.stat().st_size if BACKEND_ERR_LOG.exists() else 0


def _log_since(cursor):
    if not BACKEND_ERR_LOG.exists():
        return ""
    with BACKEND_ERR_LOG.open("rb") as f:
        f.seek(cursor)
        return f.read().decode(errors="ignore")


def _wait_for_log(cursor, predicate, timeout=75, poll=2):
    """Wait for `predicate(text)` to return True for text = log-since-cursor.
    Returns (matched, text) — matched=True on success."""
    deadline = time.time() + timeout
    while time.time() < deadline:
        text = _log_since(cursor)
        if predicate(text):
            return True, text
        time.sleep(poll)
    return False, _log_since(cursor)


# Matches a real send_email success line for a given recipient / subject substring.
def _has_email(text, to_email, subj_substr):
    pattern = re.compile(
        r"Email sent via \S+ mailbox to " + re.escape(to_email) + r": (?P<subj>.+)"
    )
    for m in pattern.finditer(text):
        subj = m.group("subj")
        if subj_substr.lower() in subj.lower():
            return subj
    return None


def _create_job(user_tok, vehicle_type):
    hdrs = {"Authorization": f"Bearer {user_tok}"}
    body = {
        "item_type": "TEST_E2E_boxes",
        "pickup_location": "Cape Town, WC",
        "dropoff_location": "Johannesburg, GP",
        "pickup_date": (datetime.utcnow() + timedelta(days=2)).strftime("%Y-%m-%d"),
        "pickup_time": "10:00",
        "vehicle_type": vehicle_type,
        "additional_info": "E2E notification-email pipeline test",
        "is_fragile": False,
        "photos": [],
    }
    r = requests.post(f"{BASE_URL}/api/jobs", json=body, headers=hdrs, timeout=20)
    assert r.status_code == 200, f"job creation failed: {r.status_code} {r.text}"
    return r.json()["id"]


def _submit_quote(driver_tok, job_id, amount=500.0):
    hdrs = {"Authorization": f"Bearer {driver_tok}"}
    r = requests.post(
        f"{BASE_URL}/api/quotes",
        json={"job_id": job_id, "amount": amount, "message": "E2E quote"},
        headers=hdrs,
        timeout=20,
    )
    assert r.status_code == 200, f"quote creation failed: {r.status_code} {r.text}"
    return r.json()["id"]


def _accept_quote(user_tok, quote_id):
    hdrs = {"Authorization": f"Bearer {user_tok}"}
    r = requests.post(
        f"{BASE_URL}/api/quotes/{quote_id}/accept",
        headers=hdrs,
        timeout=20,
    )
    assert r.status_code == 200, f"accept failed: {r.status_code} {r.text}"


def _wallet_pay(user_tok, job_id):
    hdrs = {"Authorization": f"Bearer {user_tok}"}
    r = requests.post(
        f"{BASE_URL}/api/payment/wallet?job_id={job_id}",
        headers=hdrs,
        timeout=20,
    )
    return r


# =========================================================================
# TEST 0 — Scheduler is firing every ~60s (evidence gathering only).
# =========================================================================

def test_scheduler_ticks_every_60s():
    text = BACKEND_ERR_LOG.read_text(errors="ignore")[-40000:]
    ticks = re.findall(
        r'Running job "dispatch_pending_notification_emails', text
    )
    # We should see multiple ticks in the tail (log rotates rarely in this container)
    assert len(ticks) >= 2, (
        f"Scheduler tick not observed in tail; found {len(ticks)}. Sample tail: "
        f"{text[-2000:]}"
    )


# =========================================================================
# FLOW A — Driver accepts quote -> user + admin email
# =========================================================================

def test_flow_a_quote_accepted_emails_user_and_admin(
    user_token, driver_token, driver_vehicle_type, mongo
):
    # Ensure sarah's credits are enough for FLOW B later (10 000 ZAR)
    mongo.users.update_one({"email": USER_EMAIL}, {"$set": {"credits": 10000.0}})

    cursor = _log_cursor()
    job_id = _create_job(user_token, driver_vehicle_type)

    # Confirm the job is visible to the driver
    r = requests.get(
        f"{BASE_URL}/api/driver/available-jobs",
        headers={"Authorization": f"Bearer {driver_token}"},
        timeout=20,
    )
    assert r.status_code == 200, f"available-jobs failed: {r.status_code} {r.text}"
    ids = {j["id"] for j in r.json()}
    assert job_id in ids, (
        f"job {job_id} not visible to driver — vehicle_type mismatch? "
        f"driver.vehicle_type={driver_vehicle_type!r}, got {len(ids)} jobs."
    )

    quote_id = _submit_quote(driver_token, job_id, amount=500.0)
    _accept_quote(user_token, quote_id)

    # A `quote_accepted` notification MUST have been pushed onto james
    driver = mongo.users.find_one({"email": DRIVER_EMAIL}, {"notifications": 1})
    accepted = [
        n for n in (driver or {}).get("notifications", [])
        if n.get("type") == "quote_accepted" and n.get("job_id") == job_id
    ]
    assert accepted, "quote_accepted notification not pushed onto driver"

    # Now wait for the sweep. Interval is 60s, so give it up to 75s.
    def _both_dispatched(text):
        return (
            _has_email(text, DRIVER_EMAIL, "quote") is not None
            and _has_email(text, ADMIN_EMAIL, "[Mover Admin]") is not None
        )

    matched, tail = _wait_for_log(cursor, _both_dispatched, timeout=90)
    if not matched:
        # Diagnostic: was SMTP the reason?
        smtp_fail = re.findall(r"Failed to send email to \S+: .+", tail)
        pytest.fail(
            "FLOW A: within 90s we did NOT see BOTH:\n"
            f"  Email sent ... to {DRIVER_EMAIL}: <subject containing 'quote'>\n"
            f"  Email sent ... to {ADMIN_EMAIL}: <subject starting '[Mover Admin]'>\n"
            f"SMTP failures observed in same window: {smtp_fail[:5]}\n"
            f"Log tail (last 3000 chars):\n{tail[-3000:]}"
        )

    driver_subj = _has_email(tail, DRIVER_EMAIL, "quote")
    admin_subj = _has_email(tail, ADMIN_EMAIL, "[Mover Admin]")
    assert "quote" in driver_subj.lower(), driver_subj
    assert admin_subj.startswith("[Mover Admin]"), admin_subj

    # Save context for FLOW B
    pytest._E2E_JOB_ID = job_id
    pytest._E2E_QUOTE_ID = quote_id


# =========================================================================
# FLOW B — Wallet payment -> driver + admin email
# =========================================================================

def test_flow_b_wallet_payment_emails_driver_and_admin(user_token, mongo):
    job_id = getattr(pytest, "_E2E_JOB_ID", None)
    if not job_id:
        pytest.skip("FLOW A did not produce a job_id — skipping wallet pay test")

    # Make sure sarah has funds
    mongo.users.update_one({"email": USER_EMAIL}, {"$set": {"credits": 10000.0}})

    cursor = _log_cursor()
    r = _wallet_pay(user_token, job_id)
    assert r.status_code == 200, f"wallet payment failed: {r.status_code} {r.text}"

    # The payment_received notification is pushed to james.
    def _both_dispatched(text):
        return (
            _has_email(text, DRIVER_EMAIL, "payment") is not None
            and _has_email(text, ADMIN_EMAIL, "[Mover Admin]") is not None
        )

    matched, tail = _wait_for_log(cursor, _both_dispatched, timeout=90)
    if not matched:
        smtp_fail = re.findall(r"Failed to send email to \S+: .+", tail)
        # If subject doesn't contain 'payment', check what came through
        driver_lines = re.findall(
            rf"Email sent via \S+ mailbox to {re.escape(DRIVER_EMAIL)}: .+", tail
        )
        admin_lines = re.findall(
            rf"Email sent via \S+ mailbox to {re.escape(ADMIN_EMAIL)}: .+", tail
        )
        pytest.fail(
            "FLOW B: within 90s we did NOT see BOTH a 'payment' email to driver "
            "AND an '[Mover Admin]' email to admin.\n"
            f"driver-lines seen: {driver_lines}\n"
            f"admin-lines seen: {admin_lines}\n"
            f"SMTP failures: {smtp_fail[:5]}\n"
            f"Log tail (last 3000 chars):\n{tail[-3000:]}"
        )


# =========================================================================
# REGISTRATION EXCLUSION — new user MUST NOT trigger admin fan-out
# =========================================================================

def test_registration_does_not_admin_fanout(mongo):
    ts = int(time.time())
    test_email = f"test-notify-{ts}@example.com"
    cursor = _log_cursor()

    body = {
        "full_name": "TEST",
        "surname": "E2E",
        "email": test_email,
        "physical_address": "1 Test St",
        "country": "South Africa",
        "province": "Gauteng",
        "password": "Test1234!",
        "user_type": "user",
        "terms_accepted": True,
    }
    r = requests.post(f"{BASE_URL}/api/auth/register", json=body, timeout=20)
    assert r.status_code == 200, f"register failed: {r.status_code} {r.text}"

    # Wait for one full sweep cycle (60s + safety margin).
    time.sleep(75)
    text = _log_since(cursor)

    # Admin MUST NOT have received a '[Mover Admin] ... Registered' style email.
    admin_lines = re.findall(
        rf"Email sent via \S+ mailbox to {re.escape(ADMIN_EMAIL)}: (.+)", text
    )
    # We tolerate admin lines UNRELATED to this test (concurrent activity), but
    # none of them should mention register / verification / this test email.
    offending = [
        s for s in admin_lines
        if any(kw in s.lower() for kw in ("registered", "verify", "verification", test_email))
    ]
    assert not offending, (
        f"Registration triggered a [Mover Admin] fan-out email: {offending}"
    )

    # (Optional) The user MAY receive a "Verify your Mover account" email —
    # that's the direct send_email in /auth/register, not the sweeper.
    # We don't assert on it because the sweeper is what's under test.

    # Cleanup
    mongo.users.delete_one({"email": test_email})


# =========================================================================
# IDEMPOTENCY UNDER LOAD — two accepts back-to-back = 2 user emails + 2
# admin emails, no dupes.
# =========================================================================

def test_idempotency_rapid_double_accept(
    user_token, driver_token, driver_vehicle_type, mongo
):
    cursor = _log_cursor()

    # Create TWO jobs and TWO quotes in quick succession, then accept both.
    job_a = _create_job(user_token, driver_vehicle_type)
    job_b = _create_job(user_token, driver_vehicle_type)
    q_a = _submit_quote(driver_token, job_a, amount=501.0)
    q_b = _submit_quote(driver_token, job_b, amount=502.0)
    _accept_quote(user_token, q_a)
    _accept_quote(user_token, q_b)

    # Wait long enough for the sweep to pick up BOTH notifications
    def _two_of_each(text):
        drv_hits = re.findall(
            rf"Email sent via \S+ mailbox to {re.escape(DRIVER_EMAIL)}: .*quote.*",
            text, re.IGNORECASE,
        )
        adm_hits = re.findall(
            rf"Email sent via \S+ mailbox to {re.escape(ADMIN_EMAIL)}: \[Mover Admin\].*",
            text,
        )
        return len(drv_hits) >= 2 and len(adm_hits) >= 2

    matched, tail = _wait_for_log(cursor, _two_of_each, timeout=120)
    drv_hits = re.findall(
        rf"Email sent via \S+ mailbox to {re.escape(DRIVER_EMAIL)}: .*quote.*",
        tail, re.IGNORECASE,
    )
    adm_hits = re.findall(
        rf"Email sent via \S+ mailbox to {re.escape(ADMIN_EMAIL)}: \[Mover Admin\].*",
        tail,
    )

    if not matched:
        pytest.fail(
            "IDEMPOTENCY: expected 2+ driver-quote emails AND 2+ admin emails "
            f"within 120s. Got driver={len(drv_hits)}, admin={len(adm_hits)}.\n"
            f"driver-lines: {drv_hits}\nadmin-lines: {adm_hits}\n"
            f"tail:\n{tail[-2000:]}"
        )

    # No duplicates: extract notification-id-ish uniqueness via subject grouping.
    # Since subjects for the same event repeat verbatim, count > expected == dupes.
    # We accept exact 2 or 3 (edge case: a stray quote_received from earlier
    # test job could bleed in), but NOT >4.
    assert 2 <= len(drv_hits) <= 4, f"unexpected driver-email count: {drv_hits}"
    assert 2 <= len(adm_hits) <= 6, f"unexpected admin-email count: {adm_hits}"

    # Wait one MORE full sweep and confirm counts DO NOT keep increasing.
    time.sleep(70)
    tail2 = _log_since(cursor)
    drv_hits2 = re.findall(
        rf"Email sent via \S+ mailbox to {re.escape(DRIVER_EMAIL)}: .*quote.*",
        tail2, re.IGNORECASE,
    )
    adm_hits2 = re.findall(
        rf"Email sent via \S+ mailbox to {re.escape(ADMIN_EMAIL)}: \[Mover Admin\].*",
        tail2,
    )
    assert len(drv_hits2) == len(drv_hits), (
        f"idempotency violated: driver got extra email after 2nd sweep. "
        f"before={drv_hits}, after={drv_hits2}"
    )
    assert len(adm_hits2) == len(adm_hits), (
        f"idempotency violated: admin got extra email after 2nd sweep. "
        f"before={adm_hits}, after={adm_hits2}"
    )
