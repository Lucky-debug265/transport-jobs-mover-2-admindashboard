from fastapi import FastAPI, APIRouter, HTTPException, Depends, UploadFile, File, Form, Request, Query, Body, WebSocket, WebSocketDisconnect
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from fastapi.responses import HTMLResponse, StreamingResponse
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
from slowapi import Limiter
from slowapi.util import get_remote_address
from slowapi.errors import RateLimitExceeded
from slowapi.middleware import SlowAPIMiddleware
import os
import logging
import io
import zipfile
from pathlib import Path
from pydantic import BaseModel, Field, EmailStr
from typing import List, Optional, Dict, Any
import uuid
from datetime import datetime, timedelta
import jwt
import bcrypt
import httpx
import hmac
import hashlib
import base64
from bson import ObjectId
import json
import math
import smtplib
import ssl
import socket
import secrets
from email.mime.text import MIMEText
from email.mime.multipart import MIMEMultipart
import asyncio
from apscheduler.schedulers.asyncio import AsyncIOScheduler

ROOT_DIR = Path(__file__).parent
# Only load `.env` when MONGO_URL isn't already provided by the environment.
# In production (Atlas / Kubernetes) the platform injects secrets directly,
# so re-parsing a stale local `.env` would clobber them. In development the
# variable is absent, so the local `.env` is loaded as before.
if not os.environ.get("MONGO_URL"):
    load_dotenv(ROOT_DIR / '.env')

# MongoDB connection — prefer the deployment-standard MONGO_URL (Atlas
# platform / Kubernetes secret) and fall back to the legacy MONGODB_URI
# env var that older local `.env` files used.
mongo_url = os.environ.get("MONGO_URL") or os.environ["MONGODB_URI"]
client = AsyncIOMotorClient(mongo_url)
# DB name — strict env read (no hardcoded fallback) so production Atlas
# clusters are never accidentally routed to a stray "mover_db" database.
db = client[os.environ["DB_NAME"]]

# ── Collection routing helpers ─────────────────────────────────────────────
def _user_col(user_type: str):
    """Return the correct Motor collection for the given account type."""
    return db.drivers if user_type == "driver" else db.users


async def _find_by_email(email: str):
    """Lookup an account by email, checking users first then drivers."""
    doc = await db.users.find_one({"email": email})
    if doc is None:
        doc = await db.drivers.find_one({"email": email})
    return doc


async def _migrate_drivers_to_separate_collection():
    """
    One-time idempotent startup migration: move all user_type=driver documents
    from db.users into db.drivers and remove them from db.users.
    """
    count = await db.users.count_documents({"user_type": "driver"})
    if count == 0:
        return
    logger.info(f"[migration] Moving {count} driver document(s) from db.users → db.drivers …")
    drivers = await db.users.find({"user_type": "driver"}).to_list(None)
    for drv in drivers:
        existing = await db.drivers.find_one({"_id": drv["_id"]})
        if not existing:
            await db.drivers.insert_one(drv)
        await db.users.delete_one({"_id": drv["_id"]})
    logger.info(f"[migration] Complete — {count} driver(s) moved to db.drivers.")
JWT_SECRET = os.environ["JWT_SECRET"]
JWT_ALGORITHM = "HS256"
PAYSTACK_SECRET_KEY = os.environ.get("PAYSTACK_SECRET_KEY", "")
PAYSTACK_PUBLIC_KEY = os.environ.get("PAYSTACK_PUBLIC_KEY", "")
APP_COMMISSION_RATE = 0.08  # 8%

# SMTP configuration — supports BOTH a transactional mailbox (info@) and a
# support mailbox (support@). The `category` argument on send_email picks
# the right credentials; Reply-To always points to support so users land in
# the support inbox when they hit "reply".
SMTP_SERVER = os.environ.get("SMTP_SERVER", "smtp.gmail.com")
SMTP_PORT = int(os.environ.get("SMTP_PORT", "587"))
SMTP_USE_SSL = os.environ.get("SMTP_USE_SSL", "false").lower() in ("1", "true", "yes")
SMTP_INFO_USERNAME = os.environ.get("SMTP_INFO_USERNAME") or os.environ.get("SMTP_USERNAME", "")
SMTP_INFO_PASSWORD = os.environ.get("SMTP_INFO_PASSWORD") or os.environ.get("SMTP_PASSWORD", "")
SMTP_SUPPORT_USERNAME = os.environ.get("SMTP_SUPPORT_USERNAME") or SMTP_INFO_USERNAME
SMTP_SUPPORT_PASSWORD = os.environ.get("SMTP_SUPPORT_PASSWORD") or SMTP_INFO_PASSWORD
SMTP_REPLY_TO = os.environ.get("SMTP_REPLY_TO") or SMTP_SUPPORT_USERNAME
# Back-compat aliases (other code may still reference these)
SMTP_USERNAME = SMTP_INFO_USERNAME
SMTP_PASSWORD = SMTP_INFO_PASSWORD
SMTP_FROM_NAME = os.environ.get("SMTP_FROM_NAME", "Mover")

# Create the main app
limiter = Limiter(key_func=get_remote_address)
app = FastAPI(title="Mover API")
app.state.limiter = limiter
app.add_middleware(SlowAPIMiddleware)
api_router = APIRouter(prefix="/api")
security = HTTPBearer(auto_error=False)

# Configure logging
logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(name)s - %(levelname)s - %(message)s')
logger = logging.getLogger(__name__)

# ============== WEBSOCKET CONNECTION MANAGER ==============
# Real-time chat broadcast layer. This is ADDITIVE to the existing REST
# endpoints — REST still handles auth, persistence, notifications, and
# unread counters. After each successful message insert we call
# `ws_manager.broadcast(room, payload)` so any connected client instantly
# receives the new message and can skip a poll.
#
# Rooms are namespaced strings, e.g. "job:<jobId>" or "support:<chatId>".
class WSConnectionManager:
    def __init__(self):
        # room -> set of connected WebSockets
        self.rooms: Dict[str, set] = {}
        self._lock = asyncio.Lock()

    async def connect(self, room: str, websocket: WebSocket):
        await websocket.accept()
        async with self._lock:
            self.rooms.setdefault(room, set()).add(websocket)

    async def disconnect(self, room: str, websocket: WebSocket):
        async with self._lock:
            if room in self.rooms:
                self.rooms[room].discard(websocket)
                if not self.rooms[room]:
                    self.rooms.pop(room, None)

    async def broadcast(self, room: str, payload: dict):
        """Fire-and-forget broadcast. Never raises — dropped sockets are pruned."""
        conns = list(self.rooms.get(room, ()))
        if not conns:
            return
        dead = []
        for ws in conns:
            try:
                await ws.send_json(payload)
            except Exception:
                dead.append(ws)
        if dead:
            async with self._lock:
                for ws in dead:
                    self.rooms.get(room, set()).discard(ws)


ws_manager = WSConnectionManager()


def _authenticate_ws_token(token: str) -> Optional[dict]:
    """Decode a JWT provided via the WebSocket `?token=` query param.
    Uses the same rotation-aware verification chain as REST requests."""
    if not token:
        return None
    for secret in _iter_jwt_verification_secrets():
        try:
            payload = jwt.decode(token, secret, algorithms=[JWT_ALGORITHM])
            user_id = payload.get("user_id")
            if not user_id:
                return None
            return {"user_id": user_id, "user_type": payload.get("user_type")}
        except jwt.ExpiredSignatureError:
            return None
        except jwt.InvalidTokenError:
            continue
    return None



# ============== HELPER FUNCTIONS ==============
# GPS / Geocoding settings (Phase 2)
GPS_TOLERANCE_M = 200  # meters
NOMINATIM_URL = "https://nominatim.openstreetmap.org/search"
NOMINATIM_HEADERS = {"User-Agent": "Mover-App/1.0 (support@mover.app)"}
_geocode_cache: dict = {}


async def geocode_address(address: str) -> Optional[dict]:
    """Convert a text address to {lat, lng} via OpenStreetMap Nominatim. Cached in-memory."""
    if not address or not isinstance(address, str):
        return None
    key = address.strip().lower()
    if key in _geocode_cache:
        return _geocode_cache[key]
    try:
        async with httpx.AsyncClient(timeout=8.0, headers=NOMINATIM_HEADERS) as client:
            r = await client.get(NOMINATIM_URL, params={"q": address, "format": "json", "limit": 1})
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


def haversine_distance_m(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    """Great-circle distance in meters between two GPS points."""
    R = 6371000.0  # Earth radius in meters
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlambda = math.radians(lng2 - lng1)
    a = math.sin(dphi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dlambda / 2) ** 2
    return 2 * R * math.asin(math.sqrt(a))


def get_password_hash(password: str) -> str:
    return bcrypt.hashpw(password.encode('utf-8'), bcrypt.gensalt()).decode('utf-8')

def verify_password(plain_password: str, hashed_password: str) -> bool:
    return bcrypt.checkpw(plain_password.encode('utf-8'), hashed_password.encode('utf-8'))

def create_access_token(data: dict, expires_delta: timedelta = timedelta(days=7)):
    to_encode = data.copy()
    expire = datetime.utcnow() + expires_delta
    to_encode.update({"exp": expire})
    # Always sign with the CURRENT secret from the runtime rotation state.
    # See `_jwt_state` / `get_jwt_signing_secret` below — during a grace
    # window the previous secret is still accepted for verification.
    secret = get_jwt_signing_secret()
    return jwt.encode(to_encode, secret, algorithm=JWT_ALGORITHM)


# How long user & driver sessions last before the app forces a fresh login.
# Admin sessions deliberately stay at the shorter 7-day default of
# `create_access_token` because admin credentials carry higher blast radius.
USER_SESSION_DURATION = timedelta(days=90)


async def create_user_session_token(user: dict) -> str:
    """Build a 90-day session token for a user or driver.

    Embeds the user's current `token_version` into the payload so that the
    "Log out from all devices" action can invalidate every outstanding
    token by simply incrementing `token_version` in the user document —
    no server-side token blacklist required.
    """
    token_version = int(user.get("token_version") or 0)
    return create_access_token(
        {
            "user_id": str(user["_id"]),
            "user_type": user["user_type"],
            "tv": token_version,
        },
        expires_delta=USER_SESSION_DURATION,
    )


async def get_current_user(credentials: HTTPAuthorizationCredentials = Depends(security)):
    if not credentials:
        raise HTTPException(status_code=401, detail="Not authenticated")
    token = credentials.credentials
    # Try the current signing secret first; fall back to the previous one if
    # we're still inside the grace window after a rotation. This lets tokens
    # issued moments before the rotation continue to work until they expire
    # naturally. Grace is sized to match the max user-session lifetime
    # (90 days) so long-lived mobile sessions survive scheduled rotations.
    for secret in _iter_jwt_verification_secrets():
        try:
            payload = jwt.decode(token, secret, algorithms=[JWT_ALGORITHM])
            user_id = payload.get("user_id")
            user_type = payload.get("user_type")
            if not user_id:
                raise HTTPException(status_code=401, detail="Invalid token")

            # Enforce `token_version` for user/driver sessions so that the
            # "Log out from all devices" action in profile actually revokes
            # every outstanding token. Admin tokens don't carry a version
            # claim (shorter 7-day lifetime makes blast radius acceptable).
            if user_type in ("user", "driver"):
                try:
                    user_doc = await _user_col(user_type).find_one(
                        {"_id": ObjectId(user_id)},
                        {"token_version": 1},
                    )
                except Exception:
                    user_doc = None
                if not user_doc:
                    raise HTTPException(status_code=401, detail="Invalid token")
                payload_tv = int(payload.get("tv") or 0)
                current_tv = int(user_doc.get("token_version") or 0)
                if payload_tv < current_tv:
                    # Token was issued before a global sign-out; force a
                    # fresh login. 401 lets the client fall back to the
                    # login screen naturally.
                    raise HTTPException(
                        status_code=401,
                        detail="Session revoked. Please sign in again.",
                    )

            return {"user_id": user_id, "user_type": user_type}
        except jwt.ExpiredSignatureError:
            raise HTTPException(status_code=401, detail="Token expired")
        except jwt.InvalidTokenError:
            # Wrong secret — try the next one in the chain.
            continue
    # No secret in the chain could verify the token — reject.
    raise HTTPException(status_code=401, detail="Invalid token")


# ---------- JWT secret rotation state ----------
# Persisted in Mongo (`secrets` collection, doc key='jwt_secret') so a
# container restart doesn't reset the schedule and doesn't invalidate every
# outstanding token by re-reading the .env value. Rotation cadence: every
# 30 days; the previous secret is retained for 90 days — matching the max
# user/driver session lifetime so a scheduled rotation never kicks a
# phone-logged-in user back to the login screen prematurely.
JWT_ROTATION_INTERVAL = timedelta(days=30)
JWT_ROTATION_GRACE = timedelta(days=90)

_jwt_state: dict = {
    "current": JWT_SECRET,
    "previous": None,          # string or None
    "rotated_at": None,        # datetime when we last rotated
    "grace_until": None,       # datetime after which `previous` stops being accepted
}


def get_jwt_signing_secret() -> str:
    """Return the secret used to SIGN new tokens (always the current one)."""
    return _jwt_state["current"]


def _iter_jwt_verification_secrets():
    """Yield secrets in the order they should be tried for VERIFICATION:
    current first, then previous (only if still inside the grace window)."""
    yield _jwt_state["current"]
    prev = _jwt_state.get("previous")
    grace_until = _jwt_state.get("grace_until")
    if prev and grace_until and datetime.utcnow() < grace_until:
        yield prev


async def _load_jwt_state_from_db():
    """On startup, hydrate `_jwt_state` from Mongo so rotations survive
    container restarts. First-time boot uses the .env value and stamps
    `rotated_at = now` so we don't immediately rotate on the next tick."""
    try:
        doc = await db.secrets.find_one({"key": "jwt_secret"})
    except Exception as e:
        logger.warning(f"_load_jwt_state_from_db: read failed: {e}")
        return
    now = datetime.utcnow()
    if doc:
        _jwt_state["current"] = doc.get("current") or JWT_SECRET
        _jwt_state["previous"] = doc.get("previous")
        _jwt_state["rotated_at"] = doc.get("rotated_at") or now
        gu = doc.get("grace_until")
        _jwt_state["grace_until"] = gu if isinstance(gu, datetime) else None
        logger.info(
            f"JWT state loaded: rotated_at={_jwt_state['rotated_at']} "
            f"grace_until={_jwt_state['grace_until']}"
        )
    else:
        # First boot with this feature — persist the .env value as current.
        _jwt_state["current"] = JWT_SECRET
        _jwt_state["previous"] = None
        _jwt_state["rotated_at"] = now
        _jwt_state["grace_until"] = None
        try:
            await db.secrets.update_one(
                {"key": "jwt_secret"},
                {"$set": {
                    "key": "jwt_secret",
                    "current": JWT_SECRET,
                    "previous": None,
                    "rotated_at": now,
                    "grace_until": None,
                }},
                upsert=True,
            )
            logger.info("JWT state initialized on first boot")
        except Exception as e:
            logger.error(f"Failed to persist initial JWT state: {e}")


async def rotate_jwt_secret_if_due():
    """Daily job: if `rotated_at` is older than JWT_ROTATION_INTERVAL,
    rotate the JWT secret. Previous secret is retained for JWT_ROTATION_GRACE
    days so tokens signed before rotation continue to work.
    Safe to call more often — no-op if not yet due."""
    try:
        now = datetime.utcnow()
        rotated_at = _jwt_state.get("rotated_at") or (now - JWT_ROTATION_INTERVAL - timedelta(days=1))
        if now - rotated_at < JWT_ROTATION_INTERVAL:
            return  # Not due yet.

        new_secret = secrets.token_urlsafe(48)
        old_current = _jwt_state["current"]

        _jwt_state["previous"] = old_current
        _jwt_state["current"] = new_secret
        _jwt_state["rotated_at"] = now
        _jwt_state["grace_until"] = now + JWT_ROTATION_GRACE

        try:
            await db.secrets.update_one(
                {"key": "jwt_secret"},
                {"$set": {
                    "current": new_secret,
                    "previous": old_current,
                    "rotated_at": now,
                    "grace_until": now + JWT_ROTATION_GRACE,
                }},
                upsert=True,
            )
        except Exception as e:
            # Rollback in-memory if persistence failed so we don't diverge.
            _jwt_state["current"] = old_current
            _jwt_state["previous"] = None
            _jwt_state["rotated_at"] = rotated_at
            _jwt_state["grace_until"] = None
            logger.error(f"JWT rotation persistence FAILED — rolled back: {e}")
            return

        await db.audit_logs.insert_one({
            "actor_id": "system",
            "actor_type": "system",
            "action": "jwt_secret_rotated",
            "entity": "secret",
            "entity_id": "jwt_secret",
            "details": {
                "rotated_at": now.isoformat(),
                "grace_until": (now + JWT_ROTATION_GRACE).isoformat(),
            },
            "created_at": now,
        })
        logger.info(
            f"JWT secret rotated. Previous secret honoured until {now + JWT_ROTATION_GRACE}"
        )
    except Exception as e:
        logger.exception(f"rotate_jwt_secret_if_due failed: {e}")



def serialize_doc(doc):
    if doc is None:
        return None
    doc = dict(doc)
    if '_id' in doc:
        doc['id'] = str(doc['_id'])
        del doc['_id']
    return doc

async def send_email(to_email: str, subject: str, html_body: str, category: str = "transactional") -> bool:
    """Send email via SMTP with 3-attempt retry on transient failures.

    `category` selects which mailbox we send from:
      - "transactional" (default) → info@…   (welcome, password reset, payment,
        status updates, driver approval/decline).
      - "support" → support@…  (admin replies, dispute chat notifications).

    Reply-To always points to SMTP_REPLY_TO (support@) so users land in the
    support inbox when they reply, regardless of which mailbox sent it.

    Returns True on success, False if all retries fail. Callers that need
    at-least-once semantics (e.g. the notification-email sweeper) must gate
    their side-effects on this return value.
    """
    # Pick credentials based on category.
    if category == "support":
        from_addr = SMTP_SUPPORT_USERNAME
        username = SMTP_SUPPORT_USERNAME
        password = SMTP_SUPPORT_PASSWORD
    else:
        from_addr = SMTP_INFO_USERNAME
        username = SMTP_INFO_USERNAME
        password = SMTP_INFO_PASSWORD

    # Sanity check — if credentials aren't configured, log and bail
    # gracefully without raising (preserves prior best-effort behaviour).
    if not username or not password:
        logger.error(f"SMTP credentials missing for category={category}; skipping email to {to_email}")
        return False

    def _send():
        msg = MIMEMultipart('alternative')
        msg['Subject'] = subject
        msg['From'] = f"{SMTP_FROM_NAME} <{from_addr}>"
        msg['To'] = to_email
        if SMTP_REPLY_TO:
            msg['Reply-To'] = SMTP_REPLY_TO
        html_part = MIMEText(html_body, 'html')
        msg.attach(html_part)
        if SMTP_USE_SSL:
            # Port 465 — implicit TLS, no starttls.
            with smtplib.SMTP_SSL(SMTP_SERVER, SMTP_PORT, timeout=20) as server:
                server.login(username, password)
                server.sendmail(from_addr, to_email, msg.as_string())
        else:
            # Port 587 / 25 — explicit TLS via starttls.
            with smtplib.SMTP(SMTP_SERVER, SMTP_PORT, timeout=20) as server:
                server.starttls()
                server.login(username, password)
                server.sendmail(from_addr, to_email, msg.as_string())

    # Retry policy: 3 attempts with 1s / 2s / 5s back-off. We only retry on
    # transient network/SSL errors — permanent errors (auth failure, bad
    # recipient) are surfaced immediately so we don't stall the sweeper.
    delays = [1.0, 2.0, 5.0]
    last_exc: Optional[Exception] = None
    for attempt in range(3):
        try:
            await asyncio.get_event_loop().run_in_executor(None, _send)
            logger.info(f"Email sent via {category} mailbox to {to_email}: {subject}")
            return True
        except (
            ssl.SSLError,
            smtplib.SMTPServerDisconnected,
            smtplib.SMTPConnectError,
            ConnectionResetError,
            ConnectionError,
            TimeoutError,
            socket.timeout,
            OSError,
        ) as e:
            last_exc = e
            logger.warning(
                f"Transient SMTP failure to {to_email} (attempt {attempt + 1}/3): {e}"
            )
            if attempt < 2:
                await asyncio.sleep(delays[attempt])
            continue
        except smtplib.SMTPResponseException as e:
            # 4xx codes are transient; 5xx are permanent.
            last_exc = e
            code = getattr(e, "smtp_code", 0)
            if 400 <= code < 500 and attempt < 2:
                logger.warning(
                    f"Transient SMTP {code} to {to_email} (attempt {attempt + 1}/3): {e}"
                )
                await asyncio.sleep(delays[attempt])
                continue
            logger.error(f"Permanent SMTP {code} to {to_email}: {e}")
            return False
        except Exception as e:
            # Anything else — treat as permanent (bad payload, coding error).
            logger.error(f"Failed to send email to {to_email}: {e}")
            return False

    logger.error(
        f"Failed to send email to {to_email} after 3 attempts: {last_exc}"
    )
    return False


def email_template(title: str, body: str, cta_text: str = "", cta_url: str = "") -> str:
    """Generate HTML email template with Mover branding."""
    cta_html = ""
    if cta_text and cta_url:
        cta_html = f'<a href="{cta_url}" style="display:inline-block;padding:12px 24px;background:#16A34A;color:#fff;text-decoration:none;border-radius:8px;font-weight:bold;margin-top:16px;">{cta_text}</a>'
    return f"""
    <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;background:#f9fafb;padding:0;">
        <div style="background:#16A34A;padding:24px;text-align:center;">
            <h1 style="color:#fff;margin:0;font-size:28px;">Mover</h1>
        </div>
        <div style="padding:32px 24px;background:#fff;">
            <h2 style="color:#111827;margin-top:0;">{title}</h2>
            <div style="color:#374151;font-size:15px;line-height:1.6;">{body}</div>
            <div style="text-align:center;margin-top:24px;">{cta_html}</div>
        </div>
        <div style="padding:16px 24px;text-align:center;color:#6b7280;font-size:12px;">
            <p>&copy; 2025 Mover. All rights reserved.</p>
        </div>
    </div>
    """

# ============== COUNTRIES AND CURRENCIES DATA ==============
# Country → currency + provinces lookup. Extracted to `data/countries.py`
# as the first step of the routers split so external modules (e.g.
# `routers/countries.py`) can share a single source of truth without
# importing this monolith. This re-export keeps every existing
# `COUNTRIES_DATA[...]` reference inside server.py working unchanged.
from data.countries import COUNTRIES_DATA  # noqa: E402


# ============== EXCHANGE RATE HELPER ==============
# Live rates fetched from open.er-api.com (free, key-less). Cached in-process for
# 1 hour. All conversions go through ZAR (the platform billing currency) so the
# helper always returns "1 <currency> = X ZAR". A missing currency returns 1.0.

_RATES_CACHE: Dict[str, Any] = {"fetched_at": 0, "to_zar": {"ZAR": 1.0}}


async def _refresh_rates_if_stale() -> None:
    """Hit the free ExchangeRate-API community endpoint once per hour."""
    import time as _time
    now = _time.time()
    if now - _RATES_CACHE["fetched_at"] < 3600 and "ZAR" in _RATES_CACHE["to_zar"] and len(_RATES_CACHE["to_zar"]) > 1:
        return
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            resp = await client.get("https://open.er-api.com/v6/latest/USD")
            if resp.status_code == 200:
                data = resp.json()
                rates_usd = data.get("rates", {}) or {}
                usd_per_zar = rates_usd.get("ZAR")
                if isinstance(usd_per_zar, (int, float)) and usd_per_zar > 0:
                    to_zar = {"ZAR": 1.0}
                    for code, r_usd in rates_usd.items():
                        if not isinstance(r_usd, (int, float)) or r_usd <= 0:
                            continue
                        to_zar[code] = usd_per_zar / r_usd
                    _RATES_CACHE["to_zar"] = to_zar
                    _RATES_CACHE["fetched_at"] = now
    except Exception as e:
        logger.warning(f"Exchange rate fetch failed, keeping previous cache: {e}")


async def convert_to_zar(amount: float, from_currency: str) -> float:
    """Convert an amount from any currency to ZAR. Returns the same amount if
    the currency is already ZAR or unknown (so we never silently zero-out)."""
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
    """Convert a ZAR amount to any target currency."""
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

# ============== PYDANTIC MODELS ==============
class UserRegister(BaseModel):
    full_name: str
    surname: str
    email: EmailStr
    physical_address: str
    country: str
    province: str
    password: str
    user_type: str  # 'user' or 'driver'
    terms_accepted: bool
    phone: Optional[str] = None

class UserLogin(BaseModel):
    email: EmailStr
    password: str

class DriverVerification(BaseModel):
    vehicle_type: str
    bus_seats: Optional[str] = None
    bakkie_size: Optional[str] = None
    license_doc: Optional[str] = None      # base64 — optional for partial saves
    roadworthy_doc: Optional[str] = None   # base64
    police_clearance_doc: Optional[str] = None  # base64
    id_doc: Optional[str] = None           # base64
    profile_photo: Optional[str] = None    # base64
    phone: Optional[str] = None
    license_plate: Optional[str] = None
    vehicle_photo: Optional[str] = None    # base64

class FleetRegistration(BaseModel):
    company_name: str
    cipc: str
    vehicles_count: int
    vehicle_types: List[str]

class JobCreate(BaseModel):
    item_type: str  # rubble_removal, furniture_moving, long_distance, boxes, construction_materials, office_equipment, people, other
    pickup_location: str
    pickup_lat: Optional[float] = None
    pickup_lng: Optional[float] = None
    dropoff_location: str
    dropoff_lat: Optional[float] = None
    dropoff_lng: Optional[float] = None
    pickup_date: str
    pickup_time: str
    vehicle_type: str  # van, truck, bus, small_vehicle, bakkie
    bus_seats: Optional[str] = None
    bakkie_size: Optional[str] = None
    additional_info: Optional[str] = None
    is_fragile: bool = False
    photos: List[str] = []  # base64 encoded
    # Bus / Small Vehicle specific fields
    trip_type: Optional[str] = None  # short_trip, long_distance
    number_of_people: Optional[str] = None
    trip_direction: Optional[str] = None  # one_way, return
    travel_days: Optional[str] = None
    return_date: Optional[str] = None
    special_requests: Optional[str] = None

class JobUpdate(BaseModel):
    item_type: Optional[str] = None
    pickup_location: Optional[str] = None
    pickup_lat: Optional[float] = None
    pickup_lng: Optional[float] = None
    dropoff_location: Optional[str] = None
    dropoff_lat: Optional[float] = None
    dropoff_lng: Optional[float] = None
    pickup_date: Optional[str] = None
    pickup_time: Optional[str] = None
    vehicle_type: Optional[str] = None
    bus_seats: Optional[str] = None
    bakkie_size: Optional[str] = None
    additional_info: Optional[str] = None
    is_fragile: Optional[bool] = None
    photos: Optional[List[str]] = None
    # Bus / Small Vehicle specific fields (mirror JobCreate so an "edit" round
    # trip never loses information that was set during creation).
    trip_type: Optional[str] = None
    number_of_people: Optional[str] = None
    trip_direction: Optional[str] = None
    travel_days: Optional[str] = None
    return_date: Optional[str] = None
    special_requests: Optional[str] = None

class QuoteCreate(BaseModel):
    job_id: str
    amount: float
    message: Optional[str] = None
    # Optional labour headcount — the number of extra people the driver is
    # bringing to help with the job. Surfaced to the customer alongside the
    # quote so they can factor manpower into their decision. 0/None means
    # "just the driver".
    labour: Optional[int] = None

class QuoteUpdate(BaseModel):
    amount: float
    message: Optional[str] = None
    labour: Optional[int] = None

class ChatMessage(BaseModel):
    job_id: str
    message: str

class WithdrawalRequest(BaseModel):
    amount: float

class RefundRequest(BaseModel):
    job_id: str
    reason: str

class WalletRefundRequest(BaseModel):
    bank_name: str
    account_holder: str
    account_number: str
    branch_code: Optional[str] = None

class BankDetails(BaseModel):
    bank_name: str
    account_number: str
    account_holder: str
    branch_code: Optional[str] = None

class AdminCreate(BaseModel):
    email: EmailStr
    password: str
    role: str  # support, finance, full_access

class SuggestionCreate(BaseModel):
    message: str
    suggestion_type: str  # suggestion or complaint

class DriverRating(BaseModel):
    rating: int  # 1-5
    comment: Optional[str] = None

class ForgotPasswordRequest(BaseModel):
    email: str

class ResetPasswordRequest(BaseModel):
    email: str
    code: str
    new_password: str


# ============== AUTH ENDPOINTS ==============
@api_router.post("/auth/register")
@limiter.limit("3/minute")
async def register(request: Request, data: UserRegister):
    if not data.terms_accepted:
        raise HTTPException(status_code=400, detail="You must accept the terms and conditions")
    
    email = data.email.strip().lower()
    
    existing = await _find_by_email(email)
    if existing:
        raise HTTPException(status_code=400, detail="Email already registered")
    
    country_data = COUNTRIES_DATA.get(data.country, {"currency": "USD", "symbol": "$"})
    
    # Email verification — every new account gets a 6-digit code that must
    # be confirmed before they can log in. Sent from info@wheelymovers.org.
    import random
    verification_code = f"{random.randint(0, 999999):06d}"
    verification_expires = datetime.utcnow() + timedelta(hours=24)
    
    user_doc = {
        "full_name": data.full_name.strip(),
        "surname": data.surname.strip(),
        "email": email,
        "physical_address": data.physical_address,
        "country": data.country,
        "province": data.province,
        "password": get_password_hash(data.password),
        "user_type": data.user_type,
        "terms_accepted": data.terms_accepted,
        "currency": country_data["currency"],
        "currency_symbol": country_data["symbol"],
        "created_at": datetime.utcnow(),
        "is_verified": data.user_type == "user",  # Users are auto-verified, drivers need verification
        "verification_status": "approved" if data.user_type == "user" else "pending",
        # NEW: account-email verification fields (separate from the driver's
        # document verification). Both users AND drivers must verify their
        # email before they can log in.
        "email_verified": False,
        "email_verification_code": verification_code,
        "email_verification_expires_at": verification_expires,
        "email_verification_attempts": 0,
        "profile_photo": None,
        "phone": data.phone,
        "wallet_balance": 0.0,
        "credits": 0.0,
        "is_blocked": False,
        "blocked_until": None,
        "rating": 0.0,
        "total_ratings": 0,
        "notifications": [],
        # Session versioning — incremented by "Log out from all devices" to
        # instantly revoke every outstanding 90-day token for this account.
        "token_version": 0,
    }
    
    if data.user_type == "driver":
        user_doc.update({
            "vehicle_type": None,
            "bus_seats": None,
            "verification_docs": None,
            "available_balance": 0.0,
            "pending_balance": 0.0,
            "total_revenue": 0.0,
            "bank_details": None,
            "fleet_info": None
        })
    
    result = await _user_col(data.user_type).insert_one(user_doc)
    user_doc['id'] = str(result.inserted_id)
    
    # Send verification email FIRST. The full welcome email is sent only
    # after the user confirms their address via POST /auth/verify-email.
    verify_body = f"""
        <p>Hi {data.full_name},</p>
        <p>Welcome to Mover! To finish creating your account, please confirm
        your email address by entering this code in the app:</p>
        <div style="background:#16A34A;color:#FFFFFF;font-size:28px;
                    font-weight:700;letter-spacing:6px;text-align:center;
                    padding:18px;border-radius:8px;margin:20px 0;">
            {verification_code}
        </div>
        <p>This code expires in 24 hours. If you didn't sign up for Mover,
        you can safely ignore this email.</p>
    """
    asyncio.create_task(send_email(
        email,
        "Verify your Mover account",
        email_template("Verify your email", verify_body),
        category="transactional",
    ))
    
    # Do NOT issue an access token yet — the account must be verified first.
    return {
        "message": "Registration successful — please verify your email.",
        "requires_email_verification": True,
        "email": email,
        "user_type": data.user_type,
    }


# ─── Email verification ─────────────────────────────────────────────────
class EmailVerifyRequest(BaseModel):
    email: EmailStr
    code: str


class EmailResendRequest(BaseModel):
    email: EmailStr


@api_router.post("/auth/verify-email")
@limiter.limit("10/minute")
async def verify_email(request: Request, data: EmailVerifyRequest):
    """Confirm the 6-digit code emailed to the user at registration.

    On success: flips `email_verified` to True, clears the code, issues a
    fresh auth token, and fires off the post-verification welcome email.
    """
    email = data.email.strip().lower()
    code = (data.code or "").strip()
    user = await _find_by_email(email)
    if not user:
        raise HTTPException(status_code=404, detail="Account not found")
    if user.get("email_verified"):
        # Already verified — idempotent success so the frontend can continue.
        token = await create_user_session_token(user)
        return {"message": "Email already verified", "token": token}
    
    expected = user.get("email_verification_code") or ""
    expires_at = user.get("email_verification_expires_at")
    if not expected:
        raise HTTPException(status_code=400, detail="No verification code on file. Please request a new one.")
    if isinstance(expires_at, datetime) and datetime.utcnow() > expires_at:
        raise HTTPException(status_code=400, detail="Verification code has expired. Please request a new one.")
    
    attempts = int(user.get("email_verification_attempts") or 0)
    if attempts >= 6:
        raise HTTPException(status_code=429, detail="Too many incorrect attempts. Please request a new code.")
    
    if code != expected:
        await _user_col(user["user_type"]).update_one(
            {"_id": user["_id"]},
            {"$inc": {"email_verification_attempts": 1}}
        )
        raise HTTPException(status_code=400, detail="Incorrect verification code")
    
    await _user_col(user["user_type"]).update_one(
        {"_id": user["_id"]},
        {
            "$set": {"email_verified": True, "email_verified_at": datetime.utcnow()},
            "$unset": {
                "email_verification_code": "",
                "email_verification_expires_at": "",
                "email_verification_attempts": "",
            },
        }
    )
    
    # Now (and only now) send the proper welcome email.
    welcome_body = f"""
        <p>Hi {user.get('full_name', '')},</p>
        <p>Your email is verified — welcome to Mover! Your account is ready.</p>
        <p><strong>Account Type:</strong> {'Moving Customer' if user['user_type'] == 'user' else 'Driver'}</p>
        <p><strong>Location:</strong> {user.get('province', '')}, {user.get('country', '')}</p>
        {'<p>As a driver, please complete your verification documents in the app to start receiving jobs.</p>' if user['user_type'] == 'driver' else '<p>You can now start posting jobs and getting quotes from nearby drivers!</p>'}
    """
    asyncio.create_task(send_email(
        email,
        "Welcome to Mover!",
        email_template("Welcome to Mover!", welcome_body),
        category="transactional",
    ))
    
    token = await create_user_session_token(user)
    return {
        "message": "Email verified successfully",
        "token": token,
        "user": {
            "id": str(user['_id']),
            "email": user['email'],
            "full_name": user['full_name'],
            "user_type": user['user_type'],
            "is_verified": user.get('is_verified', False),
            "verification_status": user.get('verification_status', 'pending'),
            "country": user.get('country'),
            "province": user.get('province'),
            "currency": user.get('currency', 'USD'),
            "currency_symbol": user.get('currency_symbol', '$'),
        },
    }


@api_router.post("/auth/resend-verification")
@limiter.limit("3/minute")
async def resend_verification(request: Request, data: EmailResendRequest):
    """Generate a new verification code and email it. Rate-limited."""
    email = data.email.strip().lower()
    user = await _find_by_email(email)
    if not user:
        # Don't leak whether the email exists.
        return {"message": "If the address exists, a new code has been sent."}
    if user.get("email_verified"):
        return {"message": "This email is already verified."}
    
    import random
    new_code = f"{random.randint(0, 999999):06d}"
    await _user_col(user["user_type"]).update_one(
        {"_id": user["_id"]},
        {"$set": {
            "email_verification_code": new_code,
            "email_verification_expires_at": datetime.utcnow() + timedelta(hours=24),
            "email_verification_attempts": 0,
        }}
    )
    
    body = f"""
        <p>Hi {user.get('full_name', '')},</p>
        <p>Here's a fresh verification code for your Mover account:</p>
        <div style="background:#16A34A;color:#FFFFFF;font-size:28px;
                    font-weight:700;letter-spacing:6px;text-align:center;
                    padding:18px;border-radius:8px;margin:20px 0;">
            {new_code}
        </div>
        <p>Expires in 24 hours.</p>
    """
    asyncio.create_task(send_email(
        email,
        "Your new Mover verification code",
        email_template("Verify your email", body),
        category="transactional",
    ))
    return {"message": "A new code has been sent."}

@api_router.post("/auth/login")
@limiter.limit("5/minute")
async def login(request: Request, data: UserLogin):
    email = data.email.strip().lower()
    password = data.password.strip()
    
    logger.info(f"Login attempt for email: {email}")
    
    user = await _find_by_email(email)
    if not user:
        # Also check admins collection - redirect hint
        admin = await db.admins.find_one({"email": email})
        if admin:
            raise HTTPException(status_code=401, detail="This is an admin account. Please use the Admin Login page.")
        raise HTTPException(status_code=401, detail="Invalid email or password")
    
    if not verify_password(password, user['password']):
        raise HTTPException(status_code=401, detail="Invalid email or password")
    
    # Block login until the user has confirmed their email address. Existing
    # accounts that pre-date this feature (`email_verified` missing) are
    # treated as verified to avoid locking out everyone retroactively.
    if user.get("email_verified") is False:
        raise HTTPException(
            status_code=403,
            detail={
                "message": "Please verify your email before signing in.",
                "requires_email_verification": True,
                "email": user.get("email"),
            },
        )
    
    if user.get("is_blocked"):
        blocked_until = user.get("blocked_until")
        if blocked_until and datetime.utcnow() < blocked_until:
            raise HTTPException(status_code=403, detail=f"Account blocked until {blocked_until}")
        elif blocked_until and datetime.utcnow() >= blocked_until:
            await _user_col(user["user_type"]).update_one({"_id": user["_id"]}, {"$set": {"is_blocked": False, "blocked_until": None}})
    
    token = await create_user_session_token(user)
    # Increment login_count for the review-prompt cadence (every 5 logins)
    await _user_col(user["user_type"]).update_one(
        {"_id": user["_id"]},
        {"$inc": {"login_count": 1}},
    )
    return {"token": token, "user": build_session_user_payload(user)}


def build_session_user_payload(user: dict) -> dict:
    """User object returned alongside a session token (password + Google login)."""
    # A driver counts as "has uploaded documents" once verification_docs exists
    # and has at least one populated field, OR verification_submitted_at is set.
    vdocs = user.get('verification_docs') or {}
    verification_docs_uploaded = bool(
        user.get('verification_submitted_at') or any((vdocs or {}).values())
    )
    return {
        "id": str(user['_id']),
        "email": user['email'],
        "full_name": user['full_name'],
        "surname": user.get('surname', ''),
        "user_type": user['user_type'],
        "is_verified": user.get('is_verified', False),
        "verification_status": user.get('verification_status', 'pending'),
        "verification_docs_uploaded": verification_docs_uploaded,
        "decline_reason": user.get('decline_reason'),
        "country": user['country'],
        "province": user['province'],
        "currency": user.get('currency', 'USD'),
        "currency_symbol": user.get('currency_symbol', '$'),
        "profile_photo": user.get('profile_photo'),
        "rating": user.get('rating', 0),
        "vehicle_type": user.get('vehicle_type'),
        "bus_seats": user.get('bus_seats')
    }


# ─── Google sign-in (Emergent managed) ──────────────────────────────────
# Flow: the app sends the one-time `session_id` from the Google redirect.
# We exchange it with Emergent exactly once, then either sign in the
# existing account (same 90-day JWT + token_version as password login) or
# hand back a short-lived `signup_ticket` so the app can collect the
# details every Mover account needs (role, country, province, terms).
EMERGENT_SESSION_DATA_URL = "https://demobackend.emergentagent.com/auth/v1/env/oauth/session-data"
GOOGLE_SIGNUP_TICKET_TTL = timedelta(minutes=30)


class GoogleSessionRequest(BaseModel):
    session_id: str
    user_type: Optional[str] = None  # 'user' | 'driver' when started from sign-up


class GoogleCompleteRequest(BaseModel):
    signup_ticket: str
    user_type: str
    full_name: str
    surname: str
    physical_address: str
    country: str
    province: str
    phone: Optional[str] = None
    terms_accepted: bool


@api_router.post("/auth/session")
@limiter.limit("10/minute")
async def google_session(request: Request, data: GoogleSessionRequest):
    session_id = (data.session_id or "").strip()
    if not session_id:
        raise HTTPException(status_code=401, detail="Missing session")
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.get(EMERGENT_SESSION_DATA_URL, headers={"X-Session-ID": session_id})
    except httpx.HTTPError as e:
        logger.warning(f"Google session exchange failed: {e}")
        raise HTTPException(status_code=401, detail="Google sign-in failed. Please try again.")
    if resp.status_code != 200:
        raise HTTPException(status_code=401, detail="Google sign-in expired. Please try again.")

    try:
        profile = resp.json() or {}
    except ValueError:
        raise HTTPException(status_code=401, detail="Google sign-in failed. Please try again.")
    email = (profile.get("email") or "").strip().lower()
    if not email:
        raise HTTPException(status_code=401, detail="Google account has no email address")

    user = await _find_by_email(email)
    if not user:
        if await db.admins.find_one({"email": email}):
            raise HTTPException(status_code=403, detail="Admin accounts must sign in through the admin portal.")
        name = (profile.get("name") or "").strip()
        first, _, rest = name.partition(" ")
        ticket = secrets.token_urlsafe(32)
        now = datetime.utcnow()
        await db.google_pending_signups.insert_one({
            "ticket": ticket,
            "email": email,
            "full_name": first,
            "surname": rest,
            "picture": profile.get("picture"),
            "created_at": now,
            "expires_at": now + GOOGLE_SIGNUP_TICKET_TTL,
        })
        return {
            "requires_profile": True,
            "signup_ticket": ticket,
            "email": email,
            "full_name": first,
            "surname": rest,
            "user_type": data.user_type if data.user_type in ("user", "driver") else None,
        }

    if user.get("is_blocked"):
        blocked_until = user.get("blocked_until")
        if blocked_until and datetime.utcnow() < blocked_until:
            raise HTTPException(status_code=403, detail=f"Account blocked until {blocked_until}")
        elif blocked_until:
            await _user_col(user["user_type"]).update_one({"_id": user["_id"]}, {"$set": {"is_blocked": False, "blocked_until": None}})

    # Google has already confirmed this address, so an account still waiting
    # on its 6-digit code can be marked verified.
    updates: Dict[str, Any] = {"google_linked": True, "last_google_login_at": datetime.utcnow()}
    unset: Dict[str, Any] = {}
    if user.get("email_verified") is False:
        updates.update({"email_verified": True, "email_verified_at": datetime.utcnow()})
        unset = {"email_verification_code": "", "email_verification_expires_at": "", "email_verification_attempts": ""}
    if not user.get("profile_photo") and profile.get("picture"):
        updates["profile_photo"] = profile["picture"]
    op: Dict[str, Any] = {"$set": updates}
    if unset:
        op["$unset"] = unset
    await _user_col(user["user_type"]).update_one({"_id": user["_id"]}, op)
    user.update(updates)
    # Increment login_count for the review-prompt cadence (every 5 logins)
    await _user_col(user["user_type"]).update_one(
        {"_id": user["_id"]},
        {"$inc": {"login_count": 1}},
    )
    token = await create_user_session_token(user)
    return {"token": token, "user": build_session_user_payload(user)}


@api_router.post("/auth/google/complete")
@limiter.limit("10/minute")
async def google_complete_signup(request: Request, data: GoogleCompleteRequest):
    if data.user_type not in ("user", "driver"):
        raise HTTPException(status_code=400, detail="Please choose user or driver")
    if not data.terms_accepted:
        raise HTTPException(status_code=400, detail="You must accept the terms and conditions")
    if not all(v.strip() for v in (data.full_name, data.surname, data.physical_address, data.country, data.province)):
        raise HTTPException(status_code=400, detail="Please fill in all required fields")

    pending = await db.google_pending_signups.find_one_and_delete({"ticket": data.signup_ticket})
    if not pending or pending["expires_at"] < datetime.utcnow():
        raise HTTPException(status_code=401, detail="Sign-up session expired. Please continue with Google again.")
    email = pending["email"]
    if await _find_by_email(email):
        raise HTTPException(status_code=400, detail="Email already registered. Please sign in instead.")

    country_data = COUNTRIES_DATA.get(data.country, {"currency": "USD", "symbol": "$"})
    now = datetime.utcnow()
    user_doc = {
        "full_name": data.full_name.strip(),
        "surname": data.surname.strip(),
        "email": email,
        "physical_address": data.physical_address.strip(),
        "country": data.country,
        "province": data.province,
        # Random unusable password — Google users can set one via "Forgot password".
        "password": get_password_hash(secrets.token_urlsafe(32)),
        "auth_provider": "google",
        "google_linked": True,
        "user_type": data.user_type,
        "terms_accepted": True,
        "currency": country_data["currency"],
        "currency_symbol": country_data["symbol"],
        "created_at": now,
        "is_verified": data.user_type == "user",
        "verification_status": "approved" if data.user_type == "user" else "pending",
        "email_verified": True,
        "email_verified_at": now,
        "profile_photo": pending.get("picture"),
        "phone": data.phone,
        "wallet_balance": 0.0,
        "credits": 0.0,
        "is_blocked": False,
        "blocked_until": None,
        "rating": 0.0,
        "total_ratings": 0,
        "notifications": [],
        "token_version": 0,
    }
    if data.user_type == "driver":
        user_doc.update({
            "vehicle_type": None,
            "bus_seats": None,
            "verification_docs": None,
            "available_balance": 0.0,
            "pending_balance": 0.0,
            "total_revenue": 0.0,
            "bank_details": None,
            "fleet_info": None
        })
    result = await _user_col(data.user_type).insert_one(user_doc)
    user_doc["_id"] = result.inserted_id

    welcome_body = f"""
        <p>Hi {user_doc['full_name']},</p>
        <p>Welcome to Mover! Your account is ready.</p>
        <p><strong>Account Type:</strong> {'Moving Customer' if data.user_type == 'user' else 'Driver'}</p>
        <p><strong>Location:</strong> {data.province}, {data.country}</p>
        {'<p>As a driver, please complete your verification documents in the app to start receiving jobs.</p>' if data.user_type == 'driver' else '<p>You can now start posting jobs and getting quotes from nearby drivers!</p>'}
    """
    asyncio.create_task(send_email(
        email,
        "Welcome to Mover!",
        email_template("Welcome to Mover!", welcome_body),
        category="transactional",
    ))

    token = await create_user_session_token(user_doc)
    return {"token": token, "user": build_session_user_payload(user_doc)}


@api_router.post("/auth/logout-everywhere")
async def logout_everywhere(current_user: dict = Depends(get_current_user)):
    """Revoke every outstanding session for the calling user/driver.

    Increments the user's `token_version`; any JWT with a `tv` claim older
    than the new version will be rejected by `get_current_user`. The
    caller's current token also stops working, which is intentional — the
    client is expected to clear local storage and send the user back to
    the login screen immediately after this call succeeds.

    Admins cannot use this endpoint because admin tokens don't carry a
    version claim; admin sessions are 7-day short-lived by design.
    """
    if current_user["user_type"] not in ("user", "driver"):
        raise HTTPException(
            status_code=403,
            detail="Only users and drivers can revoke sessions. Admins should sign out normally.",
        )
    try:
        oid = ObjectId(current_user["user_id"])
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid user id")

    now = datetime.utcnow()
    res = await _user_col(current_user["user_type"]).update_one(
        {"_id": oid},
        {
            "$inc": {"token_version": 1},
            "$set": {"token_version_bumped_at": now},
        },
    )
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Account not found")

    # Audit trail so the user (and support) can see when a global sign-out
    # happened — useful if the user is investigating a suspected hijack.
    try:
        await db.audit_logs.insert_one({
            "actor_id": current_user["user_id"],
            "actor_type": current_user["user_type"],
            "action": "logout_everywhere",
            "entity": "user",
            "entity_id": current_user["user_id"],
            "details": {},
            "created_at": now,
        })
    except Exception:
        pass

    return {
        "message": "All sessions revoked. You'll need to sign in again on every device.",
        "revoked_at": now.isoformat(),
    }


ADMIN_PASSWORD_MAX_AGE = timedelta(days=90)
ADMIN_PASSWORD_WARN_WINDOW = timedelta(days=7)


def _admin_password_age(admin: dict) -> timedelta:
    """Return the age of the admin's current password. Missing timestamp is
    treated as 'just now' so pre-existing accounts get a grace period on
    first observation (we stamp them at login time below)."""
    ts = admin.get("password_last_changed_at")
    if isinstance(ts, datetime):
        return datetime.utcnow() - ts
    # Backfill lazily on next login (in admin_login below) so we don't
    # force-expire everyone the first time the feature ships.
    return timedelta(seconds=0)


@api_router.post("/auth/admin/login")
@limiter.limit("3/minute")
async def admin_login(request: Request, data: UserLogin):
    email = data.email.strip().lower()
    password = data.password.strip()
    
    email = email.lower().strip()
    logger.info(f"Admin login attempt for email: {email}")
    
    admin = await db.admins.find_one({"email": email})
    
    if not admin or not verify_password(password, admin['password']):
        raise HTTPException(status_code=401, detail="Invalid admin credentials")

    # Lazy back-fill: if the account has no `password_last_changed_at`
    # (pre-feature account), stamp it now so the 90-day clock starts fresh
    # instead of instantly expiring the account.
    if not isinstance(admin.get("password_last_changed_at"), datetime):
        await db.admins.update_one(
            {"_id": admin["_id"]},
            {"$set": {"password_last_changed_at": datetime.utcnow()}},
        )
        admin["password_last_changed_at"] = datetime.utcnow()

    # If the password is older than the max age, force a change before we
    # hand out a full session token. We return a short-lived
    # `password_change_token` scoped to the change endpoint.
    age = _admin_password_age(admin)
    if age >= ADMIN_PASSWORD_MAX_AGE:
        change_token = create_access_token(
            {
                "user_id": str(admin["_id"]),
                "user_type": "admin_pw_change",
                "role": admin.get("role", "support"),
                "scope": "password_change",
            },
            expires_delta=timedelta(minutes=15),
        )
        return {
            "must_change_password": True,
            "reason": "password_expired",
            "password_change_token": change_token,
            "admin": {
                "id": str(admin["_id"]),
                "email": admin["email"],
                "role": admin["role"],
            },
        }

    token = create_access_token({"user_id": str(admin['_id']), "user_type": "admin", "role": admin['role']})
    
    days_until_expiry = max(0, (ADMIN_PASSWORD_MAX_AGE - age).days)
    return {
        "token": token,
        "admin": {
            "id": str(admin['_id']),
            "email": admin['email'],
            "role": admin['role']
        },
        # Non-blocking hint the frontend can render as a banner when the
        # password is nearing expiry.
        "password_expires_in_days": days_until_expiry,
    }


class AdminChangePasswordRequest(BaseModel):
    admin_id: Optional[str] = None
    change_token: Optional[str] = None
    current_password: str
    new_password: str


@api_router.post("/auth/admin/change-password")
async def admin_change_password(data: AdminChangePasswordRequest, credentials: HTTPAuthorizationCredentials = Depends(security)):
    """Change an admin's password. Two flows are supported:
    1. Post-expiry: caller has a `password_change_token` from admin_login,
       does NOT yet have a full session. `admin_id + change_token` in body.
    2. Self-service: caller is already authenticated as admin and passes
       their bearer token in Authorization; body has current+new password.
    Rejects reused passwords and passwords shorter than 10 chars.
    """
    if len(data.new_password) < 10:
        raise HTTPException(status_code=400, detail="Password must be at least 10 characters")
    if data.new_password == data.current_password:
        raise HTTPException(status_code=400, detail="New password must differ from the current password")

    admin: Optional[dict] = None
    # Flow 1 — bring your own change_token (post-expiry).
    if data.change_token:
        for secret in _iter_jwt_verification_secrets():
            try:
                payload = jwt.decode(data.change_token, secret, algorithms=[JWT_ALGORITHM])
                if payload.get("scope") != "password_change":
                    continue
                admin = await db.admins.find_one({"_id": ObjectId(payload["user_id"])})
                if admin:
                    break
            except jwt.InvalidTokenError:
                continue
        if not admin:
            raise HTTPException(status_code=401, detail="Invalid or expired change token")
    else:
        # Flow 2 — regular admin session.
        if not credentials:
            raise HTTPException(status_code=401, detail="Not authenticated")
        current_user = await get_current_user(credentials)
        if current_user["user_type"] != "admin":
            raise HTTPException(status_code=403, detail="Admin access required")
        admin = await db.admins.find_one({"_id": ObjectId(current_user["user_id"])})
        if not admin:
            raise HTTPException(status_code=404, detail="Admin not found")

    if not verify_password(data.current_password, admin["password"]):
        raise HTTPException(status_code=401, detail="Current password is incorrect")

    now = datetime.utcnow()
    await db.admins.update_one(
        {"_id": admin["_id"]},
        {"$set": {
            "password": get_password_hash(data.new_password),
            "password_last_changed_at": now,
        }, "$unset": {"password_warned_at": ""}},
    )
    await db.audit_logs.insert_one({
        "actor_id": str(admin["_id"]),
        "actor_type": "admin",
        "action": "admin_password_changed",
        "entity": "admin",
        "entity_id": str(admin["_id"]),
        "details": {"self_service": data.change_token is None},
        "created_at": now,
    })
    # Notify the admin that the password was changed.
    try:
        asyncio.create_task(send_email(
            admin["email"],
            "Mover Admin — password changed",
            email_template(
                "Password changed",
                f"<p>Hi,</p><p>Your Mover admin password was just changed. "
                f"If this wasn't you, contact the Mover security team immediately.</p>"
                f"<p><em>Time:</em> {now.isoformat()} UTC</p>"
            ),
            category="transactional",
        ))
    except Exception:
        pass

    # Hand back a fresh full session token so the caller doesn't need a
    # second round-trip.
    new_token = create_access_token(
        {"user_id": str(admin["_id"]), "user_type": "admin", "role": admin["role"]},
    )
    return {
        "message": "Password changed successfully",
        "token": new_token,
        "admin": {
            "id": str(admin["_id"]),
            "email": admin["email"],
            "role": admin["role"],
        },
    }


@api_router.post("/auth/forgot-password")
@limiter.limit("3/15minutes")
async def forgot_password(request: Request, data: ForgotPasswordRequest):
    """Send a 6-digit reset code to user's email."""
    user = await _find_by_email(data.email.lower().strip())
    if not user:
        # Don't reveal if email exists or not for security
        return {"message": "If the email is registered, a reset code has been sent."}
    
    # Generate 6-digit code
    import random
    code = str(random.randint(100000, 999999))
    expires_at = datetime.utcnow() + timedelta(minutes=15)
    
    # Store the reset code
    await db.password_resets.delete_many({"email": data.email.lower().strip()})
    await db.password_resets.insert_one({
        "email": data.email.lower().strip(),
        "code": code,
        "expires_at": expires_at,
        "created_at": datetime.utcnow()
    })
    
    logger.info(f"Password reset code for {data.email}: {code}")
    
    # Try to send email (may fail silently if SMTP not configured)
    asyncio.create_task(send_email(
        data.email,
        "Mover - Password Reset Code",
        f"""
        <h2>Password Reset</h2>
        <p>Your password reset code is:</p>
        <h1 style='color: #16A34A; letter-spacing: 4px;'>{code}</h1>
        <p>This code expires in 15 minutes.</p>
        <p>If you didn't request this, please ignore this email.</p>
        """
    ))
    
    return {"message": "If the email is registered, a reset code has been sent."}

@api_router.post("/auth/reset-password")
async def reset_password(data: ResetPasswordRequest):
    """Verify reset code and set new password."""
    reset_doc = await db.password_resets.find_one({
        "email": data.email.lower().strip(),
        "code": data.code
    })
    
    if not reset_doc:
        raise HTTPException(status_code=400, detail="Invalid reset code")
    
    if reset_doc["expires_at"] < datetime.utcnow():
        await db.password_resets.delete_one({"_id": reset_doc["_id"]})
        raise HTTPException(status_code=400, detail="Reset code has expired. Please request a new one.")
    
    if len(data.new_password) < 6:
        raise HTTPException(status_code=400, detail="Password must be at least 6 characters")
    
    hashed = bcrypt.hashpw(data.new_password.encode('utf-8'), bcrypt.gensalt())

    _acct = await _find_by_email(data.email.lower().strip())
    if _acct:
        await _user_col(_acct["user_type"]).update_one(
            {"_id": _acct["_id"]},
            {"$set": {"password": hashed.decode('utf-8')}}
        )
    
    # Clean up used code
    await db.password_resets.delete_many({"email": data.email.lower().strip()})
    
    return {"message": "Password has been reset successfully. You can now sign in with your new password."}


# ============== USER ENDPOINTS ==============
@api_router.get("/user/profile")
async def get_profile(current_user: dict = Depends(get_current_user)):
    user = await _user_col(current_user["user_type"]).find_one({"_id": ObjectId(current_user["user_id"])})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    return serialize_doc(user)

class ProfileUpdate(BaseModel):
    full_name: Optional[str] = None
    surname: Optional[str] = None
    physical_address: Optional[str] = None
    profile_photo: Optional[str] = None
    vehicle_photo: Optional[str] = None  # base64 image

@api_router.put("/user/profile")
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

@api_router.get("/user/wallet")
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

@api_router.get("/user/notifications")
async def get_notifications(current_user: dict = Depends(get_current_user)):
    user = await _user_col(current_user["user_type"]).find_one({"_id": ObjectId(current_user["user_id"])})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    return {"notifications": user.get("notifications", [])}

@api_router.post("/user/notifications/mark-read")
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

@api_router.post("/user/notifications/clear")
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

_REQUIRED_DOC_KEYS = ["license", "roadworthy", "police_clearance", "id_doc", "profile_photo"]


@api_router.get("/driver/verification")
async def get_verification_status(current_user: dict = Depends(get_current_user)):
    """Return which verification documents have already been uploaded (no base64 payloads)."""
    if current_user["user_type"] != "driver":
        raise HTTPException(status_code=403, detail="Only drivers can access this endpoint")

    driver = await _user_col(current_user["user_type"]).find_one({"_id": ObjectId(current_user["user_id"])})
    if not driver:
        raise HTTPException(status_code=404, detail="Driver not found")

    existing_docs = driver.get("verification_docs") or {}
    docs_present = {k: bool(existing_docs.get(k)) for k in _REQUIRED_DOC_KEYS}
    docs_present["vehicle_photo"] = bool(existing_docs.get("vehicle_photo"))
    all_docs_complete = all(docs_present.get(k, False) for k in _REQUIRED_DOC_KEYS)

    submitted_at = driver.get("verification_submitted_at")
    return {
        "verification_status": driver.get("verification_status", "pending"),
        "docs_present": docs_present,
        "all_docs_complete": all_docs_complete,
        "vehicle_type": driver.get("vehicle_type"),
        "bus_seats": driver.get("bus_seats"),
        "bakkie_size": driver.get("bakkie_size"),
        "phone": driver.get("phone"),
        "license_plate": driver.get("license_plate"),
        "verification_submitted_at": submitted_at.isoformat() if submitted_at else None,
        "decline_reason": driver.get("decline_reason"),
    }


@api_router.post("/driver/verify")
async def submit_verification(data: DriverVerification, current_user: dict = Depends(get_current_user)):
    if current_user["user_type"] != "driver":
        raise HTTPException(status_code=403, detail="Only drivers can submit verification")

    # Fetch existing driver record so we can merge docs instead of overwriting
    driver = await _user_col(current_user["user_type"]).find_one({"_id": ObjectId(current_user["user_id"])})
    existing_docs = driver.get("verification_docs") or {}

    # Were all required docs already present BEFORE this call?
    all_complete_before = all(bool(existing_docs.get(k)) for k in _REQUIRED_DOC_KEYS)

    # Merge: keep existing doc if a new one is not provided
    merged_docs = {
        "license":           data.license_doc            if data.license_doc            is not None else existing_docs.get("license"),
        "roadworthy":        data.roadworthy_doc         if data.roadworthy_doc         is not None else existing_docs.get("roadworthy"),
        "police_clearance":  data.police_clearance_doc   if data.police_clearance_doc   is not None else existing_docs.get("police_clearance"),
        "id_doc":            data.id_doc                 if data.id_doc                 is not None else existing_docs.get("id_doc"),
        "profile_photo":     data.profile_photo          if data.profile_photo          is not None else existing_docs.get("profile_photo"),
        "vehicle_photo":     data.vehicle_photo          if data.vehicle_photo          is not None else existing_docs.get("vehicle_photo"),
    }

    update_fields: dict = {
        "vehicle_type": data.vehicle_type,
        "verification_docs": merged_docs,
        "verification_status": "pending",
        "verification_submitted_at": datetime.utcnow(),
    }
    # Only overwrite optional scalar fields when explicitly provided
    if data.bus_seats is not None:
        update_fields["bus_seats"] = data.bus_seats
    if data.bakkie_size is not None:
        update_fields["bakkie_size"] = data.bakkie_size
    if data.phone is not None:
        update_fields["phone"] = data.phone
    if data.license_plate is not None:
        update_fields["license_plate"] = data.license_plate
    if data.vehicle_photo is not None:
        update_fields["vehicle_photo"] = data.vehicle_photo
    if data.profile_photo is not None:
        # Keep top-level profile_photo in sync with the docs entry
        update_fields["profile_photo"] = data.profile_photo

    await _user_col(current_user["user_type"]).update_one(
        {"_id": ObjectId(current_user["user_id"])},
        {
            "$set": update_fields,
            # Clear any previous decline reason so the driver app doesn't keep
            # showing the "declined" modal after a fresh submission.
            "$unset": {"decline_reason": "", "declined_at": ""},
        }
    )

    # Check completion AFTER the merge
    all_complete_after = all(bool(merged_docs.get(k)) for k in _REQUIRED_DOC_KEYS)
    admin_notified = False

    # Email full-access admins the FIRST time all 5 required documents are present
    if all_complete_after and not all_complete_before:
        driver_name = f"{driver.get('full_name', '')} {driver.get('surname', '')}".strip() or driver.get("email", "Unknown")
        driver_email = driver.get("email", "")
        vehicle = data.vehicle_type
        now_str = datetime.utcnow().strftime("%Y-%m-%d %H:%M UTC")
        admin_body = f"""
            <p>A driver has completed their verification document submission and is awaiting review:</p>
            <table style="border-collapse:collapse;width:100%;margin-top:12px;">
              <tr><td style="padding:8px;border:1px solid #e5e7eb;font-weight:600;">Name</td>
                  <td style="padding:8px;border:1px solid #e5e7eb;">{driver_name}</td></tr>
              <tr><td style="padding:8px;border:1px solid #e5e7eb;font-weight:600;">Email</td>
                  <td style="padding:8px;border:1px solid #e5e7eb;">{driver_email}</td></tr>
              <tr><td style="padding:8px;border:1px solid #e5e7eb;font-weight:600;">Vehicle Type</td>
                  <td style="padding:8px;border:1px solid #e5e7eb;">{vehicle}</td></tr>
              <tr><td style="padding:8px;border:1px solid #e5e7eb;font-weight:600;">Submitted At</td>
                  <td style="padding:8px;border:1px solid #e5e7eb;">{now_str}</td></tr>
            </table>
            <p style="margin-top:16px;">Please log in to the admin panel to review and approve or decline this driver.</p>
        """
        full_access_admins = await db.admins.find(
            {"role": {"$in": ["full_access", "superadmin"]}}
        ).to_list(None)
        for adm in full_access_admins:
            aemail = adm.get("email")
            if aemail:
                asyncio.create_task(send_email(
                    aemail,
                    f"New Driver Verification Submitted — {driver_name}",
                    email_template("Driver Verification Submission", admin_body),
                ))
        admin_notified = True

    docs_present = {k: bool(merged_docs.get(k)) for k in _REQUIRED_DOC_KEYS}
    docs_present["vehicle_photo"] = bool(merged_docs.get("vehicle_photo"))

    msg = (
        "All documents submitted. We will verify in the next 24 to 48 hours."
        if all_complete_after
        else "Documents saved. Please upload the remaining documents to complete your verification."
    )
    return {
        "message": msg,
        "docs_present": docs_present,
        "all_docs_complete": all_complete_after,
        "admin_notified": admin_notified,
    }

@api_router.post("/driver/fleet")
async def register_fleet(data: FleetRegistration, current_user: dict = Depends(get_current_user)):
    if current_user["user_type"] != "driver":
        raise HTTPException(status_code=403, detail="Only drivers can register fleet")
    
    await _user_col(current_user["user_type"]).update_one(
        {"_id": ObjectId(current_user["user_id"])},
        {"$set": {
            "fleet_info": {
                "company_name": data.company_name,
                "cipc": data.cipc,
                "vehicles_count": data.vehicles_count,
                "vehicle_types": data.vehicle_types
            }
        }}
    )
    
    return {"message": "Fleet registered successfully"}

@api_router.put("/driver/bank-details")
async def update_bank_details(data: BankDetails, current_user: dict = Depends(get_current_user)):
    if current_user["user_type"] != "driver":
        raise HTTPException(status_code=403, detail="Only drivers can update bank details")
    
    await _user_col(current_user["user_type"]).update_one(
        {"_id": ObjectId(current_user["user_id"])},
        {"$set": {
            "bank_details": {
                "bank_name": data.bank_name,
                "account_number": data.account_number,
                "account_holder": data.account_holder,
                "branch_code": data.branch_code
            }
        }}
    )
    
    return {"message": "Bank details updated successfully"}

@api_router.get("/driver/available-jobs")
async def get_available_jobs(current_user: dict = Depends(get_current_user)):
    if current_user["user_type"] != "driver":
        raise HTTPException(status_code=403, detail="Only drivers can view available jobs")
    
    driver = await _user_col(current_user["user_type"]).find_one({"_id": ObjectId(current_user["user_id"])})
    if not driver.get("is_verified"):
        raise HTTPException(status_code=403, detail="Only verified drivers can view jobs")
    
    # Get jobs that match driver's location and vehicle type
    jobs = await db.jobs.find({
        "status": {"$in": ["pending", "has_quote"]},
        "country": driver["country"],
        "province": driver["province"],
        "vehicle_type": driver.get("vehicle_type"),
        "accepted_quote_id": None
    }).to_list(100)
    
    return [serialize_doc(job) for job in jobs]


@api_router.get("/driver/late-reports")
async def get_driver_late_reports(current_user: dict = Depends(get_current_user)):
    """Check if the driver has any active late reports that haven't been acknowledged."""
    if current_user["user_type"] != "driver":
        raise HTTPException(status_code=403, detail="Only drivers can view this")
    
    # Find unacknowledged late reports for this driver
    reports = await db.late_reports.find({
        "driver_id": current_user["user_id"],
        "acknowledged": {"$ne": True}
    }).sort("created_at", -1).to_list(10)
    
    result = []
    for report in reports:
        # Get user contact info
        user = await db.users.find_one({"_id": ObjectId(report["user_id"])})
        result.append({
            "id": str(report["_id"]),
            "job_id": report["job_id"],
            "user_name": report.get("user_name", "Unknown"),
            "user_phone": user.get("phone", "") if user else "",
            "created_at": report.get("created_at", "").isoformat() if report.get("created_at") else "",
        })
    
    return result

@api_router.post("/driver/late-reports/{report_id}/acknowledge")
async def acknowledge_late_report(report_id: str, current_user: dict = Depends(get_current_user)):
    """Mark a late report as acknowledged so the modal doesn't show again."""
    if current_user["user_type"] != "driver":
        raise HTTPException(status_code=403, detail="Only drivers can do this")
    
    await db.late_reports.update_one(
        {"_id": ObjectId(report_id), "driver_id": current_user["user_id"]},
        {"$set": {"acknowledged": True}}
    )
    
    return {"message": "Report acknowledged"}

@api_router.get("/driver/my-jobs")
async def get_driver_jobs(current_user: dict = Depends(get_current_user)):
    if current_user["user_type"] != "driver":
        raise HTTPException(status_code=403, detail="Only drivers can view their jobs")
    
    # Only include quotes that are still actionable for the driver. Cancelled
    # quotes (e.g. driver pre-start cancellation) and rejected quotes shouldn't
    # keep the job pinned to the driver's "My Jobs" tab — those jobs are now
    # back in the open pool.
    quotes = await db.quotes.find({
        "driver_id": current_user["user_id"],
        "status": {"$nin": ["cancelled", "rejected"]},
    }).to_list(100)
    job_ids = [ObjectId(q["job_id"]) for q in quotes]
    
    # Exclude completed jobs from dashboard - they go to history
    jobs = await db.jobs.find({
        "_id": {"$in": job_ids},
        "status": {"$ne": "completed"}
    }).to_list(100)
    
    result = []
    for job in jobs:
        job_data = serialize_doc(job)
        quote = next((q for q in quotes if q["job_id"] == str(job["_id"])), None)
        if quote:
            job_data["my_quote"] = serialize_doc(quote)
        result.append(job_data)
    
    return result

@api_router.get("/driver/history")
async def get_driver_history(current_user: dict = Depends(get_current_user)):
    if current_user["user_type"] != "driver":
        raise HTTPException(status_code=403, detail="Only drivers can view history")
    
    # Get all quotes by this driver that are associated with completed jobs
    quotes = await db.quotes.find({
        "driver_id": current_user["user_id"],
        "status": {"$in": ["accepted", "paid", "completed"]}
    }).to_list(100)
    
    job_ids = [ObjectId(q["job_id"]) for q in quotes]
    jobs = await db.jobs.find({
        "_id": {"$in": job_ids},
        "status": "completed"
    }).sort("completed_at", -1).to_list(100)
    
    result = []
    for job in jobs:
        job_data = serialize_doc(job)
        quote = next((q for q in quotes if q["job_id"] == str(job["_id"])), None)
        if quote:
            job_data["my_quote"] = serialize_doc(quote)
        result.append(job_data)
    
    return result

@api_router.post("/driver/withdrawal")
async def request_withdrawal(data: WithdrawalRequest, current_user: dict = Depends(get_current_user)):
    if current_user["user_type"] != "driver":
        raise HTTPException(status_code=403, detail="Only drivers can request withdrawals")
    
    # Check if it's Monday, Tuesday, or Thursday (any time of day).
    # NOTE: The 8am–5pm time window was intentionally removed. Drivers can now
    # request withdrawals at any time on the eligible days; banks still take
    # 3–5 business days to actually transfer funds.
    now = datetime.utcnow()
    if now.weekday() not in [0, 1, 3]:  # Monday=0, Tuesday=1, Thursday=3
        raise HTTPException(status_code=400, detail="Withdrawals only allowed on Mondays, Tuesdays, and Thursdays")
    
    driver = await _user_col(current_user["user_type"]).find_one({"_id": ObjectId(current_user["user_id"])})
    if driver.get("available_balance", 0) < data.amount:
        raise HTTPException(status_code=400, detail="Insufficient balance")
    
    if not driver.get("bank_details"):
        raise HTTPException(status_code=400, detail="Please add bank details first")
    
    withdrawal = {
        "driver_id": current_user["user_id"],
        "driver_name": f"{driver['full_name']} {driver['surname']}",
        "driver_email": driver.get("email", ""),
        "driver_phone": driver.get("phone", ""),
        "driver_vehicle_type": driver.get("vehicle_type", ""),
        "amount": data.amount,
        "currency": driver.get("currency", "USD"),
        "currency_symbol": driver.get("currency_symbol", "$"),
        "bank_details": driver["bank_details"],
        "status": "pending",
        "created_at": datetime.utcnow()
    }
    
    await db.withdrawals.insert_one(withdrawal)
    
    await _user_col(current_user["user_type"]).update_one(
        {"_id": ObjectId(current_user["user_id"])},
        {"$inc": {"available_balance": -data.amount}}
    )
    
    # Add transaction record for withdrawal
    await db.transactions.insert_one({
        "driver_id": current_user["user_id"],
        "type": "withdrawal",
        "amount": data.amount,
        "description": f"Withdrawal request - {driver.get('currency_symbol', '$')}{data.amount:.2f}",
        "status": "pending",
        "created_at": datetime.utcnow()
    })
    
    return {"message": "Withdrawal request submitted"}

@api_router.get("/driver/transactions")
async def get_driver_transactions(current_user: dict = Depends(get_current_user)):
    if current_user["user_type"] != "driver":
        raise HTTPException(status_code=403, detail="Only drivers can view transactions")
    
    transactions = await db.transactions.find({
        "driver_id": current_user["user_id"]
    }).sort("created_at", -1).to_list(100)
    
    return [serialize_doc(t) for t in transactions]

# ============== JOB ENDPOINTS ==============
@api_router.post("/jobs")
async def create_job(data: JobCreate, current_user: dict = Depends(get_current_user)):
    if current_user["user_type"] != "user":
        raise HTTPException(status_code=403, detail="Only users can create jobs")
    
    user = await _user_col(current_user["user_type"]).find_one({"_id": ObjectId(current_user["user_id"])})
    
    job_doc = {
        "user_id": current_user["user_id"],
        "user_name": f"{user['full_name']} {user['surname']}",
        "item_type": data.item_type,
        "pickup_location": data.pickup_location,
        "pickup_lat": data.pickup_lat,
        "pickup_lng": data.pickup_lng,
        "dropoff_location": data.dropoff_location,
        "dropoff_lat": data.dropoff_lat,
        "dropoff_lng": data.dropoff_lng,
        "pickup_date": data.pickup_date,
        "pickup_time": data.pickup_time,
        "vehicle_type": data.vehicle_type,
        "bus_seats": data.bus_seats,
        "bakkie_size": data.bakkie_size,
        "additional_info": data.additional_info,
        "is_fragile": data.is_fragile,
        "photos": data.photos,
        # Bus / Small Vehicle fields
        "trip_type": data.trip_type,
        "number_of_people": data.number_of_people,
        "trip_direction": data.trip_direction,
        "travel_days": data.travel_days,
        "return_date": data.return_date,
        "special_requests": data.special_requests,
        "status": "pending",
        "country": user["country"],
        "province": user["province"],
        "currency": user.get("currency", "USD"),
        "currency_symbol": user.get("currency_symbol", "$"),
        "created_at": datetime.utcnow(),
        "accepted_quote_id": None,
        "assigned_driver_id": None,
        "payment_status": None,
        "payment_reference": None
    }
    
    result = await db.jobs.insert_one(job_doc)
    job_id = str(result.inserted_id)
    
    # Notify nearby drivers matching the job's vehicle type
    drivers = await db.drivers.find({
        "is_verified": True,
        "country": user["country"],
        "province": user["province"],
        "vehicle_type": data.vehicle_type,
        "is_blocked": False
    }).to_list(100)
    
    for driver in drivers:
        notification = {
            "id": str(uuid.uuid4()),
            "type": "new_job",
            "message": f"New {data.item_type.replace('_', ' ')} job available in {user['province']}",
            "job_id": job_id,
            "created_at": datetime.utcnow().isoformat(),
            "read": False
        }
        await db.drivers.update_one(
            {"_id": driver["_id"]},
            {"$push": {"notifications": notification}}
        )
    
    job_doc["id"] = job_id
    return serialize_doc(job_doc)

@api_router.get("/jobs")
async def get_user_jobs(
    status: Optional[str] = None,
    current_user: dict = Depends(get_current_user)
):
    if current_user["user_type"] != "user":
        raise HTTPException(status_code=403, detail="Only users can view their jobs")
    
    query = {"user_id": current_user["user_id"]}
    if status:
        query["status"] = status
    else:
        # By default, exclude completed jobs from the dashboard
        query["status"] = {"$ne": "completed"}
    
    jobs = await db.jobs.find(query).sort("created_at", -1).to_list(100)
    return [serialize_doc(job) for job in jobs]


@api_router.get("/jobs/review-pending")
async def get_review_pending_job(current_user: dict = Depends(get_current_user)):
    """Get a job completed 30+ minutes ago that hasn't been review-prompted yet."""
    thirty_min_ago = datetime.utcnow() - timedelta(minutes=30)

    user_id = current_user["user_id"]
    user_type = current_user["user_type"]

    query = {
        "status": "completed",
        "completed_at": {"$lte": thirty_min_ago},
    }

    if user_type == "user":
        query["user_id"] = user_id
        query["user_review_prompted"] = {"$ne": True}
    elif user_type == "driver":
        query["assigned_driver_id"] = user_id
        query["driver_review_prompted"] = {"$ne": True}
    else:
        return {"job": None}

    job = await db.jobs.find_one(query, sort=[("completed_at", -1)])
    if not job:
        return {"job": None}

    return {"job": {"id": str(job["_id"]), "item_type": job.get("item_type", "")}}


@api_router.post("/jobs/{job_id}/review-prompted")
async def mark_review_prompted(job_id: str, current_user: dict = Depends(get_current_user)):
    """Mark a job as review-prompted for the current user type."""
    user_type = current_user["user_type"]

    update_field = "user_review_prompted" if user_type == "user" else "driver_review_prompted"

    await db.jobs.update_one(
        {"_id": ObjectId(job_id)},
        {"$set": {update_field: True}}
    )

    return {"message": "Review prompted marked"}


@api_router.get("/review-prompt-check")
async def review_prompt_check(current_user: dict = Depends(get_current_user)):
    """
    Return {show: true} when the Rate-the-App modal should be displayed.
    Rules:
      - Never show for admins.
      - Never show if the user has already tapped "Rate Us" (has_rated_app=True).
      - Show when login_count is a positive multiple of 5 (i.e. every 5 logins).
    """
    if current_user["user_type"] not in ("user", "driver"):
        return {"show": False}
    account = await _user_col(current_user["user_type"]).find_one(
        {"_id": ObjectId(current_user["user_id"])},
        {"has_rated_app": 1, "login_count": 1},
    )
    if not account:
        return {"show": False}
    has_rated = account.get("has_rated_app", False)
    count     = account.get("login_count", 0)
    show = bool(not has_rated and count > 0 and count % 5 == 0)
    return {"show": show}


@api_router.post("/mark-app-rated")
async def mark_app_rated(current_user: dict = Depends(get_current_user)):
    """Permanently mark the current user/driver as having rated the app."""
    if current_user["user_type"] not in ("user", "driver"):
        return {"message": "OK"}
    await _user_col(current_user["user_type"]).update_one(
        {"_id": ObjectId(current_user["user_id"])},
        {"$set": {"has_rated_app": True}},
    )
    return {"message": "Thank you for rating the app!"}


@api_router.get("/jobs/{job_id}")
async def get_job(job_id: str, current_user: dict = Depends(get_current_user)):
    try:
        job = await db.jobs.find_one({"_id": ObjectId(job_id)})
    except Exception:
        raise HTTPException(status_code=404, detail="Job not found")
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    
    job_data = serialize_doc(job)
    
    # Get quotes for this job
    quotes = await db.quotes.find({"job_id": job_id}).to_list(50)
    quotes_data = []
    
    for quote in quotes:
        quote_data = serialize_doc(quote)
        driver = await db.drivers.find_one({"_id": ObjectId(quote["driver_id"])})
        if driver:
            quote_data["driver"] = {
                "id": str(driver["_id"]),
                "full_name": driver["full_name"],
                "surname": driver["surname"],
                "profile_photo": driver.get("profile_photo"),
                "rating": driver.get("rating", 0),
                "vehicle_type": driver.get("vehicle_type"),
                "vehicle_photo": driver.get("vehicle_photo"),
                "bus_seats": driver.get("bus_seats")
            }
            # Show full driver details after payment (phone, license plate, vehicle photo)
            if job.get("payment_status") == "paid" and quote.get("status") == "accepted":
                quote_data["driver"]["phone"] = driver.get("phone")
                quote_data["driver"]["license_plate"] = driver.get("license_plate")
                quote_data["driver"]["vehicle_photo"] = driver.get("vehicle_photo")
                quote_data["driver"]["vehicle_registration"] = driver.get("vehicle_registration")
        quotes_data.append(quote_data)
    
    job_data["quotes"] = quotes_data
    
    # Add assigned driver info directly to job data if paid
    if job.get("payment_status") == "paid" and job.get("assigned_driver_id"):
        assigned_driver = await db.drivers.find_one({"_id": ObjectId(job["assigned_driver_id"])})
        if assigned_driver:
            job_data["assigned_driver"] = {
                "id": str(assigned_driver["_id"]),
                "full_name": assigned_driver["full_name"],
                "surname": assigned_driver["surname"],
                "profile_photo": assigned_driver.get("profile_photo"),
                "phone": assigned_driver.get("phone"),
                "license_plate": assigned_driver.get("license_plate"),
                "vehicle_photo": assigned_driver.get("vehicle_photo"),
                "vehicle_type": assigned_driver.get("vehicle_type"),
                "rating": assigned_driver.get("rating", 0),
            }
    
    # Add job poster's contact info for the driver when paid or reported late
    if job.get("payment_status") == "paid" or job.get("reported_late"):
        job_poster = await db.users.find_one({"_id": ObjectId(job["user_id"])})
        if job_poster:
            job_data["job_poster"] = {
                "full_name": job_poster.get("full_name"),
                "surname": job_poster.get("surname"),
                "phone": job_poster.get("phone"),
            }
    
    # Get chat messages if payment is made
    if job.get("payment_status") == "paid":
        messages = await db.messages.find({"job_id": job_id}).sort("created_at", 1).to_list(100)
        job_data["messages"] = [serialize_doc(msg) for msg in messages]
    
    return job_data

@api_router.put("/jobs/{job_id}")
async def update_job(job_id: str, data: JobUpdate, current_user: dict = Depends(get_current_user)):
    job = await db.jobs.find_one({"_id": ObjectId(job_id)})
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    
    if job["user_id"] != current_user["user_id"]:
        raise HTTPException(status_code=403, detail="Not authorized")
    
    if job["status"] != "pending":
        raise HTTPException(status_code=400, detail="Can only edit pending jobs")
    
    update_data = {k: v for k, v in data.dict().items() if v is not None}
    if update_data:
        await db.jobs.update_one({"_id": ObjectId(job_id)}, {"$set": update_data})
    
    return {"message": "Job updated successfully"}

@api_router.delete("/jobs/{job_id}")
async def delete_job(job_id: str, current_user: dict = Depends(get_current_user)):
    job = await db.jobs.find_one({"_id": ObjectId(job_id)})
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    
    if job["user_id"] != current_user["user_id"]:
        raise HTTPException(status_code=403, detail="Not authorized")
    
    if job["status"] != "pending":
        raise HTTPException(status_code=400, detail="Can only delete pending jobs")
    
    await db.jobs.delete_one({"_id": ObjectId(job_id)})
    await db.quotes.delete_many({"job_id": job_id})
    
    return {"message": "Job deleted successfully"}

@api_router.post("/jobs/{job_id}/complete")
async def mark_job_complete(job_id: str, current_user: dict = Depends(get_current_user)):
    job = await db.jobs.find_one({"_id": ObjectId(job_id)})
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    
    if job["user_id"] != current_user["user_id"]:
        raise HTTPException(status_code=403, detail="Not authorized")
    
    if job["status"] != "paid":
        raise HTTPException(status_code=400, detail="Job must be paid first")
    
    await _complete_job_internal(job_id, source="user")
    return {"message": "Job marked as completed"}


async def _recalculate_driver_pending_balance(driver_id: str) -> float:
    """
    Recompute and persist a driver's pending_balance as the sum of driver-side
    earnings for all quotes currently in flight (accepted/paid but not yet
    completed/cancelled/refunded). This avoids floating-point drift from $inc
    operations and ensures pending hits 0 when no in-flight payouts remain.
    """
    if not driver_id:
        return 0.0
    in_flight_quotes = await db.quotes.find({
        "driver_id": driver_id,
        "status": {"$in": ["accepted", "paid"]}
    }).to_list(length=None)

    total_pending = 0.0
    for q in in_flight_quotes:
        job = await db.jobs.find_one({"_id": ObjectId(q["job_id"])})
        if not job:
            continue
        # Only count jobs whose payout has NOT yet been released to available.
        if job.get("status") in ("completed", "cancelled", "refunded"):
            continue
        amount = q.get("amount", 0) or 0
        driver_share = amount - (amount * APP_COMMISSION_RATE)
        total_pending += driver_share

    # Round to 2 dp to avoid float artifacts on the wallet UI.
    total_pending = round(total_pending, 2)
    await db.drivers.update_one(
        {"_id": ObjectId(driver_id)},
        {"$set": {"pending_balance": total_pending}}
    )
    return total_pending


async def _complete_job_internal(job_id: str, source: str = "user"):
    """Mark job complete, move balances, notify driver, write transaction. source = user|auto|admin."""
    job = await db.jobs.find_one({"_id": ObjectId(job_id)})
    if not job or job.get("status") == "completed":
        return False
    
    now = datetime.utcnow()
    update = {"status": "completed", "completed_at": now, "complete_checkbox": True}
    if source == "auto":
        update["auto_completed"] = True
    await db.jobs.update_one({"_id": ObjectId(job_id)}, {"$set": update})
    
    # Move pending balance to available for driver
    quote = await db.quotes.find_one({"job_id": job_id, "status": {"$in": ["accepted", "paid"]}})
    driver_doc = None
    quote_amount = 0.0
    if quote:
        commission = quote["amount"] * APP_COMMISSION_RATE
        driver_amount = quote["amount"] - commission
        quote_amount = quote["amount"]
        # Credit available + revenue. Mark quote completed FIRST so recompute
        # below correctly excludes this job from pending.
        await db.quotes.update_one({"_id": quote["_id"]}, {"$set": {"status": "completed"}})
        await db.drivers.update_one(
            {"_id": ObjectId(quote["driver_id"])},
            {"$inc": {"available_balance": driver_amount, "total_revenue": driver_amount}}
        )
        # Recompute pending from the source of truth (in-flight quotes).
        # If driver has no other in-flight jobs, pending becomes exactly 0.
        await _recalculate_driver_pending_balance(quote["driver_id"])
        
        # Notify driver
        await db.drivers.update_one(
            {"_id": ObjectId(quote["driver_id"])},
            {"$push": {"notifications": {
                "id": str(uuid.uuid4()),
                "type": "job_completed",
                "message": "Job has been marked complete. Payment released to available balance" + (" (auto-completed)." if source == "auto" else "."),
                "job_id": job_id,
                "created_at": now.isoformat(),
                "read": False,
            }}}
        )
        # Transaction
        await db.transactions.insert_one({
            "driver_id": quote["driver_id"],
            "job_id": job_id,
            "type": "earning",
            "amount": driver_amount,
            "description": f"Payment for job #{job_id[:8]}" + (" (auto-completed)" if source == "auto" else ""),
            "created_at": now,
        })

        # Cache driver document for email dispatch below.
        try:
            driver_doc = await db.drivers.find_one({"_id": ObjectId(quote["driver_id"])})
        except Exception:
            driver_doc = None

    # ----- Send completion emails (user + driver) — best-effort, never blocks -----
    try:
        user_doc = await db.users.find_one({"_id": ObjectId(job["user_id"])})
        currency_symbol = job.get("currency_symbol") or "R"
        short_id = job_id[:8]
        source_label = {
            "user": "you marked the job as complete",
            "auto": "the job was auto-completed (3-hour window elapsed)",
            "admin": "an admin marked the job as complete",
        }.get(source, "the job was marked as complete")

        # Email to USER (customer)
        if user_doc and user_doc.get("email"):
            user_name = user_doc.get("full_name") or "there"
            driver_name = (
                f"{driver_doc.get('full_name','')} {driver_doc.get('surname','')}".strip()
                if driver_doc else "your driver"
            ) or "your driver"
            user_body = (
                f"<p>Hi {user_name},</p>"
                f"<p>Great news — <strong>{source_label}</strong> for job <strong>#{short_id}</strong>.</p>"
                f"<p>Your driver <strong>{driver_name}</strong> has been paid and the job is now closed.</p>"
                f"<p><strong>Pickup:</strong> {job.get('pickup_location','—')}<br/>"
                f"<strong>Drop-off:</strong> {job.get('dropoff_location','—')}<br/>"
                + (f"<strong>Amount:</strong> {currency_symbol}{quote_amount:.2f}<br/>" if quote_amount else "")
                + "</p>"
                f"<p>If you have a moment, please rate your driver from the Mover app — it helps other customers find great drivers.</p>"
                f"<p>Thanks for choosing Mover!</p>"
            )
            asyncio.create_task(send_email(
                user_doc["email"],
                f"Job #{short_id} completed — thanks for using Mover",
                email_template("Job completed", user_body),
                category="transactional",
            ))

        # Email to DRIVER
        if driver_doc and driver_doc.get("email"):
            driver_name = driver_doc.get("full_name") or "there"
            driver_share = (quote_amount - quote_amount * APP_COMMISSION_RATE) if quote_amount else 0.0
            driver_body = (
                f"<p>Hi {driver_name},</p>"
                f"<p><strong>Job #{short_id}</strong> has been completed{' automatically' if source == 'auto' else ''}.</p>"
                f"<p>Your earnings of <strong>{currency_symbol}{driver_share:.2f}</strong> have been released to your available balance and are ready to withdraw from your Mover wallet.</p>"
                f"<p><strong>Pickup:</strong> {job.get('pickup_location','—')}<br/>"
                f"<strong>Drop-off:</strong> {job.get('dropoff_location','—')}</p>"
                f"<p>Thanks for delivering with Mover — keep up the great work!</p>"
            )
            asyncio.create_task(send_email(
                driver_doc["email"],
                f"Job #{short_id} completed — payout released",
                email_template("Payout released", driver_body),
                category="transactional",
            ))
    except Exception as e:
        logger.error(f"Failed to dispatch job-completion emails for {job_id}: {e}")

    return True


# ============== DRIVER START JOB ENDPOINT ==============
@api_router.post("/driver/jobs/{job_id}/start")
async def driver_start_job(job_id: str, payload: dict = Body(default={}), current_user: dict = Depends(get_current_user)):
    """Driver marks a paid job as started. Requires 1-3 pickup photos (base64). Optional GPS lat/lng compared to pickup address; mismatch >200m is allowed but flagged."""
    if current_user["user_type"] != "driver":
        raise HTTPException(status_code=403, detail="Only drivers can start jobs")
    
    pickup_photos = payload.get("pickup_photos") or []
    if not isinstance(pickup_photos, list) or len(pickup_photos) < 1 or len(pickup_photos) > 3:
        raise HTTPException(status_code=400, detail="Please upload between 1 and 3 pickup photos")
    
    job = await db.jobs.find_one({"_id": ObjectId(job_id)})
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    
    if job.get("assigned_driver_id") != current_user["user_id"]:
        raise HTTPException(status_code=403, detail="You are not assigned to this job")
    
    if job["status"] != "paid":
        raise HTTPException(status_code=400, detail="Job must be in paid status to start")
    
    if job.get("job_started"):
        raise HTTPException(status_code=400, detail="Job has already been started")
    
    now = datetime.utcnow()
    update_doc = {
        "job_started": True,
        "job_started_at": now,
        "started_at": now,
        "pickup_photos": pickup_photos,
        "pickup_checkbox": True,
        "not_started": False,  # clear flag if it was set
    }
    
    # GPS verification (optional but encouraged)
    driver_lat = payload.get("lat")
    driver_lng = payload.get("lng")
    if isinstance(driver_lat, (int, float)) and isinstance(driver_lng, (int, float)):
        update_doc["start_gps"] = {"lat": float(driver_lat), "lng": float(driver_lng), "captured_at": now}
        # Geocode pickup_location and compute distance
        pickup_addr = job.get("pickup_location", "")
        pickup_coords = await geocode_address(pickup_addr)
        if pickup_coords:
            distance_m = haversine_distance_m(
                float(driver_lat), float(driver_lng), pickup_coords["lat"], pickup_coords["lng"]
            )
            update_doc["start_gps_distance_m"] = round(distance_m, 1)
            if distance_m > GPS_TOLERANCE_M:
                update_doc["gps_mismatch_at_start"] = True
                # audit log
                await db.audit_logs.insert_one({
                    "actor_id": current_user["user_id"],
                    "actor_type": "driver",
                    "action": "gps_mismatch_at_start",
                    "entity": "job",
                    "entity_id": job_id,
                    "details": {
                        "distance_m": round(distance_m, 1),
                        "tolerance_m": GPS_TOLERANCE_M,
                        "driver_gps": {"lat": float(driver_lat), "lng": float(driver_lng)},
                        "pickup_gps": pickup_coords,
                    },
                    "created_at": now,
                })
            else:
                update_doc["gps_mismatch_at_start"] = False
    
    await db.jobs.update_one({"_id": ObjectId(job_id)}, {"$set": update_doc})
    
    # Notify user that driver has started the job
    user_notification = {
        "id": str(uuid.uuid4()),
        "type": "job_started",
        "message": "Your driver has started the job! The move is now in progress.",
        "job_id": job_id,
        "created_at": datetime.utcnow().isoformat(),
        "read": False
    }
    await db.users.update_one(
        {"_id": ObjectId(job["user_id"])},
        {"$push": {"notifications": user_notification}}
    )
    
    return {"message": "Job started successfully", "gps_mismatch": update_doc.get("gps_mismatch_at_start", False)}


@api_router.post("/driver/jobs/{job_id}/arrived")
async def driver_arrived_at_dropoff(job_id: str, payload: dict = Body(default={}), current_user: dict = Depends(get_current_user)):
    """Driver marks arrival at dropoff. Captures GPS, starts the 3-hour auto-complete timer."""
    if current_user["user_type"] != "driver":
        raise HTTPException(status_code=403, detail="Only drivers can mark arrival")
    
    job = await db.jobs.find_one({"_id": ObjectId(job_id)})
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    if job.get("assigned_driver_id") != current_user["user_id"]:
        raise HTTPException(status_code=403, detail="You are not assigned to this job")
    if not job.get("job_started"):
        raise HTTPException(status_code=400, detail="Job must be started first")
    if job.get("status") == "completed":
        raise HTTPException(status_code=400, detail="Job already completed")
    if job.get("gps_arrived_at"):
        raise HTTPException(status_code=400, detail="Arrival already marked")
    
    # Driver MUST upload at least 2 drop-off proof photos before arrival can
    # be marked. These are surfaced to the admin in the In-Progress dashboard.
    dropoff_photos = payload.get("dropoff_photos") or []
    if not isinstance(dropoff_photos, list) or len(dropoff_photos) < 2:
        raise HTTPException(
            status_code=400,
            detail="At least 2 drop-off proof photos are required.",
        )
    # Best-effort guard: drop empty/invalid entries.
    dropoff_photos = [p for p in dropoff_photos if isinstance(p, str) and p.strip()]
    if len(dropoff_photos) < 2:
        raise HTTPException(
            status_code=400,
            detail="At least 2 drop-off proof photos are required.",
        )
    
    now = datetime.utcnow()
    update_doc = {
        "gps_arrived_at": now,
        "dropoff_photos": dropoff_photos,
        # New: ticks the admin's "Driver Drop-off" indicator on the
        # In-Progress dashboard the moment the driver completes their leg
        # (photos uploaded + GPS recorded). Admin can still toggle it
        # manually if they need to override.
        "driver_dropoff_checkbox": True,
        "driver_dropoff_at": now,
    }
    driver_lat = payload.get("lat")
    driver_lng = payload.get("lng")
    if isinstance(driver_lat, (int, float)) and isinstance(driver_lng, (int, float)):
        update_doc["arrival_gps"] = {"lat": float(driver_lat), "lng": float(driver_lng), "captured_at": now}
        dropoff_addr = job.get("dropoff_location", "")
        dropoff_coords = await geocode_address(dropoff_addr)
        if dropoff_coords:
            distance_m = haversine_distance_m(
                float(driver_lat), float(driver_lng), dropoff_coords["lat"], dropoff_coords["lng"]
            )
            update_doc["arrival_gps_distance_m"] = round(distance_m, 1)
            update_doc["gps_mismatch_at_arrival"] = distance_m > GPS_TOLERANCE_M
    
    await db.jobs.update_one({"_id": ObjectId(job_id)}, {"$set": update_doc})
    
    # Notify customer
    notif = {
        "id": str(uuid.uuid4()),
        "type": "driver_arrived",
        "message": "Your driver has arrived at the dropoff location. Please confirm completion within 3 hours.",
        "job_id": job_id,
        "created_at": now.isoformat(),
        "read": False,
    }
    await db.users.update_one({"_id": ObjectId(job["user_id"])}, {"$push": {"notifications": notif}})
    
    return {"message": "Arrival marked", "gps_arrived_at": now.isoformat()}



# ============== DRIVER CANCEL JOB ENDPOINT ==============
@api_router.post("/driver/jobs/{job_id}/cancel")
async def driver_cancel_job(job_id: str, current_user: dict = Depends(get_current_user)):
    """Driver cancels an assigned/paid job. 
    - If job NOT yet started: blocked within 2 days of pickup; otherwise resets to pending so other drivers can quote.
    - If job ALREADY STARTED: mid-job cancellation. Job stays visible in admin In Progress tab for 24h with "Cancelled Mid-Job" badge. Refund customer per policy."""
    if current_user["user_type"] != "driver":
        raise HTTPException(status_code=403, detail="Only drivers can cancel")
    
    job = await db.jobs.find_one({"_id": ObjectId(job_id)})
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    
    if job.get("assigned_driver_id") != current_user["user_id"]:
        raise HTTPException(status_code=403, detail="You are not assigned to this job")
    
    if job["status"] not in ["driver_assigned", "paid"]:
        raise HTTPException(status_code=400, detail="Job cannot be cancelled in its current status")
    
    is_mid_job = bool(job.get("job_started"))
    
    # Pre-pickup window: cannot cancel within 2 days of pickup (unless mid-job — driver may have an emergency mid-move)
    if not is_mid_job:
        try:
            pickup_date = datetime.strptime(job["pickup_date"], "%Y-%m-%d")
            days_until_pickup = (pickup_date - datetime.utcnow()).days
            if days_until_pickup < 2:
                raise HTTPException(
                    status_code=400, 
                    detail="Cannot cancel within 2 days of pickup date"
                )
        except (ValueError, KeyError):
            pass
    
    user = await db.users.find_one({"_id": ObjectId(job["user_id"])})
    currency_symbol = user.get("currency_symbol", "$") if user else "$"
    
    quote = await db.quotes.find_one({"job_id": job_id, "status": {"$in": ["accepted", "paid"]}})
    refund_amount = 0
    
    if quote:
        refund_amount = quote["amount"]
        await db.users.update_one(
            {"_id": ObjectId(job["user_id"])},
            {"$inc": {"credits": refund_amount}}
        )
        if is_mid_job:
            # Mid-job: keep the quote in audit trail tagged as cancelled.
            await db.quotes.update_one(
                {"_id": quote["_id"]},
                {"$set": {"status": "cancelled"}}
            )
        else:
            # Pre-start cancel: hard-delete the cancelling driver's quote so
            # (a) the job vanishes from this driver's "My Jobs" tab,
            # (b) the job re-appears clean in "Available Jobs" for all
            #     verified drivers in the area (including the cancelling
            #     driver, who can then submit a fresh quote),
            # (c) the create_quote duplicate guard no longer blocks them.
            await db.quotes.delete_one({"_id": quote["_id"]})
        # Recompute driver pending after the quote is finalised so this
        # job's amount is excluded; pending hits 0 if no other in-flight jobs.
        await _recalculate_driver_pending_balance(current_user["user_id"])
        await db.platform_revenue.delete_many({"job_id": job_id})
        await db.transactions.delete_many({"job_id": job_id, "driver_id": current_user["user_id"]})
    
    now = datetime.utcnow()
    
    if is_mid_job:
        # Mid-job cancellation: keep visible in In Progress for 24h with badge
        await db.jobs.update_one(
            {"_id": ObjectId(job_id)},
            {"$set": {
                "status": "cancelled",
                "cancelled_mid_job": True,
                "cancelled_at": now,
                "cancelled_by": "driver",
            }}
        )
        await db.audit_logs.insert_one({
            "actor_id": current_user["user_id"],
            "actor_type": "driver",
            "action": "cancel_mid_job",
            "entity": "job",
            "entity_id": job_id,
            "details": {"refund_amount": refund_amount},
            "created_at": now,
        })
        notif_msg = (
            f"Your driver has cancelled the job mid-move. {currency_symbol}{refund_amount:.2f} "
            f"has been refunded to your wallet. We're sorry for the inconvenience — please contact support if you need further assistance."
        )
    else:
        # Pre-start cancel: reset to pending so the job can be re-quoted
        await db.jobs.update_one(
            {"_id": ObjectId(job_id)},
            {"$set": {
                "status": "pending",
                "payment_status": None,
                "assigned_driver_id": None,
                "accepted_quote_id": None,
                "paid_at": None,
                "reported_late": False,
                "reported_late_at": None,
            }}
        )
        notif_msg = (
            f"Your driver has cancelled the job. {currency_symbol}{refund_amount:.2f} "
            f"has been refunded to your wallet. The job is now open for new quotes."
        )
    
    notification = {
        "id": str(uuid.uuid4()),
        "type": "driver_cancelled_mid_job" if is_mid_job else "driver_cancelled",
        "message": notif_msg,
        "job_id": job_id,
        "created_at": now.isoformat(),
        "read": False
    }
    await db.users.update_one(
        {"_id": ObjectId(job["user_id"])},
        {"$push": {"notifications": notification}}
    )
    
    # Log an informational refund entry so the admin Refunds page also shows
    # driver-cancelled events in the audit trail. status="credited" means the
    # user already has the credit in their wallet — no action required.
    if refund_amount > 0 and user:
        try:
            await db.refunds.insert_one({
                "job_id": job_id,
                "user_id": job["user_id"],
                "user_name": f"{user.get('full_name', '')} {user.get('surname', '')}".strip() or "Unknown",
                "user_email": user.get("email", ""),
                "user_phone": user.get("phone", ""),
                "amount": refund_amount,
                "currency": job.get("currency", "USD"),
                "currency_symbol": currency_symbol,
                "source": "driver_cancelled",
                "type": "driver_cancelled",
                "reason": (
                    "Driver cancelled the job mid-move. Refund credited to user's wallet."
                    if is_mid_job
                    else "Driver cancelled the job before pickup. Refund credited to user's wallet."
                ),
                "status": "credited",
                "created_at": datetime.utcnow(),
                "mid_job": is_mid_job,
            })
        except Exception:
            # Refund logging must never block the actual cancel flow.
            pass
    
    return {
        "message": "Job cancelled successfully",
        "refund_amount": refund_amount,
        "currency_symbol": currency_symbol,
        "mid_job": is_mid_job,
    }


@api_router.post("/jobs/{job_id}/report-late")
async def report_late_driver(job_id: str, current_user: dict = Depends(get_current_user)):
    job = await db.jobs.find_one({"_id": ObjectId(job_id)})
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    
    if job["user_id"] != current_user["user_id"]:
        raise HTTPException(status_code=403, detail="Not authorized")
    
    if not job.get("assigned_driver_id"):
        raise HTTPException(status_code=400, detail="No driver assigned")
    
    driver = await db.drivers.find_one({"_id": ObjectId(job["assigned_driver_id"])})
    user = await _user_col(current_user["user_type"]).find_one({"_id": ObjectId(current_user["user_id"])})
    
    report = {
        "job_id": job_id,
        "driver_id": job["assigned_driver_id"],
        "driver_name": f"{driver['full_name']} {driver['surname']}" if driver else "Unknown",
        "user_id": current_user["user_id"],
        "user_name": f"{user['full_name']} {user['surname']}",
        "pickup_date": job["pickup_date"],
        "pickup_time": job["pickup_time"],
        "status": "pending",
        "created_at": datetime.utcnow()
    }
    
    await db.late_reports.insert_one(report)
    
    # Mark job as reported late
    await db.jobs.update_one(
        {"_id": ObjectId(job_id)},
        {"$set": {"reported_late": True, "reported_late_at": datetime.utcnow()}}
    )
    
    # Notify driver with user contact info
    notification = {
        "id": str(uuid.uuid4()),
        "type": "late_report",
        "message": "You have been reported late by the user. Contact the user immediately.",
        "job_id": job_id,
        "user_name": f"{user['full_name']} {user['surname']}",
        "user_phone": user.get("phone", ""),
        "created_at": datetime.utcnow().isoformat(),
        "read": False
    }
    await db.drivers.update_one(
            {"_id": ObjectId(job["assigned_driver_id"])},
        {"$push": {"notifications": notification}}
    )
    
    # Get quote amount for UI display
    quote = await db.quotes.find_one({"job_id": job_id, "status": "paid"})
    amount = quote["amount"] if quote else 0
    currency_symbol = job.get("currency_symbol", "$")
    
    return {
        "message": "Driver reported as late.",
        "amount": amount,
        "currency_symbol": currency_symbol,
        "driver_name": f"{driver['full_name']} {driver['surname']}" if driver else "Unknown",
        "driver_phone": driver.get("phone", "") if driver else "",
        "reported_late_at": datetime.utcnow().isoformat()
    }


@api_router.post("/jobs/{job_id}/late-action/refund")
async def late_action_refund(job_id: str, current_user: dict = Depends(get_current_user)):
    """User chooses refund after reporting late driver. Credits wallet, deletes job, reverses commission."""
    job = await db.jobs.find_one({"_id": ObjectId(job_id)})
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    
    if job["user_id"] != current_user["user_id"]:
        raise HTTPException(status_code=403, detail="Not authorized")
    
    quote = await db.quotes.find_one({"job_id": job_id, "status": "paid"})
    if not quote:
        raise HTTPException(status_code=400, detail="No paid quote found for this job")
    
    amount = quote["amount"]
    currency_symbol = job.get("currency_symbol", "$")
    currency = job.get("currency", "USD")
    
    # Pull user context BEFORE we delete the job so we can log a refund-
    # history entry (informational, status="credited") for the admin.
    refund_user = await _user_col(current_user["user_type"]).find_one({"_id": ObjectId(current_user["user_id"])})
    
    # 1. Credit user wallet with the full paid amount
    await _user_col(current_user["user_type"]).update_one(
        {"_id": ObjectId(current_user["user_id"])},
        {"$inc": {"credits": amount}}
    )
    
    return {
        "message": f"Refund of {currency_symbol}{amount:.2f} has been credited to your wallet. You can request a refund from the Wallet page.",
        "amount": amount,
        "currency_symbol": currency_symbol
    }


@api_router.post("/jobs/{job_id}/late-action/reopen")
async def late_action_reopen(job_id: str, current_user: dict = Depends(get_current_user)):
    """User chooses to continue getting quotes. Credits wallet, resets job to pending."""
    job = await db.jobs.find_one({"_id": ObjectId(job_id)})
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    
    if job["user_id"] != current_user["user_id"]:
        raise HTTPException(status_code=403, detail="Not authorized")
    
    quote = await db.quotes.find_one({"job_id": job_id, "status": "paid"})
    if not quote:
        raise HTTPException(status_code=400, detail="No paid quote found for this job")
    
    amount = quote["amount"]
    currency_symbol = job.get("currency_symbol", "$")
    
    # 1. Credit user wallet with the full paid amount
    await _user_col(current_user["user_type"]).update_one(
        {"_id": ObjectId(current_user["user_id"])},
        {"$inc": {"credits": amount}}
    )
    
    # 2. Driver pending balance will be recomputed below after quote deletion
    driver_id_to_recalc = job.get("assigned_driver_id")
    
    # 3. Remove platform revenue for this job
    await db.platform_revenue.delete_many({"job_id": job_id})
    
    # 4. Reset job to pending status
    await db.jobs.update_one(
        {"_id": ObjectId(job_id)},
        {"$set": {
            "status": "pending",
            "assigned_driver_id": None,
            "accepted_quote_id": None,
            "payment_status": None,
            "payment_reference": None,
            "paid_at": None
        }}
    )
    
    # 5. Delete all previous quotes for this job
    await db.quotes.delete_many({"job_id": job_id})
    
    # 6. Delete chat messages for this job
    await db.messages.delete_many({"job_id": job_id})
    
    if driver_id_to_recalc:
        await _recalculate_driver_pending_balance(driver_id_to_recalc)
    
    # 7. Notify user
    credit_notification = {
        "id": str(uuid.uuid4()),
        "type": "credit_issued",
        "message": f"{currency_symbol}{amount:.2f} credited to your wallet. Your job is now open for new quotes. You can pay with your wallet credit.",
        "created_at": datetime.utcnow().isoformat(),
        "read": False
    }
    await _user_col(current_user["user_type"]).update_one(
        {"_id": ObjectId(current_user["user_id"])},
        {"$push": {"notifications": credit_notification}}
    )
    
    # 8. Log an informational refund entry so the admin Refunds page shows
    # the driver-no-show event in their audit trail. status="credited" means
    # no further admin action is required — the user already has the credit.
    try:
        await db.refunds.insert_one({
            "job_id": job_id,
            "user_id": current_user["user_id"],
            "user_name": f"{(refund_user or {}).get('full_name', '')} {(refund_user or {}).get('surname', '')}".strip() or "Unknown",
            "user_email": (refund_user or {}).get("email", ""),
            "user_phone": (refund_user or {}).get("phone", ""),
            "amount": amount,
            "currency": currency,
            "currency_symbol": currency_symbol,
            "source": "driver_no_show",
            "type": "driver_no_show",
            "reason": "Driver was reported late and did not show up. Refund automatically credited to user's wallet.",
            "status": "credited",
            "created_at": datetime.utcnow(),
        })
    except Exception:
        # Refund logging must never block the actual refund flow.
        pass
    
    return {
        "message": f"{currency_symbol}{amount:.2f} has been credited to your wallet. Your job is now open for new quotes from other drivers. You can use your wallet credit to pay.",
        "amount": amount,
        "currency_symbol": currency_symbol
    }

@api_router.post("/jobs/{job_id}/rate")
async def rate_driver(job_id: str, data: DriverRating, current_user: dict = Depends(get_current_user)):
    job = await db.jobs.find_one({"_id": ObjectId(job_id)})
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    
    if job["user_id"] != current_user["user_id"]:
        raise HTTPException(status_code=403, detail="Not authorized")
    
    if job["status"] != "completed":
        raise HTTPException(status_code=400, detail="Job must be completed first")
    
    if not job.get("assigned_driver_id"):
        raise HTTPException(status_code=400, detail="No driver assigned")
    
    # Update driver rating
    driver = await db.drivers.find_one({"_id": ObjectId(job["assigned_driver_id"])})
    if driver:
        current_rating = driver.get("rating", 0)
        total_ratings = driver.get("total_ratings", 0)
        new_total = total_ratings + 1
        new_rating = ((current_rating * total_ratings) + data.rating) / new_total
        
        await db.drivers.update_one(
            {"_id": ObjectId(job["assigned_driver_id"])},
            {"$set": {"rating": round(new_rating, 1), "total_ratings": new_total}}
        )
    
    # Save rating
    await db.ratings.insert_one({
        "job_id": job_id,
        "driver_id": job["assigned_driver_id"],
        "user_id": current_user["user_id"],
        "rating": data.rating,
        "comment": data.comment,
        "created_at": datetime.utcnow()
    })
    
    await db.jobs.update_one(
        {"_id": ObjectId(job_id)},
        {"$set": {"rated": True}}
    )
    
    return {"message": "Rating submitted successfully"}

@api_router.get("/jobs/history/user")
async def get_user_history(current_user: dict = Depends(get_current_user)):
    jobs = await db.jobs.find({
        "user_id": current_user["user_id"],
        "status": "completed"
    }).sort("completed_at", -1).to_list(100)
    
    return [serialize_doc(job) for job in jobs]

# ============== QUOTE ENDPOINTS ==============
@api_router.post("/quotes")
async def create_quote(data: QuoteCreate, current_user: dict = Depends(get_current_user)):
    if current_user["user_type"] != "driver":
        raise HTTPException(status_code=403, detail="Only drivers can create quotes")
    
    driver = await _user_col(current_user["user_type"]).find_one({"_id": ObjectId(current_user["user_id"])})
    if not driver.get("is_verified"):
        raise HTTPException(status_code=403, detail="Only verified drivers can create quotes")
    
    job = await db.jobs.find_one({"_id": ObjectId(data.job_id)})
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    
    if job.get("accepted_quote_id"):
        raise HTTPException(status_code=400, detail="This job already has an accepted quote")
    
    # Check if driver already submitted an active quote. Legacy cancelled or
    # rejected quotes shouldn't block re-quoting; the cancellation flow now
    # hard-deletes the quote, but this guard adds belt-and-braces protection.
    existing = await db.quotes.find_one({
        "job_id": data.job_id,
        "driver_id": current_user["user_id"],
        "status": {"$nin": ["cancelled", "rejected"]},
    })
    if existing:
        raise HTTPException(status_code=400, detail="You already submitted a quote for this job")
    
    commission = data.amount * APP_COMMISSION_RATE
    driver_earnings = data.amount - commission
    
    # Multi-currency snapshot: the driver quoted in their local currency. Store
    # both the original amount AND its ZAR equivalent (canonical billing
    # currency) so admin reporting and payment routing stay consistent even if
    # rates move later.
    driver_currency = driver.get("currency", "ZAR")
    driver_currency_symbol = driver.get("currency_symbol", "R")
    amount_zar = await convert_to_zar(data.amount, driver_currency)
    
    quote_doc = {
        "job_id": data.job_id,
        "driver_id": current_user["user_id"],
        "driver_name": f"{driver['full_name']} {driver['surname']}",
        "amount": data.amount,
        "amount_zar": amount_zar,
        "driver_currency": driver_currency,
        "driver_currency_symbol": driver_currency_symbol,
        "commission": commission,
        "driver_earnings": driver_earnings,
        "message": data.message,
        "labour": (data.labour if isinstance(data.labour, int) and data.labour >= 0 else None),
        "status": "pending",
        "created_at": datetime.utcnow()
    }
    
    result = await db.quotes.insert_one(quote_doc)
    
    # Update job status
    await db.jobs.update_one(
        {"_id": ObjectId(data.job_id)},
        {"$set": {"status": "has_quote"}}
    )
    
    # Notify user
    user = await db.users.find_one({"_id": ObjectId(job["user_id"])})
    notification = {
        "id": str(uuid.uuid4()),
        "type": "quote_received",
        "message": f"New quote received: {job.get('currency_symbol', '$')}{data.amount} from {driver['full_name']}",
        "job_id": data.job_id,
        "created_at": datetime.utcnow().isoformat(),
        "read": False
    }
    await db.users.update_one(
        {"_id": ObjectId(job["user_id"])},
        {"$push": {"notifications": notification}}
    )
    
    # Send email notification for new quote
    if user:
        quote_email_body = f"""
            <p>Hi {user.get('full_name', '')},</p>
            <p>Great news! You've received a new quote for your job.</p>
            <p><strong>Quote Amount:</strong> {job.get('currency_symbol', '$')}{data.amount:.2f}</p>
            <p><strong>Driver:</strong> {driver['full_name']} {driver['surname']}</p>
            <p>Log in to review the quote and accept it to get moving!</p>
        """
        asyncio.create_task(send_email(
            user['email'],
            f"New Quote Received - {job.get('currency_symbol', '$')}{data.amount:.2f}",
            email_template("New Quote Received!", quote_email_body)
        ))
    
    quote_doc["id"] = str(result.inserted_id)
    quote_doc["commission_notice"] = f"Note: 8% app commission ({job.get('currency_symbol', '$')}{commission:.2f}) will be deducted from your earnings"
    
    return serialize_doc(quote_doc)

@api_router.put("/quotes/{quote_id}")
async def update_quote(quote_id: str, data: QuoteUpdate, current_user: dict = Depends(get_current_user)):
    quote = await db.quotes.find_one({"_id": ObjectId(quote_id)})
    if not quote:
        raise HTTPException(status_code=404, detail="Quote not found")
    
    if quote["driver_id"] != current_user["user_id"]:
        raise HTTPException(status_code=403, detail="Not authorized")
    
    if quote["status"] != "pending":
        raise HTTPException(status_code=400, detail="Can only modify pending quotes")
    
    commission = data.amount * APP_COMMISSION_RATE
    driver_earnings = data.amount - commission

    update_doc = {
        "amount": data.amount,
        "commission": commission,
        "driver_earnings": driver_earnings,
        "message": data.message,
        "updated_at": datetime.utcnow(),
    }
    # Only overwrite `labour` when the driver actively supplied a value on
    # this update. `None` should be treated as "no change" so drivers who
    # skip the field don't accidentally wipe a previously-entered value.
    if isinstance(data.labour, int) and data.labour >= 0:
        update_doc["labour"] = data.labour

    await db.quotes.update_one(
        {"_id": ObjectId(quote_id)},
        {"$set": update_doc},
    )
    
    return {"message": "Quote updated successfully"}

@api_router.post("/quotes/{quote_id}/accept")
async def accept_quote(quote_id: str, current_user: dict = Depends(get_current_user)):
    quote = await db.quotes.find_one({"_id": ObjectId(quote_id)})
    if not quote:
        raise HTTPException(status_code=404, detail="Quote not found")
    
    job = await db.jobs.find_one({"_id": ObjectId(quote["job_id"])})
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    
    if job["user_id"] != current_user["user_id"]:
        raise HTTPException(status_code=403, detail="Not authorized")
    
    if job.get("accepted_quote_id"):
        raise HTTPException(status_code=400, detail="A quote has already been accepted")
    
    # Update quote status
    await db.quotes.update_one(
        {"_id": ObjectId(quote_id)},
        {"$set": {"status": "accepted"}}
    )
    
    # Update job
    await db.jobs.update_one(
        {"_id": ObjectId(quote["job_id"])},
        {"$set": {
            "status": "driver_assigned",
            "accepted_quote_id": quote_id,
            "assigned_driver_id": quote["driver_id"]
        }}
    )
    
    # Notify driver
    notification = {
        "id": str(uuid.uuid4()),
        "type": "quote_accepted",
        "message": "Your quote has been accepted! Awaiting payment.",
        "job_id": quote["job_id"],
        "created_at": datetime.utcnow().isoformat(),
        "read": False
    }
    await db.drivers.update_one(
            {"_id": ObjectId(quote["driver_id"])},
        {"$push": {"notifications": notification}}
    )
    
    return {"message": "Quote accepted. Please proceed to payment."}


# ============== WALLET PAYMENT ENDPOINT ==============
@api_router.post("/payment/wallet")
async def pay_with_wallet(job_id: str, current_user: dict = Depends(get_current_user)):
    """Pay for a job using wallet credits instead of Paystack."""
    if current_user["user_type"] != "user":
        raise HTTPException(status_code=403, detail="Only users can pay")
    
    job = await db.jobs.find_one({"_id": ObjectId(job_id)})
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    
    if job["user_id"] != current_user["user_id"]:
        raise HTTPException(status_code=403, detail="Not authorized")
    
    if not job.get("accepted_quote_id"):
        raise HTTPException(status_code=400, detail="No quote accepted yet")
    
    if job.get("payment_status") == "paid":
        raise HTTPException(status_code=400, detail="Job is already paid")
    
    quote = await db.quotes.find_one({"_id": ObjectId(job["accepted_quote_id"])})
    if not quote:
        raise HTTPException(status_code=404, detail="Quote not found")
    
    user = await _user_col(current_user["user_type"]).find_one({"_id": ObjectId(current_user["user_id"])})
    user_credits = user.get("credits", 0)
    quote_amount = quote["amount"]
    currency_symbol = user.get("currency_symbol", "$")
    
    if user_credits < quote_amount:
        raise HTTPException(
            status_code=400, 
            detail=f"Insufficient wallet credits. You have {currency_symbol}{user_credits:.2f} but need {currency_symbol}{quote_amount:.2f}"
        )
    
    # 1. Deduct credits from user
    await _user_col(current_user["user_type"]).update_one(
        {"_id": ObjectId(current_user["user_id"])},
        {"$inc": {"credits": -quote_amount}}
    )
    
    # 2. Update job status to paid
    await db.jobs.update_one(
        {"_id": ObjectId(job_id)},
        {"$set": {
            "status": "paid",
            "payment_status": "paid",
            "payment_method": "wallet",
            "paid_at": datetime.utcnow()
        }}
    )
    
    # 3. Update quote status
    await db.quotes.update_one(
        {"_id": quote["_id"]},
        {"$set": {"status": "paid", "paid_at": datetime.utcnow()}}
    )
    
    # 4. Calculate commission; recompute driver pending from in-flight quotes
    commission = quote_amount * APP_COMMISSION_RATE
    driver_amount = quote_amount - commission
    
    await _recalculate_driver_pending_balance(quote["driver_id"])
    
    # 5. Add platform revenue (snapshot user country/currency + local price paid)
    payer = await _user_col(current_user["user_type"]).find_one({"_id": ObjectId(current_user["user_id"])})
    user_currency = (payer or {}).get("currency", "ZAR")
    user_country = (payer or {}).get("country", "South Africa")
    paid_local = await convert_from_zar(quote_amount, user_currency)
    await db.platform_revenue.insert_one({
        "job_id": str(job["_id"]),
        "quote_id": str(quote["_id"]),
        "commission": commission,
        "payment_method": "wallet",
        "paid_amount_zar": quote_amount,
        "paid_amount_local": paid_local,
        "user_currency": user_currency,
        "user_currency_symbol": (payer or {}).get("currency_symbol", "R"),
        "user_country": user_country,
        "user_id": current_user["user_id"],
        "created_at": datetime.utcnow()
    })
    
    # 6. Add transaction record for driver
    await db.transactions.insert_one({
        "driver_id": quote["driver_id"],
        "job_id": job_id,
        "type": "earning",
        "amount": driver_amount,
        "description": f"Payment for job #{job_id[:8]} (wallet)",
        "created_at": datetime.utcnow()
    })
    
    # 7. Notify driver
    driver_notification = {
        "id": str(uuid.uuid4()),
        "type": "payment_received",
        "message": f"Payment confirmed! {currency_symbol}{driver_amount:.2f} added to pending balance (wallet payment)",
        "job_id": job_id,
        "created_at": datetime.utcnow().isoformat(),
        "read": False
    }
    await db.drivers.update_one(
            {"_id": ObjectId(quote["driver_id"])},
        {"$push": {"notifications": driver_notification}}
    )
    
    # 8. Notify user
    user_notification = {
        "id": str(uuid.uuid4()),
        "type": "wallet_payment",
        "message": f"Paid {currency_symbol}{quote_amount:.2f} from wallet for your move",
        "job_id": job_id,
        "created_at": datetime.utcnow().isoformat(),
        "read": False
    }
    await _user_col(current_user["user_type"]).update_one(
        {"_id": ObjectId(current_user["user_id"])},
        {"$push": {"notifications": user_notification}}
    )
    
    return {
        "status": "success",
        "message": f"Paid {currency_symbol}{quote_amount:.2f} from wallet",
        "remaining_credits": user_credits - quote_amount
    }

# ============== PAYMENT ENDPOINTS ==============
@api_router.post("/payment/initialize")
async def initialize_payment(job_id: str, current_user: dict = Depends(get_current_user)):
    job = await db.jobs.find_one({"_id": ObjectId(job_id)})
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    
    if job["user_id"] != current_user["user_id"]:
        raise HTTPException(status_code=403, detail="Not authorized")
    
    if not job.get("accepted_quote_id"):
        raise HTTPException(status_code=400, detail="No quote accepted yet")
    
    quote = await db.quotes.find_one({"_id": ObjectId(job["accepted_quote_id"])})
    if not quote:
        raise HTTPException(status_code=404, detail="Quote not found")
    
    user = await _user_col(current_user["user_type"]).find_one({"_id": ObjectId(current_user["user_id"])})
    
    # IMPORTANT: Paystack merchant is registered in ZAR. We ALWAYS charge in
    # ZAR regardless of where the driver/user is. Use the canonical
    # `amount_zar` snapshot (taken at quote creation) when present; otherwise
    # convert the legacy amount from the driver's currency to ZAR at call time.
    driver_currency = quote.get("driver_currency", "ZAR")
    zar_amount = quote.get("amount_zar")
    if not zar_amount or zar_amount <= 0:
        zar_amount = await convert_to_zar(quote["amount"], driver_currency)
    zar_amount = round(float(zar_amount), 2)
    amount_smallest = int(round(zar_amount * 100))  # cents (ZAR has 2 decimals)
    reference = f"mover_{job_id}_{uuid.uuid4().hex[:8]}"
    logger.info(
        f"Paystack init → currency=ZAR amount_cents={amount_smallest} (R{zar_amount:.2f}) "
        f"driver_currency={driver_currency} driver_amount={quote['amount']} user_id={current_user['user_id']}"
    )
    
    # Build callback URL that will redirect back to the app after payment
    callback_url = f"/api/payment/callback?reference={reference}&job_id={job_id}"
    
    async with httpx.AsyncClient() as client:
        response = await client.post(
            "https://api.paystack.co/transaction/initialize",
            headers={
                "Authorization": f"Bearer {PAYSTACK_SECRET_KEY}",
                "Content-Type": "application/json"
            },
            json={
                "email": user["email"],
                "amount": amount_smallest,
                "reference": reference,
                "currency": "ZAR",  # hardcoded — merchant is ZAR-only
                "callback_url": callback_url,
                "metadata": {
                    "job_id": job_id,
                    "user_id": current_user["user_id"],
                    "quote_id": str(quote["_id"]),
                    "user_currency": user.get("currency", "ZAR"),
                    "user_country": user.get("country", ""),
                    "zar_amount": zar_amount,
                    "driver_currency": driver_currency,
                    "driver_amount": quote["amount"],
                }
            }
        )
        result = response.json()
    
    if result.get("status"):
        # Save payment reference
        await db.jobs.update_one(
            {"_id": ObjectId(job_id)},
            {"$set": {"payment_reference": reference}}
        )
        
        return {
            "authorization_url": result["data"]["authorization_url"],
            "reference": result["data"]["reference"],
            "access_code": result["data"]["access_code"]
        }
    
    raise HTTPException(status_code=400, detail=result.get("message", "Payment initialization failed"))

@api_router.get("/payment/verify/{reference}")
async def verify_payment(reference: str, current_user: dict = Depends(get_current_user)):
    async with httpx.AsyncClient() as client:
        response = await client.get(
            f"https://api.paystack.co/transaction/verify/{reference}",
            headers={"Authorization": f"Bearer {PAYSTACK_SECRET_KEY}"}
        )
        result = response.json()
    
    if result.get("status") and result["data"]["status"] == "success":
        # Get job by reference
        job = await db.jobs.find_one({"payment_reference": reference})
        if job:
            # Update job status
            await db.jobs.update_one(
                {"_id": job["_id"]},
                {"$set": {"status": "paid", "payment_status": "paid", "paid_at": datetime.utcnow()}}
            )
            
            # Update quote status and add to driver pending balance
            quote = await db.quotes.find_one({"_id": ObjectId(job["accepted_quote_id"])})
            if quote:
                commission = quote["amount"] * APP_COMMISSION_RATE
                driver_amount = quote["amount"] - commission
                
                await db.quotes.update_one(
                    {"_id": quote["_id"]},
                    {"$set": {"status": "paid", "paid_at": datetime.utcnow()}}
                )
                
                # Recompute driver pending from in-flight quotes (source of truth)
                await _recalculate_driver_pending_balance(quote["driver_id"])
                
                # Add platform revenue (snapshot user country/currency)
                payer = await db.users.find_one({"_id": ObjectId(job["user_id"])})
                user_currency = (payer or {}).get("currency", "ZAR")
                paid_local = await convert_from_zar(quote["amount"], user_currency)
                await db.platform_revenue.insert_one({
                    "job_id": str(job["_id"]),
                    "quote_id": str(quote["_id"]),
                    "commission": commission,
                    "payment_method": "paystack",
                    "paid_amount_zar": quote["amount"],
                    "paid_amount_local": paid_local,
                    "user_currency": user_currency,
                    "user_currency_symbol": (payer or {}).get("currency_symbol", "R"),
                    "user_country": (payer or {}).get("country", "South Africa"),
                    "user_id": job["user_id"],
                    "created_at": datetime.utcnow()
                })
                
                # Notify driver
                notification = {
                    "id": str(uuid.uuid4()),
                    "type": "payment_received",
                    "message": f"Payment confirmed! {job.get('currency_symbol', '$')}{driver_amount:.2f} added to pending balance",
                    "job_id": str(job["_id"]),
                    "created_at": datetime.utcnow().isoformat(),
                    "read": False
                }
                await db.drivers.update_one(
            {"_id": ObjectId(quote["driver_id"])},
                    {"$push": {"notifications": notification}}
                )
            
            # Notify user
            user_notification = {
                "id": str(uuid.uuid4()),
                "type": "payment_success",
                "message": "Payment is successful and is kept in the app until the job is marked as completed",
                "job_id": str(job["_id"]),
                "created_at": datetime.utcnow().isoformat(),
                "read": False
            }
            await db.users.update_one(
                {"_id": ObjectId(job["user_id"])},
                {"$push": {"notifications": user_notification}}
            )
        
        return {"status": "success", "message": "Payment verified successfully"}
    
    return {"status": "failed", "message": "Payment verification failed"}

@api_router.get("/payment/callback", response_class=HTMLResponse)
async def payment_callback(reference: str = "", job_id: str = ""):
    """Paystack redirects here after payment. Shows a success page and auto-closes."""
    return f"""
    <!DOCTYPE html>
    <html>
    <head>
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>Payment Successful - Mover</title>
        <style>
            * {{ margin: 0; padding: 0; box-sizing: border-box; }}
            body {{ 
                font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
                background: #F9FAFB;
                display: flex;
                align-items: center;
                justify-content: center;
                min-height: 100vh;
                padding: 20px;
            }}
            .container {{
                background: white;
                border-radius: 20px;
                padding: 40px 32px;
                max-width: 400px;
                width: 100%;
                text-align: center;
                box-shadow: 0 4px 24px rgba(0,0,0,0.08);
            }}
            .success-icon {{
                width: 80px;
                height: 80px;
                border-radius: 50%;
                background: #16A34A;
                display: flex;
                align-items: center;
                justify-content: center;
                margin: 0 auto 24px;
            }}
            .success-icon svg {{ width: 40px; height: 40px; }}
            h1 {{
                color: #16A34A;
                font-size: 24px;
                margin-bottom: 12px;
            }}
            p {{
                color: #6B7280;
                font-size: 15px;
                line-height: 1.5;
                margin-bottom: 24px;
            }}
            .btn {{
                display: inline-block;
                background: #16A34A;
                color: white;
                padding: 14px 32px;
                border-radius: 12px;
                text-decoration: none;
                font-weight: 600;
                font-size: 16px;
                cursor: pointer;
                border: none;
            }}
            .ref {{ color: #9CA3AF; font-size: 12px; margin-top: 16px; }}
        </style>
    </head>
    <body>
        <div class="container">
            <div class="success-icon">
                <svg viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
                    <polyline points="20 6 9 17 4 12"></polyline>
                </svg>
            </div>
            <h1>Payment Successful!</h1>
            <p>Your payment has been confirmed. You can now return to the Mover app to chat with your driver and track your job.</p>
            <button class="btn" onclick="window.close(); setTimeout(function(){{ window.location.href='/'; }}, 500);">Return to App</button>
            <p class="ref">Reference: {reference}</p>
        </div>
        <script>
            // Try to close the browser window after a short delay (works for in-app browsers)
            setTimeout(function() {{
                try {{ window.close(); }} catch(e) {{}}
            }}, 5000);
        </script>
    </body>
    </html>
    """

@api_router.post("/payment/webhook")
async def paystack_webhook(request: Request):
    signature = request.headers.get("x-paystack-signature", "")
    body = await request.body()
    
    computed_signature = hmac.new(
        PAYSTACK_SECRET_KEY.encode('utf-8'),
        body,
        hashlib.sha512
    ).hexdigest()
    
    if not hmac.compare_digest(computed_signature, signature):
        raise HTTPException(status_code=401, detail="Invalid signature")
    
    event = await request.json()
    
    if event.get("event") == "charge.success":
        reference = event["data"]["reference"]
        # Process the same way as verify
        job = await db.jobs.find_one({"payment_reference": reference})
        if job and job.get("payment_status") != "paid":
            await db.jobs.update_one(
                {"_id": job["_id"]},
                {"$set": {"status": "paid", "payment_status": "paid", "paid_at": datetime.utcnow()}}
            )
    
    return {"status": "ok"}

# ============== CHAT ENDPOINTS ==============
@api_router.post("/chat/send")
async def send_message(data: ChatMessage, current_user: dict = Depends(get_current_user)):
    job = await db.jobs.find_one({"_id": ObjectId(data.job_id)})
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    
    if job.get("payment_status") != "paid":
        raise HTTPException(status_code=403, detail="Chat is locked until payment is made")
    
    if job.get("status") == "completed":
        raise HTTPException(status_code=403, detail="Chat is locked for completed jobs")
    
    # Verify user is part of this job
    is_user = job["user_id"] == current_user["user_id"]
    is_driver = job.get("assigned_driver_id") == current_user["user_id"]
    
    if not is_user and not is_driver:
        raise HTTPException(status_code=403, detail="Not authorized")
    
    user = await _user_col(current_user["user_type"]).find_one({"_id": ObjectId(current_user["user_id"])})
    
    message_doc = {
        "job_id": data.job_id,
        "sender_id": current_user["user_id"],
        "sender_name": f"{user['full_name']} {user['surname']}",
        "sender_type": current_user["user_type"],
        "message": data.message,
        "created_at": datetime.utcnow()
    }
    
    await db.messages.insert_one(message_doc)

    # Broadcast to any live WebSocket subscribers in this job's room.
    # Non-blocking failure — REST still returned success and the receiver
    # will pick this up on their next poll if the broadcast dropped.
    try:
        await ws_manager.broadcast(f"job:{data.job_id}", {
            "type": "message",
            "data": {
                "id": str(message_doc.get("_id")) if message_doc.get("_id") else None,
                "job_id": data.job_id,
                "sender_id": current_user["user_id"],
                "sender_name": f"{user['full_name']} {user['surname']}",
                "sender_type": current_user["user_type"],
                "message": data.message,
                "created_at": message_doc["created_at"].isoformat(),
            },
        })
    except Exception as e:
        logger.debug(f"job-chat WS broadcast failed: {e}")

    # Notify the other party
    recipient_id = job["assigned_driver_id"] if is_user else job["user_id"]
    notification = {
        "id": str(uuid.uuid4()),
        "type": "new_message",
        "message": f"New message from {user['full_name']}",
        "job_id": data.job_id,
        "created_at": datetime.utcnow().isoformat(),
        "read": False
    }
    # Route: if sender is user → recipient is driver, and vice-versa
    _recipient_col = db.drivers if is_user else db.users
    await _recipient_col.update_one(
        {"_id": ObjectId(recipient_id)},
        {"$push": {"notifications": notification}}
    )
    
    return {"message": "Message sent"}

@api_router.get("/chat/{job_id}")
async def get_chat_messages(job_id: str, current_user: dict = Depends(get_current_user)):
    job = await db.jobs.find_one({"_id": ObjectId(job_id)})
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    
    if job.get("payment_status") != "paid":
        raise HTTPException(status_code=403, detail="Chat is locked until payment is made")
    
    messages = await db.messages.find({"job_id": job_id}).sort("created_at", 1).to_list(100)
    return [serialize_doc(msg) for msg in messages]

# ============== REFUND ENDPOINTS ==============
@api_router.post("/refunds/request")
async def request_refund(data: RefundRequest, current_user: dict = Depends(get_current_user)):
    job = await db.jobs.find_one({"_id": ObjectId(data.job_id)})
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    
    if job["user_id"] != current_user["user_id"]:
        raise HTTPException(status_code=403, detail="Not authorized")
    
    if job.get("status") == "completed":
        raise HTTPException(status_code=400, detail="Cannot request refund for completed jobs")
    
    user = await _user_col(current_user["user_type"]).find_one({"_id": ObjectId(current_user["user_id"])})
    
    quote = await db.quotes.find_one({"job_id": data.job_id, "status": {"$in": ["accepted", "paid"]}})
    
    refund_doc = {
        "job_id": data.job_id,
        "user_id": current_user["user_id"],
        "user_name": f"{user['full_name']} {user['surname']}",
        "user_email": user["email"],
        "user_phone": user.get("phone", ""),
        "amount": quote["amount"] if quote else 0,
        "currency": job.get("currency", "USD"),
        "currency_symbol": job.get("currency_symbol", "$"),
        # `source` lets the admin tell at a glance whether a refund came from a
        # voluntary job-cancellation request, a wallet cash-out, a driver-side
        # cancellation, or a driver no-show. Values:
        #   "job_refund"        – user-initiated refund for a posted/cancelled job
        #   "wallet_cashout"    – user is cashing out wallet credits to bank
        #   "driver_cancelled"  – driver cancelled the job (mid-job or pre-start)
        #   "driver_no_show"    – user reported late driver and chose refund
        "source": "job_refund",
        "type": "job_refund",
        "reason": data.reason,
        "status": "pending",
        "created_at": datetime.utcnow()
    }
    
    await db.refunds.insert_one(refund_doc)
    
    return {"message": "Refund request submitted"}


@api_router.post("/refunds/wallet-request")
async def wallet_refund_request(data: WalletRefundRequest, current_user: dict = Depends(get_current_user)):
    """Request a refund of wallet credits with banking details."""
    user = await _user_col(current_user["user_type"]).find_one({"_id": ObjectId(current_user["user_id"])})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    
    credits = user.get("credits", 0)
    if credits <= 0:
        raise HTTPException(status_code=400, detail="No credits available for refund")
    
    currency_symbol = user.get("currency_symbol", "$")
    currency = user.get("currency", "USD")
    
    refund_doc = {
        "user_id": current_user["user_id"],
        "user_name": f"{user['full_name']} {user['surname']}",
        "user_email": user["email"],
        "user_phone": user.get("phone", ""),
        "amount": credits,
        "currency": currency,
        "currency_symbol": currency_symbol,
        "reason": "Wallet credit refund request",
        "type": "wallet_refund",
        "source": "wallet_cashout",
        "bank_details": {
            "bank_name": data.bank_name,
            "account_holder": data.account_holder,
            "account_number": data.account_number,
            "branch_code": data.branch_code or ""
        },
        "status": "pending",
        "created_at": datetime.utcnow()
    }
    
    await db.refunds.insert_one(refund_doc)
    
    # Zero out user credits
    await _user_col(current_user["user_type"]).update_one(
        {"_id": ObjectId(current_user["user_id"])},
        {"$set": {"credits": 0}}
    )
    
    return {
        "message": "Refund request successful. You will receive your refund within 3 to 5 days.",
        "amount": credits,
        "currency_symbol": currency_symbol
    }


@api_router.get("/refunds")
async def get_user_refunds(current_user: dict = Depends(get_current_user)):
    refunds = await db.refunds.find({"user_id": current_user["user_id"]}).to_list(50)
    return [serialize_doc(r) for r in refunds]

# ============== SUGGESTION ENDPOINTS ==============
@api_router.post("/suggestions")
async def create_suggestion(data: SuggestionCreate, current_user: dict = Depends(get_current_user)):
    user = await _user_col(current_user["user_type"]).find_one({"_id": ObjectId(current_user["user_id"])})
    
    suggestion_doc = {
        "user_id": current_user["user_id"],
        "user_name": f"{user['full_name']} {user['surname']}",
        "user_type": user["user_type"],
        "message": data.message,
        "suggestion_type": data.suggestion_type,
        "status": "pending",
        "admin_response": None,
        "created_at": datetime.utcnow()
    }
    
    await db.suggestions.insert_one(suggestion_doc)
    
    return {"message": "Suggestion submitted successfully"}

# ============== DATA ENDPOINTS ==============
# Country / province / currency endpoints have moved to
# `routers/countries.py` and are wired in via `app.include_router` below.
# The route paths (`/api/countries`, `/api/countries/{country}/provinces`,
# `/api/countries/{country}/currency`) and response shapes are unchanged.


@api_router.get("/exchange-rates")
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


@api_router.get("/admin/revenue/by-country")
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


@api_router.patch("/auth/me/locale")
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
@api_router.get("/admin/dashboard")
async def admin_dashboard(current_user: dict = Depends(get_current_user)):
    if current_user["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    
    # Calculate total platform revenue
    revenue_docs = await db.platform_revenue.find().to_list(1000)
    total_revenue = sum(doc.get("commission", 0) for doc in revenue_docs)
    
    # Get fleet overview
    drivers = await db.drivers.find({"is_verified": True}).to_list(1000)
    fleet_overview = {
        "van": 0,
        "truck": 0,
        "bus": {"mini_bus": 0, "midi_bus": 0, "coach": 0, "double_decker": 0, "high_capacity": 0},
        "small_vehicle": 0,
        "bakkie": {"small_bakkie": 0, "big_bakkie": 0}
    }
    
    for driver in drivers:
        v_type = driver.get("vehicle_type")
        if v_type == "bus":
            bus_seat_type = driver.get("bus_seats", "")
            if bus_seat_type in fleet_overview["bus"]:
                fleet_overview["bus"][bus_seat_type] += 1
            else:
                # Fallback: count as mini_bus if bus_seats not recognized
                fleet_overview["bus"]["mini_bus"] += 1
        elif v_type == "bakkie":
            bakkie_size = driver.get("bakkie_size", "small_bakkie")
            if bakkie_size in fleet_overview["bakkie"]:
                fleet_overview["bakkie"][bakkie_size] += 1
            else:
                fleet_overview["bakkie"]["small_bakkie"] += 1
        elif v_type in fleet_overview:
            fleet_overview[v_type] += 1
    
    total_drivers = await db.drivers.count_documents({})
    total_users = await db.users.count_documents({})
    total_jobs = await db.jobs.count_documents({})
    pending_drivers = await db.drivers.count_documents({"verification_status": "pending"})
    
    return {
        "total_revenue": total_revenue,
        "fleet_overview": fleet_overview,
        "total_drivers": total_drivers,
        "total_users": total_users,
        "total_jobs": total_jobs,
        "pending_drivers": pending_drivers
    }

@api_router.get("/admin/revenue")
async def admin_revenue(current_user: dict = Depends(get_current_user)):
    """Get detailed platform revenue breakdown by country with individual transactions."""
    if current_user["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    
    revenue_docs = await db.platform_revenue.find().sort("created_at", -1).to_list(5000)
    
    # Build a map of job_id -> job for batch lookup
    job_ids = list(set(doc.get("job_id") for doc in revenue_docs if doc.get("job_id")))
    jobs_list = await db.jobs.find({"_id": {"$in": [ObjectId(jid) for jid in job_ids]}}).to_list(5000)
    jobs_map = {str(j["_id"]): j for j in jobs_list}
    
    # Also need user info for job poster names
    user_ids = list(set(j.get("user_id") for j in jobs_list if j.get("user_id")))
    users_list = await db.users.find({"_id": {"$in": [ObjectId(uid) for uid in user_ids]}}).to_list(5000)
    users_map = {str(u["_id"]): u for u in users_list}
    
    # Group by country
    country_data = {}
    transactions = []
    total_revenue = 0
    total_revenue_zar = 0.0
    
    for doc in revenue_docs:
        commission = doc.get("commission", 0)
        total_revenue += commission
        
        job = jobs_map.get(doc.get("job_id", ""), {})
        country = job.get("country", "Unknown")
        currency = job.get("currency", "USD")
        currency_symbol = job.get("currency_symbol", "$")
        
        user = users_map.get(job.get("user_id", ""), {})
        user_name = f"{user.get('full_name', '')} {user.get('surname', '')}".strip() or "Unknown"
        
        # ZAR equivalent for admin reporting (canonical billing currency).
        # Prefer the snapshot stored at payment time if available; fall back to
        # live conversion of the displayed local commission.
        paid_zar = doc.get("paid_amount_zar")
        paid_local = doc.get("paid_amount_local")
        if isinstance(paid_zar, (int, float)) and paid_zar > 0 and isinstance(paid_local, (int, float)) and paid_local > 0:
            # commission_zar scales the same way as the total payment did
            commission_zar = float(commission) * (float(paid_zar) / float(paid_local))
        else:
            commission_zar = await convert_to_zar(commission, currency)
        total_revenue_zar += commission_zar
        
        # Aggregate by country
        if country not in country_data:
            country_data[country] = {
                "country": country,
                "currency": currency,
                "currency_symbol": currency_symbol,
                "total_commission": 0,
                "total_commission_zar": 0.0,
                "transaction_count": 0,
            }
        country_data[country]["total_commission"] += commission
        country_data[country]["total_commission_zar"] += commission_zar
        country_data[country]["transaction_count"] += 1
        
        # Individual transaction
        transactions.append({
            "id": str(doc["_id"]),
            "job_id": doc.get("job_id", ""),
            "commission": commission,
            "commission_zar": commission_zar,
            "country": country,
            "currency": currency,
            "currency_symbol": currency_symbol,
            "payment_method": doc.get("payment_method", "paystack"),
            "user_name": user_name,
            "item_type": job.get("item_type", ""),
            "created_at": doc.get("created_at", datetime.utcnow()).isoformat(),
        })
    
    # Sort countries by ZAR total commission descending (consistent comparison)
    countries = sorted(country_data.values(), key=lambda c: c["total_commission_zar"], reverse=True)
    
    return {
        "total_revenue": total_revenue,
        "total_revenue_zar": total_revenue_zar,
        "countries": countries,
        "transactions": transactions,
    }


@api_router.get("/admin/jobs-started")
async def admin_jobs_started(current_user: dict = Depends(get_current_user)):
    """Get all active/paid jobs for tracking. Excludes completed jobs older than 1 hour."""
    if current_user["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    
    one_hour_ago = datetime.utcnow() - timedelta(hours=1)
    
    # Fetch paid jobs (active) AND recently completed jobs (within 1 hour)
    query = {
        "$or": [
            {"status": "paid"},
            {"status": "completed", "completed_at": {"$gte": one_hour_ago}},
        ]
    }
    
    jobs = await db.jobs.find(query).sort("created_at", -1).to_list(500)
    
    result = []
    for job in jobs:
        job_data = serialize_doc(job)
        
        # Get user info
        user = await db.users.find_one({"_id": ObjectId(job["user_id"])})
        user_name = f"{user.get('full_name', '')} {user.get('surname', '')}".strip() if user else "Unknown"
        
        # Get driver info
        driver_name = "Unassigned"
        if job.get("assigned_driver_id"):
            driver = await db.drivers.find_one({"_id": ObjectId(job["assigned_driver_id"])})
            if driver:
                driver_name = f"{driver.get('full_name', '')} {driver.get('surname', '')}".strip()
        
        # Get accepted/paid quote for amount
        quote = await db.quotes.find_one({"job_id": str(job["_id"]), "status": {"$in": ["accepted", "paid", "completed"]}})
        amount_paid = quote["amount"] if quote else 0
        
        result.append({
            "id": str(job["_id"]),
            "job_id_short": str(job["_id"])[:8],
            "user_name": user_name,
            "driver_name": driver_name,
            "amount_paid": amount_paid,
            "currency_symbol": job.get("currency_symbol", "$"),
            "currency": job.get("currency", "USD"),
            "item_type": job.get("item_type", ""),
            "status": job.get("status"),
            "job_started": job.get("job_started", False),
            "job_started_at": job.get("job_started_at", "").isoformat() if isinstance(job.get("job_started_at"), datetime) else job.get("job_started_at"),
            "completed": job.get("status") == "completed",
            "completed_at": job.get("completed_at", "").isoformat() if isinstance(job.get("completed_at"), datetime) else job.get("completed_at"),
            "pickup_location": job.get("pickup_location", ""),
            "dropoff_location": job.get("dropoff_location", ""),
            "pickup_date": job.get("pickup_date", ""),
        })
    
    return result



# ============== ADMIN: IN-PROGRESS JOBS (Phase 1) ==============
@api_router.get("/admin/in-progress")
async def admin_in_progress(current_user: dict = Depends(get_current_user)):
    """All in-progress jobs (job_started=True). Auto-removes completed jobs older than 1 hour."""
    if current_user["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")

    one_hour_ago = datetime.utcnow() - timedelta(hours=1)
    twenty_four_hours_ago = datetime.utcnow() - timedelta(hours=24)

    query = {
        "$and": [
            {
                "$or": [
                    # Currently in progress (started, not completed)
                    {"job_started": True, "status": {"$in": ["paid", "in_progress"]}},
                    # Recently completed AND no open dispute → keep visible 1h
                    {
                        "job_started": True,
                        "status": "completed",
                        "completed_at": {"$gte": one_hour_ago},
                    },
                    # Completed with open dispute → keep visible (no auto-removal)
                    {
                        "job_started": True,
                        "status": "completed",
                        "has_open_dispute": True,
                    },
                    # Cancelled mid-job within last 24h → keep visible 24h
                    {
                        "cancelled_mid_job": True,
                        "cancelled_at": {"$gte": twenty_four_hours_ago},
                    },
                ]
            }
        ]
    }

    jobs = await db.jobs.find(query).sort("started_at", -1).to_list(500)

    result = []
    for job in jobs:
        user = await db.users.find_one({"_id": ObjectId(job["user_id"])})
        user_name = f"{user.get('full_name', '')} {user.get('surname', '')}".strip() if user else "Unknown"

        driver_name = "Unassigned"
        if job.get("assigned_driver_id"):
            driver = await db.drivers.find_one({"_id": ObjectId(job["assigned_driver_id"])})
            if driver:
                driver_name = f"{driver.get('full_name', '')} {driver.get('surname', '')}".strip()

        quote = await db.quotes.find_one({"job_id": str(job["_id"]), "status": {"$in": ["accepted", "paid", "completed", "cancelled"]}})
        amount_paid = quote["amount"] if quote else 0
        # Extra people the driver committed to bring, surfaced from the
        # accepted quote so admins can see manpower at a glance on the
        # in-progress board. None when the driver skipped the field.
        labour = quote.get("labour") if quote else None

        is_completed = job.get("status") == "completed"
        is_cancelled_mid = bool(job.get("cancelled_mid_job", False))
        has_open_dispute = bool(job.get("has_open_dispute", False))
        pickup_done = bool(job.get("pickup_checkbox", job.get("job_started", False)))
        complete_done = bool(job.get("complete_checkbox", is_completed))
        # Driver drop-off is auto-set when the driver hits "I've Arrived" and
        # uploads photos. Fallback to gps_arrived_at for legacy data.
        dropoff_done = bool(job.get("driver_dropoff_checkbox", bool(job.get("gps_arrived_at"))))

        if is_cancelled_mid:
            badge = "Cancelled Mid-Job"
        elif has_open_dispute:
            badge = "Under Review"
        elif is_completed:
            badge = "Completed"
        else:
            badge = "In Progress"

        result.append({
            "id": str(job["_id"]),
            "job_id_short": str(job["_id"])[:8],
            "user_name": user_name,
            "driver_name": driver_name,
            "amount_paid": amount_paid,
            "labour": labour,
            "currency_symbol": job.get("currency_symbol", "$"),
            "currency": job.get("currency", "USD"),
            "item_type": job.get("item_type", ""),
            "status": job.get("status"),
            "pickup_checkbox": pickup_done,
            "driver_dropoff_checkbox": dropoff_done,
            "complete_checkbox": complete_done,
            "badge": badge,
            "started_at": job.get("started_at", "").isoformat() if isinstance(job.get("started_at"), datetime) else job.get("started_at"),
            "completed_at": job.get("completed_at", "").isoformat() if isinstance(job.get("completed_at"), datetime) else job.get("completed_at"),
            "pickup_location": job.get("pickup_location", ""),
            "dropoff_location": job.get("dropoff_location", ""),
            "pickup_photos": job.get("pickup_photos", []),
            "dropoff_photos": job.get("dropoff_photos", []),
            # Phase 2 GPS / scheduler flags
            "gps_mismatch_at_start": bool(job.get("gps_mismatch_at_start", False)),
            "gps_mismatch_at_arrival": bool(job.get("gps_mismatch_at_arrival", False)),
            "start_gps_distance_m": job.get("start_gps_distance_m"),
            "arrival_gps_distance_m": job.get("arrival_gps_distance_m"),
            "not_started": bool(job.get("not_started", False)),
            "auto_completed": bool(job.get("auto_completed", False)),
            "gps_arrived_at": job.get("gps_arrived_at", "").isoformat() if isinstance(job.get("gps_arrived_at"), datetime) else job.get("gps_arrived_at"),
            # Phase 3 fields
            "cancelled_mid_job": bool(job.get("cancelled_mid_job", False)),
            "cancelled_at": job.get("cancelled_at", "").isoformat() if isinstance(job.get("cancelled_at"), datetime) else job.get("cancelled_at"),
            "cancelled_by": job.get("cancelled_by"),
            "has_open_dispute": has_open_dispute,
        })

    return result


@api_router.post("/admin/jobs/{job_id}/toggle-checkbox")
async def admin_toggle_checkbox(
    job_id: str,
    payload: dict = Body(...),
    current_user: dict = Depends(get_current_user),
):
    """Admin override: tick/untick pickup_checkbox or complete_checkbox.
    Body: {"checkbox": "pickup" | "complete", "value": true | false}. Audit-logged."""
    if current_user["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")

    checkbox = payload.get("checkbox")
    value = payload.get("value")
    # `dropoff` checkbox added for the Driver Drop-off override (driver
    # auto-sets it when they hit "I've Arrived" with photos, admin can
    # still toggle for corrections).
    if checkbox not in ("pickup", "dropoff", "complete") or not isinstance(value, bool):
        raise HTTPException(status_code=400, detail="Invalid payload. Expected checkbox=pickup|dropoff|complete and value=bool")

    job = await db.jobs.find_one({"_id": ObjectId(job_id)})
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")

    if checkbox == "pickup":
        field = "pickup_checkbox"
    elif checkbox == "dropoff":
        field = "driver_dropoff_checkbox"
    else:
        field = "complete_checkbox"
    previous = bool(job.get(field, False))

    update_doc = {field: value}
    # For the "complete" checkbox, defer all the heavy lifting (status flip,
    # driver payout, notifications, completion emails) to the shared
    # _complete_job_internal helper so admin + user + auto paths stay in
    # sync. We still write the checkbox bool itself and the audit log here.
    trigger_complete = (
        checkbox == "complete" and value and job.get("status") != "completed"
    )
    if checkbox == "pickup" and value and not job.get("job_started"):
        update_doc["job_started"] = True
        update_doc["started_at"] = datetime.utcnow()
        update_doc["job_started_at"] = datetime.utcnow()
    if checkbox == "dropoff" and value and not job.get("gps_arrived_at"):
        update_doc["gps_arrived_at"] = datetime.utcnow()
        update_doc["driver_dropoff_at"] = datetime.utcnow()

    await db.jobs.update_one({"_id": ObjectId(job_id)}, {"$set": update_doc})

    if trigger_complete:
        # Releases driver payout, fires user+driver completion emails, writes
        # transaction + driver notification. Idempotent if already completed.
        await _complete_job_internal(job_id, source="admin")

    await db.audit_logs.insert_one({
        "actor_id": current_user["user_id"],
        "actor_type": "admin",
        "action": "toggle_checkbox",
        "entity": "job",
        "entity_id": job_id,
        "details": {"checkbox": checkbox, "from": previous, "to": value},
        "created_at": datetime.utcnow(),
    })

    return {"message": "Checkbox updated", "checkbox": checkbox, "value": value}


@api_router.get("/admin/audit-logs")
async def admin_get_audit_logs(
    entity_id: Optional[str] = None,
    limit: int = 100,
    current_user: dict = Depends(get_current_user),
):
    """Audit log feed (most recent first). Optional filter by entity_id (job)."""
    if current_user["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")

    query = {}
    if entity_id:
        query["entity_id"] = entity_id

    logs = await db.audit_logs.find(query).sort("created_at", -1).to_list(min(max(limit, 1), 500))
    out = []
    for log in logs:
        actor_name = "Unknown admin"
        try:
            admin = await db.admins.find_one({"_id": ObjectId(log.get("actor_id"))})
            if admin:
                actor_name = admin.get("email") or admin.get("full_name") or actor_name
        except Exception:
            pass
        out.append({
            "id": str(log["_id"]),
            "actor_id": log.get("actor_id"),
            "actor_name": actor_name,
            "actor_type": log.get("actor_type"),
            "action": log.get("action"),
            "entity": log.get("entity"),
            "entity_id": log.get("entity_id"),
            "details": log.get("details", {}),
            "created_at": log.get("created_at").isoformat() if isinstance(log.get("created_at"), datetime) else log.get("created_at"),
        })
    return out


# ============== DISPUTES (Phase 3) ==============
@api_router.post("/jobs/{job_id}/disputes")
async def open_dispute(
    job_id: str,
    payload: dict = Body(...),
    current_user: dict = Depends(get_current_user),
):
    """Open a dispute on a job. Either user or driver may open. Body: {description: str, photos?: [base64]}"""
    if current_user["user_type"] not in ("user", "driver"):
        raise HTTPException(status_code=403, detail="Only users or drivers may open disputes")

    description = (payload.get("description") or "").strip()
    if len(description) < 10:
        raise HTTPException(status_code=400, detail="Please describe the issue (at least 10 characters)")
    photos = payload.get("photos") or []
    if not isinstance(photos, list) or len(photos) > 5:
        raise HTTPException(status_code=400, detail="Maximum 5 photos allowed")

    job = await db.jobs.find_one({"_id": ObjectId(job_id)})
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")

    # Authorize: opener must be the user or the assigned driver
    if current_user["user_type"] == "user" and job.get("user_id") != current_user["user_id"]:
        raise HTTPException(status_code=403, detail="Not authorized for this job")
    if current_user["user_type"] == "driver" and job.get("assigned_driver_id") != current_user["user_id"]:
        raise HTTPException(status_code=403, detail="Not authorized for this job")

    # Disallow opening if job already has an open dispute
    existing = await db.disputes.find_one({"job_id": job_id, "status": "open"})
    if existing:
        raise HTTPException(status_code=400, detail="A dispute is already open for this job")

    now = datetime.utcnow()
    doc = {
        "job_id": job_id,
        "opened_by_id": current_user["user_id"],
        "opened_by_type": current_user["user_type"],
        "description": description,
        "photos": photos,
        "status": "open",
        "created_at": now,
        "resolved_at": None,
        "resolved_by": None,
        "resolution_notes": None,
    }
    res = await db.disputes.insert_one(doc)

    # Phase 4: auto-create a linked support chat (one-to-one with dispute)
    # Only the OPENER (the person who reported the problem) + admin are parties
    # to this chat. The other side of the job does NOT see it in their
    # Help & Feedback list nor receive bell notifications for its messages.
    opener_type = current_user["user_type"]
    opener_id = current_user["user_id"]
    chat_doc = {
        "dispute_id": str(res.inserted_id),
        "job_id": job_id,
        "user_id": opener_id if opener_type == "user" else None,
        "driver_id": opener_id if opener_type == "driver" else None,
        "opener_id": opener_id,
        "opener_type": opener_type,
        "status": "active",  # active | resolved
        "subject": description[:80],
        "created_at": now,
        "last_message_at": now,
        "last_message_preview": description[:120],
        "resolved_at": None,
        "resolved_by_id": None,
        "resolved_by_type": None,
        # unread tracking per party
        "unread_user": 0,
        "unread_driver": 0,
        "unread_admin": 1,  # admin should see the new report as unread
    }
    chat_res = await db.support_chats.insert_one(chat_doc)

    # First system + opener message in chat
    sys_msg = {
        "chat_id": str(chat_res.inserted_id),
        "sender_id": "system",
        "sender_type": "system",
        "sender_name": "Mover",
        "content": "Support chat opened from a reported problem. Admin will assist shortly.",
        "created_at": now,
    }
    opener_msg = {
        "chat_id": str(chat_res.inserted_id),
        "sender_id": current_user["user_id"],
        "sender_type": current_user["user_type"],
        "sender_name": "Reporter",
        "content": description,
        "photos": photos,
        "created_at": now,
    }
    await db.support_messages.insert_many([sys_msg, opener_msg])

    # Mark dispute with chat id
    await db.disputes.update_one(
        {"_id": res.inserted_id},
        {"$set": {"chat_id": str(chat_res.inserted_id)}}
    )

    # Mark job has_open_dispute
    await db.jobs.update_one(
        {"_id": ObjectId(job_id)},
        {"$set": {"has_open_dispute": True, "last_dispute_id": str(res.inserted_id)}}
    )

    # Notify counterparty (the OTHER side)
    if current_user["user_type"] == "user" and job.get("assigned_driver_id"):
        try:
            await db.drivers.update_one(
            {"_id": ObjectId(job["assigned_driver_id"])},
                {"$push": {"notifications": {
                    "id": str(uuid.uuid4()),
                    "type": "dispute_opened",
                    "message": "A dispute has been opened on one of your jobs. Admin will review.",
                    "job_id": job_id,
                    "created_at": now.isoformat(),
                    "read": False,
                }}}
            )
        except Exception:
            pass
    elif current_user["user_type"] == "driver":
        try:
            await db.users.update_one(
                {"_id": ObjectId(job["user_id"])},
                {"$push": {"notifications": {
                    "id": str(uuid.uuid4()),
                    "type": "dispute_opened",
                    "message": "A dispute has been opened on your job. Admin will review.",
                    "job_id": job_id,
                    "created_at": now.isoformat(),
                    "read": False,
                }}}
            )
        except Exception:
            pass

    return {"message": "Dispute opened", "id": str(res.inserted_id), "chat_id": str(chat_res.inserted_id)}


@api_router.get("/jobs/{job_id}/disputes")
async def list_job_disputes(job_id: str, current_user: dict = Depends(get_current_user)):
    """Get the dispute list for a job. User/driver involved, or admin."""
    job = await db.jobs.find_one({"_id": ObjectId(job_id)})
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")

    user_type = current_user["user_type"]
    user_id = current_user["user_id"]
    if user_type == "user" and job.get("user_id") != user_id:
        raise HTTPException(status_code=403, detail="Not authorized")
    if user_type == "driver" and job.get("assigned_driver_id") != user_id:
        raise HTTPException(status_code=403, detail="Not authorized")

    cursor = db.disputes.find({"job_id": job_id}).sort("created_at", -1)
    out = []
    async for d in cursor:
        out.append({
            "id": str(d["_id"]),
            "job_id": d["job_id"],
            "opened_by_type": d.get("opened_by_type"),
            "description": d.get("description"),
            "photos": d.get("photos", []),
            "status": d.get("status"),
            "created_at": d["created_at"].isoformat() if isinstance(d.get("created_at"), datetime) else d.get("created_at"),
            "resolved_at": d["resolved_at"].isoformat() if isinstance(d.get("resolved_at"), datetime) else d.get("resolved_at"),
            "resolution_notes": d.get("resolution_notes"),
        })
    return out


@api_router.get("/admin/disputes")
async def admin_list_disputes(
    status: Optional[str] = None,
    current_user: dict = Depends(get_current_user),
):
    """Admin: list disputes (optional filter by status: open|resolved). Most recent first."""
    if current_user["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    query = {}
    if status:
        query["status"] = status
    # Hide disputes archived by the 30-day cleanup job (soft-delete).
    query["archived_at"] = {"$exists": False}
    cursor = db.disputes.find(query).sort("created_at", -1)
    out = []
    async for d in cursor:
        # enrich with opener and counterparty names
        opener_name = "Unknown"
        try:
            opener = await _user_col(d.get("opened_by_type", "user")).find_one(
                {"_id": ObjectId(d.get("opened_by_id"))}
            )
            if opener:
                opener_name = f"{opener.get('full_name','')} {opener.get('surname','')}".strip()
        except Exception:
            pass
        job = None
        try:
            job = await db.jobs.find_one({"_id": ObjectId(d.get("job_id"))})
        except Exception:
            pass
        out.append({
            "id": str(d["_id"]),
            "job_id": d.get("job_id"),
            "job_id_short": (d.get("job_id") or "")[:8],
            "opened_by_id": d.get("opened_by_id"),
            "opened_by_type": d.get("opened_by_type"),
            "opened_by_name": opener_name,
            "description": d.get("description"),
            "photos": d.get("photos", []),
            "status": d.get("status"),
            "created_at": d["created_at"].isoformat() if isinstance(d.get("created_at"), datetime) else d.get("created_at"),
            "resolved_at": d["resolved_at"].isoformat() if isinstance(d.get("resolved_at"), datetime) else d.get("resolved_at"),
            "resolution_notes": d.get("resolution_notes"),
            "job_status": job.get("status") if job else None,
            "item_type": job.get("item_type") if job else None,
        })
    return out


@api_router.post("/admin/disputes/{dispute_id}/resolve")
async def admin_resolve_dispute(
    dispute_id: str,
    payload: dict = Body(default={}),
    current_user: dict = Depends(get_current_user),
):
    """Admin closes a dispute. Body: {resolution_notes: str}"""
    if current_user["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    notes = (payload.get("resolution_notes") or "").strip()

    dispute = await db.disputes.find_one({"_id": ObjectId(dispute_id)})
    if not dispute:
        raise HTTPException(status_code=404, detail="Dispute not found")
    if dispute.get("status") == "resolved":
        raise HTTPException(status_code=400, detail="Dispute already resolved")

    now = datetime.utcnow()
    await db.disputes.update_one(
        {"_id": ObjectId(dispute_id)},
        {"$set": {"status": "resolved", "resolved_at": now, "resolved_by": current_user["user_id"], "resolution_notes": notes}}
    )

    # Clear has_open_dispute on the job IF no other open disputes remain
    job_id = dispute.get("job_id")
    other_open = await db.disputes.find_one({"job_id": job_id, "status": "open"})
    if not other_open:
        await db.jobs.update_one({"_id": ObjectId(job_id)}, {"$set": {"has_open_dispute": False}})

    # Audit
    await db.audit_logs.insert_one({
        "actor_id": current_user["user_id"],
        "actor_type": "admin",
        "action": "resolve_dispute",
        "entity": "dispute",
        "entity_id": dispute_id,
        "details": {"job_id": job_id, "resolution_notes": notes},
        "created_at": now,
    })

    # Also resolve linked support chat if any
    chat_id = dispute.get("chat_id")
    if chat_id:
        await db.support_chats.update_one(
            {"_id": ObjectId(chat_id), "status": "active"},
            {"$set": {
                "status": "resolved",
                "resolved_at": now,
                "resolved_by_id": current_user["user_id"],
                "resolved_by_type": "admin",
            }}
        )

    return {"message": "Dispute resolved", "id": dispute_id}


# ============== SUPPORT CHAT (Phase 4) ==============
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


class GeneralChatCreate(BaseModel):
    subject: Optional[str] = None
    initial_message: Optional[str] = None


@api_router.post("/support/chats")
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


@api_router.get("/support/my-chats")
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


@api_router.get("/admin/support/chats")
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


@api_router.get("/support/chats/{chat_id}")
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


@api_router.post("/support/chats/{chat_id}/messages")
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


@api_router.post("/support/chats/{chat_id}/resolve")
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

@api_router.get("/geocode")
async def geocode_endpoint(address: str = Query(...)):
    """Geocode an address string to {lat, lng} via Nominatim (cached)."""
    coords = await geocode_address(address)
    if not coords:
        raise HTTPException(status_code=404, detail="Address could not be geocoded")
    return coords


@api_router.get("/jobs/{job_id}/driver-location")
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

@api_router.websocket("/ws/location/{job_id}")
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

@api_router.websocket("/ws/support-chat/{chat_id}")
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


@api_router.websocket("/ws/job-chat/{job_id}")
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





@api_router.get("/support/unread-count")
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



@api_router.get("/admin/users")
async def admin_get_users(
    country: Optional[str] = None,
    province: Optional[str] = None,
    search: Optional[str] = None,
    current_user: dict = Depends(get_current_user)
):
    if current_user["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    
    query = {}
    if country:
        query["country"] = country
    if province:
        query["province"] = province
    
    users = await db.users.find(query).sort("created_at", -1).to_list(1000)
    
    if search:
        search_lower = search.lower()
        users = [u for u in users if 
            search_lower in u.get("full_name", "").lower() or 
            search_lower in u.get("surname", "").lower() or 
            search_lower in u.get("email", "").lower() or
            search_lower in u.get("phone", "").lower()
        ]
    
    return [serialize_doc(u) for u in users]

@api_router.get("/admin/drivers/verified")
async def admin_get_verified_drivers(
    vehicle_type: Optional[str] = None,
    search: Optional[str] = None,
    current_user: dict = Depends(get_current_user)
):
    if current_user["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    
    query = {"is_verified": True}
    if vehicle_type:
        query["vehicle_type"] = vehicle_type
    
    drivers = await db.drivers.find(query).to_list(1000)
    
    if search:
        search_lower = search.lower()
        drivers = [d for d in drivers if search_lower in d.get("full_name", "").lower() or search_lower in d.get("email", "").lower()]
    
    return [serialize_doc(d) for d in drivers]

@api_router.get("/admin/drivers/pending")
async def admin_get_pending_drivers(current_user: dict = Depends(get_current_user)):
    if current_user["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    
    drivers = await db.drivers.find({
        "verification_status": "pending"
    }).to_list(1000)
    
    return [serialize_doc(d) for d in drivers]


@api_router.get("/admin/drivers/pending/download-all")
async def admin_download_all_pending_docs(token: Optional[str] = None):
    """Download all pending driver verification documents as a ZIP file."""
    if not token:
        raise HTTPException(status_code=401, detail="Token required")
    
    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=["HS256"])
        user_id = payload.get("user_id")
        user_type = payload.get("user_type")
        if user_type != "admin":
            raise HTTPException(status_code=403, detail="Admin access required")
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=401, detail="Token expired")
    except jwt.InvalidTokenError:
        raise HTTPException(status_code=401, detail="Invalid token")
    
    drivers = await db.drivers.find({
        "verification_status": "pending"
    }).to_list(1000)
    
    if not drivers:
        raise HTTPException(status_code=404, detail="No pending drivers found")
    
    zip_buffer = io.BytesIO()
    
    with zipfile.ZipFile(zip_buffer, 'w', zipfile.ZIP_DEFLATED) as zf:
        for driver in drivers:
            driver_name = f"{driver.get('full_name', 'Unknown')}_{driver.get('surname', '')}"
            driver_name = driver_name.replace(" ", "_").replace("/", "_")
            docs = driver.get("verification_docs", {})
            
            doc_map = {
                "license": "License",
                "roadworthy": "Roadworthy",
                "police_clearance": "Police_Clearance",
                "id_doc": "ID_Document",
                "profile_photo": "Profile_Photo",
                "vehicle_photo": "Vehicle_Photo"
            }
            
            for key, label in doc_map.items():
                doc_data = docs.get(key, "")
                if doc_data and isinstance(doc_data, str) and doc_data.startswith("data:"):
                    try:
                        header, b64_data = doc_data.split(",", 1)
                        ext = "jpg"
                        if "png" in header:
                            ext = "png"
                        elif "pdf" in header:
                            ext = "pdf"
                        file_bytes = base64.b64decode(b64_data)
                        file_path = f"{driver_name}/{label}.{ext}"
                        zf.writestr(file_path, file_bytes)
                    except Exception:
                        pass
    
    zip_buffer.seek(0)
    
    return StreamingResponse(
        zip_buffer,
        media_type="application/zip",
        headers={"Content-Disposition": "attachment; filename=pending_drivers_documents.zip"}
    )


@api_router.get("/admin/drivers/{driver_id}/download-docs")
async def admin_download_driver_docs(driver_id: str, token: Optional[str] = None):
    """Download all verification documents for ONE driver as a ZIP file.
    Uses a query-string token so the link can be opened in the browser directly.
    """
    if not token:
        raise HTTPException(status_code=401, detail="Token required")
    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=["HS256"])
        user_type = payload.get("user_type")
        if user_type != "admin":
            raise HTTPException(status_code=403, detail="Admin access required")
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=401, detail="Token expired")
    except jwt.InvalidTokenError:
        raise HTTPException(status_code=401, detail="Invalid token")

    try:
        driver = await db.drivers.find_one({"_id": ObjectId(driver_id)})
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid driver id")
    if not driver:
        raise HTTPException(status_code=404, detail="Driver not found")

    docs = driver.get("verification_docs", {}) or {}
    doc_map = {
        "license": "License",
        "roadworthy": "Roadworthy",
        "police_clearance": "Police_Clearance",
        "id_doc": "ID_Document",
        "profile_photo": "Profile_Photo",
        "vehicle_photo": "Vehicle_Photo",
    }
    has_any = any(
        isinstance(docs.get(k), str) and docs.get(k, "").startswith("data:")
        for k in doc_map.keys()
    )
    if not has_any:
        raise HTTPException(status_code=404, detail="No documents uploaded for this driver")

    driver_name = f"{driver.get('full_name', 'Unknown')}_{driver.get('surname', '')}"
    driver_name = driver_name.replace(" ", "_").replace("/", "_")

    zip_buffer = io.BytesIO()
    with zipfile.ZipFile(zip_buffer, 'w', zipfile.ZIP_DEFLATED) as zf:
        for key, label in doc_map.items():
            doc_data = docs.get(key, "")
            if doc_data and isinstance(doc_data, str) and doc_data.startswith("data:"):
                try:
                    header, b64_data = doc_data.split(",", 1)
                    ext = "jpg"
                    if "png" in header:
                        ext = "png"
                    elif "pdf" in header:
                        ext = "pdf"
                    file_bytes = base64.b64decode(b64_data)
                    zf.writestr(f"{label}.{ext}", file_bytes)
                except Exception:
                    pass
    zip_buffer.seek(0)
    return StreamingResponse(
        zip_buffer,
        media_type="application/zip",
        headers={
            "Content-Disposition": f'attachment; filename="{driver_name}_documents.zip"'
        },
    )


@api_router.get("/admin/drivers/{driver_id}/details")
async def admin_get_driver_details(driver_id: str, current_user: dict = Depends(get_current_user)):
    """Get full driver details including docs and banking info."""
    if current_user["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    
    driver = await db.drivers.find_one({"_id": ObjectId(driver_id)})
    if not driver:
        raise HTTPException(status_code=404, detail="Driver not found")
    
    return serialize_doc(driver)


@api_router.post("/admin/drivers/{driver_id}/approve")
async def admin_approve_driver(driver_id: str, current_user: dict = Depends(get_current_user)):
    if current_user["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    
    await db.drivers.update_one(
        {"_id": ObjectId(driver_id)},
        {"$set": {"is_verified": True, "verification_status": "approved", "verified_at": datetime.utcnow()}}
    )
    
    notification = {
        "id": str(uuid.uuid4()),
        "type": "verification_approved",
        "message": "Congratulations! Your account has been verified. You can now receive jobs.",
        "created_at": datetime.utcnow().isoformat(),
        "read": False
    }
    await db.drivers.update_one(
        {"_id": ObjectId(driver_id)},
        {"$push": {"notifications": notification}}
    )
    
    # Send email to approved driver
    driver = await db.drivers.find_one({"_id": ObjectId(driver_id)})
    if driver:
        approval_body = f"""
            <p>Hi {driver.get('full_name', '')},</p>
            <p>Congratulations! Your driver account has been verified and approved.</p>
            <p>You can now browse available jobs in your area and start submitting quotes.</p>
            <p>Start earning today!</p>
        """
        asyncio.create_task(send_email(
            driver['email'],
            "Your Driver Account is Approved!",
            email_template("Account Verified!", approval_body)
        ))
    
    return {"message": "Driver approved successfully"}

class DeclineDriverBody(BaseModel):
    reason: Optional[str] = None


@api_router.post("/admin/drivers/{driver_id}/decline")
async def admin_decline_driver(
    driver_id: str,
    body: Optional[DeclineDriverBody] = None,
    current_user: dict = Depends(get_current_user),
):
    if current_user["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")

    default_reason = (
        "You were declined due to verification documents and information not "
        "matching. Please re-upload documents that match the information you "
        "provided."
    )
    reason = (body.reason if (body and body.reason) else "").strip() or default_reason

    await db.drivers.update_one(
        {"_id": ObjectId(driver_id)},
        {"$set": {
            "verification_status": "declined",
            "decline_reason": reason,
            "declined_at": datetime.utcnow(),
        }},
    )

    # In-app notification so the driver sees the reason next time they open the app
    driver = await db.drivers.find_one({"_id": ObjectId(driver_id)})
    if driver:
        notif = {
            "id": str(uuid.uuid4()),
            "type": "verification_declined",
            "title": "Verification Declined",
            "message": reason,
            "created_at": datetime.utcnow(),
            "read": False,
        }
        await db.drivers.update_one(
        {"_id": ObjectId(driver_id)},
            {"$push": {"notifications": {"$each": [notif], "$position": 0}}},
        )

        # Email with the same reason
        decline_body = f"""
            <p>Hi {driver.get('full_name', '')},</p>
            <p>{reason}</p>
            <p>You can update your documents from your profile and resubmit for review.</p>
            <p>If you have any questions, please contact our support team.</p>
        """
        asyncio.create_task(send_email(
            driver['email'],
            "Driver Verification Update",
            email_template("Verification Not Approved", decline_body)
        ))

    return {"message": "Driver declined", "reason": reason}

@api_router.post("/admin/drivers/{driver_id}/block")
async def admin_block_driver(driver_id: str, current_user: dict = Depends(get_current_user)):
    if current_user["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    
    blocked_until = datetime.utcnow() + timedelta(days=30)
    
    await db.drivers.update_one(
        {"_id": ObjectId(driver_id)},
        {"$set": {"is_blocked": True, "blocked_until": blocked_until}}
    )
    
    notification = {
        "id": str(uuid.uuid4()),
        "type": "account_blocked",
        "message": f"Your account has been blocked until {blocked_until.strftime('%Y-%m-%d')}",
        "created_at": datetime.utcnow().isoformat(),
        "read": False
    }
    await db.drivers.update_one(
        {"_id": ObjectId(driver_id)},
        {"$push": {"notifications": notification}}
    )
    
    return {"message": "Driver blocked for 30 days"}

@api_router.post("/admin/drivers/{driver_id}/unblock")
async def admin_unblock_driver(driver_id: str, current_user: dict = Depends(get_current_user)):
    if current_user["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    
    await db.drivers.update_one(
        {"_id": ObjectId(driver_id)},
        {"$set": {"is_blocked": False, "blocked_until": None}}
    )
    
    return {"message": "Driver unblocked"}

@api_router.delete("/admin/drivers/{driver_id}")
async def admin_remove_driver(driver_id: str, current_user: dict = Depends(get_current_user)):
    if current_user["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    
    await db.drivers.delete_one({"_id": ObjectId(driver_id)})
    return {"message": "Driver removed"}

@api_router.get("/admin/drivers/blocked")
async def admin_get_blocked_drivers(current_user: dict = Depends(get_current_user)):
    if current_user["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    
    drivers = await db.drivers.find({
        "is_blocked": True
    }).to_list(1000)
    
    return [serialize_doc(d) for d in drivers]

@api_router.get("/admin/withdrawals")
async def admin_get_withdrawals(current_user: dict = Depends(get_current_user)):
    if current_user["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    
    withdrawals = await db.withdrawals.find().sort("created_at", -1).to_list(1000)
    return [serialize_doc(w) for w in withdrawals]

@api_router.post("/admin/withdrawals/{withdrawal_id}/approve")
async def admin_approve_withdrawal(withdrawal_id: str, current_user: dict = Depends(get_current_user)):
    if current_user["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    
    withdrawal = await db.withdrawals.find_one({"_id": ObjectId(withdrawal_id)})
    if not withdrawal:
        raise HTTPException(status_code=404, detail="Withdrawal not found")
    
    await db.withdrawals.update_one(
        {"_id": ObjectId(withdrawal_id)},
        {"$set": {"status": "approved", "approved_at": datetime.utcnow()}}
    )
    
    # Notify driver
    currency_symbol = withdrawal.get("currency_symbol", "$")
    notification = {
        "id": str(uuid.uuid4()),
        "type": "withdrawal_approved",
        "message": f"Your withdrawal of {currency_symbol}{withdrawal['amount']:.2f} has been approved",
        "created_at": datetime.utcnow().isoformat(),
        "read": False
    }
    await db.drivers.update_one(
        {"_id": ObjectId(withdrawal["driver_id"])},
        {"$push": {"notifications": notification}}
    )
    
    # Update withdrawal transaction status to approved
    await db.transactions.update_many(
        {
            "driver_id": withdrawal["driver_id"],
            "type": "withdrawal",
            "amount": withdrawal["amount"],
            "status": "pending"
        },
        {"$set": {"status": "approved", "description": f"Withdrawal approved - {currency_symbol}{withdrawal['amount']:.2f}"}}
    )
    
    return {"message": "Withdrawal approved"}

@api_router.get("/admin/refunds")
async def admin_get_refunds(current_user: dict = Depends(get_current_user)):
    if current_user["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    
    refunds = await db.refunds.find().sort("created_at", -1).to_list(1000)
    
    # Auto-hide refunds the admin has marked as processed (status="refunded")
    # 3 days after `processed_at`. The records stay in the DB for audit, just
    # don't clutter the dashboard. Informational "credited" entries also age
    # out 3 days after creation since no further action is required.
    cutoff_processed = datetime.utcnow() - timedelta(days=3)
    
    out = []
    for r in refunds:
        # Drop aged-out processed records
        if r.get("status") == "refunded":
            processed_at = r.get("processed_at") or r.get("created_at")
            if isinstance(processed_at, datetime) and processed_at < cutoff_processed:
                continue
        # Drop aged-out informational (auto-credited) records
        if r.get("status") == "credited":
            created_at = r.get("created_at")
            if isinstance(created_at, datetime) and created_at < cutoff_processed:
                continue

        data = serialize_doc(r)
        # Backfill `source` on legacy records that pre-date the tagged refund
        # work so the admin UI always has something sensible to render.
        if not data.get("source"):
            if data.get("type") == "wallet_refund":
                data["source"] = "wallet_cashout"
            else:
                data["source"] = "job_refund"

        # ZAR equivalent for non-ZAR refunds — admins always see the canonical
        # billing currency alongside the local amount so reconciliation is
        # straightforward.
        cur = (data.get("currency") or "ZAR").upper()
        if cur and cur != "ZAR":
            try:
                amt = float(data.get("amount") or 0)
                data["amount_zar"] = await convert_to_zar(amt, cur)
            except Exception:
                data["amount_zar"] = None
        out.append(data)
    return out

@api_router.post("/admin/refunds/{refund_id}/process")
async def admin_process_refund(refund_id: str, current_user: dict = Depends(get_current_user)):
    if current_user["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    
    refund = await db.refunds.find_one({"_id": ObjectId(refund_id)})
    if not refund:
        raise HTTPException(status_code=404, detail="Refund not found")
    
    await db.refunds.update_one(
        {"_id": ObjectId(refund_id)},
        {"$set": {"status": "refunded", "processed_at": datetime.utcnow()}}
    )
    
    # Notify user
    notification = {
        "id": str(uuid.uuid4()),
        "type": "refund_processed",
        "message": f"Your refund of {refund['amount']} has been processed",
        "created_at": datetime.utcnow().isoformat(),
        "read": False
    }
    await db.users.update_one(
        {"_id": ObjectId(refund["user_id"])},
        {"$push": {"notifications": notification}}
    )
    
    return {"message": "Refund processed"}

@api_router.get("/admin/accepted-quotes")
async def admin_get_accepted_quotes(current_user: dict = Depends(get_current_user)):
    if current_user["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    
    quotes = await db.quotes.find({"status": {"$in": ["accepted", "paid", "completed"]}}).sort("created_at", -1).to_list(1000)
    
    result = []
    for quote in quotes:
        quote_data = serialize_doc(quote)
        job = await db.jobs.find_one({"_id": ObjectId(quote["job_id"])})
        if job:
            quote_data["job"] = serialize_doc(job)
            quote_data["payment_status"] = job.get("payment_status", "pending")

            # ZAR equivalents for the driver-currency figures. Prefer the
            # canonical `amount_zar` snapshot stored at quote creation; fall
            # back to live conversion for legacy quotes that pre-date that
            # field.
            driver_currency = quote.get("driver_currency", "ZAR")
            amount = float(quote.get("amount") or 0)
            amount_zar = quote.get("amount_zar")
            if not isinstance(amount_zar, (int, float)) or amount_zar <= 0:
                amount_zar = await convert_to_zar(amount, driver_currency)
            commission_zar = float(amount_zar) * APP_COMMISSION_RATE
            driver_earnings_zar = float(amount_zar) - commission_zar
            quote_data["amount_zar"] = float(amount_zar)
            quote_data["commission_zar"] = commission_zar
            quote_data["driver_earnings_zar"] = driver_earnings_zar

            # Attach the user's local-currency-paid snapshot from platform_revenue
            rev = await db.platform_revenue.find_one(
                {"quote_id": str(quote["_id"])},
                sort=[("created_at", -1)],
            )
            if rev:
                quote_data["paid_amount_local"] = rev.get("paid_amount_local")
                quote_data["paid_amount_zar"] = rev.get("paid_amount_zar")
                quote_data["user_currency"] = rev.get("user_currency")
                quote_data["user_currency_symbol"] = rev.get("user_currency_symbol")
                quote_data["user_country"] = rev.get("user_country")
            else:
                # Fallback for legacy data: derive from job's currency snapshot
                quote_data["user_currency"] = job.get("currency", "ZAR")
                quote_data["user_currency_symbol"] = job.get("currency_symbol", "R")
                quote_data["user_country"] = job.get("country")
        result.append(quote_data)
    
    return result

@api_router.get("/admin/late-reports")
async def admin_get_late_reports(current_user: dict = Depends(get_current_user)):
    if current_user["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    
    reports = await db.late_reports.find().sort("created_at", -1).to_list(1000)
    return [serialize_doc(r) for r in reports]

@api_router.get("/admin/late-report-offenders")
async def admin_late_report_offenders(current_user: dict = Depends(get_current_user)):
    """Get drivers with 3+ late reports in the current month."""
    if current_user["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    
    # Current month window
    now = datetime.utcnow()
    month_start = datetime(now.year, now.month, 1)
    
    # Aggregate late reports by driver for this month
    pipeline = [
        {"$match": {"created_at": {"$gte": month_start}}},
        {"$group": {
            "_id": "$driver_id",
            "count": {"$sum": 1},
            "driver_name": {"$first": "$driver_name"},
            "reports": {"$push": {
                "job_id": "$job_id",
                "user_name": "$user_name",
                "pickup_date": "$pickup_date",
                "created_at": "$created_at"
            }}
        }},
        {"$match": {"count": {"$gte": 3}}},
        {"$sort": {"count": -1}}
    ]
    
    offenders = await db.late_reports.aggregate(pipeline).to_list(100)
    
    result = []
    for o in offenders:
        driver = await db.drivers.find_one({"_id": ObjectId(o["_id"])})
        is_blocked = driver.get("is_blocked", False) if driver else False
        block_reason = driver.get("block_reason", "") if driver else ""
        result.append({
            "driver_id": o["_id"],
            "driver_name": o["driver_name"],
            "report_count": o["count"],
            "phone": driver.get("phone", "") if driver else "",
            "email": driver.get("email", "") if driver else "",
            "is_blocked": is_blocked,
            "block_reason": block_reason,
            "reports": [{
                "job_id": r["job_id"],
                "user_name": r["user_name"],
                "pickup_date": r.get("pickup_date", ""),
                "created_at": r["created_at"].isoformat() if isinstance(r["created_at"], datetime) else str(r["created_at"])
            } for r in o["reports"]]
        })
    
    return result

@api_router.post("/admin/drivers/{driver_id}/block-late")
async def admin_block_driver_late(driver_id: str, current_user: dict = Depends(get_current_user)):
    """Block a driver for 2 weeks due to multiple late reports."""
    if current_user["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    
    driver = await db.drivers.find_one({"_id": ObjectId(driver_id)})
    if not driver:
        raise HTTPException(status_code=404, detail="Driver not found")
    
    if driver.get("is_blocked"):
        raise HTTPException(status_code=400, detail="Driver is already blocked")
    
    blocked_until = datetime.utcnow() + timedelta(weeks=2)
    
    await db.drivers.update_one(
        {"_id": ObjectId(driver_id)},
        {"$set": {
            "is_blocked": True,
            "blocked_until": blocked_until,
            "block_reason": "late_reports"
        }}
    )
    
    notification = {
        "id": str(uuid.uuid4()),
        "type": "account_blocked",
        "message": "You have been blocked for two weeks due to multiple reports late on jobs. You will be unblocked after 2 weeks to receive jobs again.",
        "created_at": datetime.utcnow().isoformat(),
        "read": False
    }
    await db.drivers.update_one(
        {"_id": ObjectId(driver_id)},
        {"$push": {"notifications": notification}}
    )
    
    return {"message": f"Driver blocked for 2 weeks until {blocked_until.strftime('%Y-%m-%d %H:%M')}"}

@api_router.get("/admin/late-blocked-drivers")
async def admin_late_blocked_drivers(current_user: dict = Depends(get_current_user)):
    """Get drivers currently blocked due to late reports."""
    if current_user["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    
    blocked_drivers = await db.drivers.find({
        "is_blocked": True,
        "block_reason": "late_reports"
    }).to_list(100)
    
    result = []
    for d in blocked_drivers:
        # Count total late reports for this driver
        report_count = await db.late_reports.count_documents({"driver_id": str(d["_id"])})
        
        result.append({
            "driver_id": str(d["_id"]),
            "driver_name": f"{d.get('full_name', '')} {d.get('surname', '')}".strip(),
            "email": d.get("email", ""),
            "phone": d.get("phone", ""),
            "blocked_until": d.get("blocked_until").isoformat() if isinstance(d.get("blocked_until"), datetime) else str(d.get("blocked_until", "")),
            "report_count": report_count,
        })
    
    return result



@api_router.get("/admin/suggestions")
async def admin_get_suggestions(current_user: dict = Depends(get_current_user)):
    if current_user["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    
    suggestions = await db.suggestions.find().sort("created_at", -1).to_list(1000)
    return [serialize_doc(s) for s in suggestions]

@api_router.post("/admin/suggestions/{suggestion_id}/respond")
async def admin_respond_suggestion(suggestion_id: str, response: str, current_user: dict = Depends(get_current_user)):
    if current_user["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    
    suggestion = await db.suggestions.find_one({"_id": ObjectId(suggestion_id)})
    if not suggestion:
        raise HTTPException(status_code=404, detail="Suggestion not found")
    
    await db.suggestions.update_one(
        {"_id": ObjectId(suggestion_id)},
        {"$set": {"admin_response": response, "status": "responded", "responded_at": datetime.utcnow()}}
    )
    
    # Notify user
    notification = {
        "id": str(uuid.uuid4()),
        "type": "suggestion_response",
        "message": f"Admin responded to your {suggestion['suggestion_type']}: {response[:50]}...",
        "created_at": datetime.utcnow().isoformat(),
        "read": False
    }
    _sug_col = db.drivers if suggestion.get("user_type") == "driver" else db.users
    await _sug_col.update_one(
        {"_id": ObjectId(suggestion["user_id"])},
        {"$push": {"notifications": notification}}
    )
    
    return {"message": "Response sent"}

@api_router.get("/admin/admins")
async def admin_get_admins(current_user: dict = Depends(get_current_user)):
    if current_user["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    
    admins = await db.admins.find().to_list(100)
    return [{"id": str(a["_id"]), "email": a["email"], "role": a["role"]} for a in admins]

@api_router.post("/admin/admins")
async def admin_create_admin(data: AdminCreate, current_user: dict = Depends(get_current_user)):
    if current_user["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    
    existing = await db.admins.find_one({"email": data.email})
    if existing:
        raise HTTPException(status_code=400, detail="Admin already exists")
    
    admin_doc = {
        "email": data.email,
        "password": get_password_hash(data.password),
        "role": data.role,
        "created_at": datetime.utcnow()
    }
    
    await db.admins.insert_one(admin_doc)
    return {"message": "Admin created successfully"}

@api_router.put("/admin/admins/{admin_id}")
async def admin_update_admin(admin_id: str, role: str, current_user: dict = Depends(get_current_user)):
    if current_user["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    
    await db.admins.update_one(
        {"_id": ObjectId(admin_id)},
        {"$set": {"role": role}}
    )
    return {"message": "Admin updated successfully"}

@api_router.delete("/admin/admins/{admin_id}")
async def admin_delete_admin(admin_id: str, current_user: dict = Depends(get_current_user)):
    if current_user["user_type"] != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    
    await db.admins.delete_one({"_id": ObjectId(admin_id)})
    return {"message": "Admin deleted"}

# ============== INITIALIZE DEFAULT ADMIN ==============
@app.on_event("startup")
async def create_default_admin():
    existing = await db.admins.find_one({"email": "moverinfo1@gmail.com"})
    if not existing:
        admin_doc = {
            "email": "moverinfo1@gmail.com",
            "password": get_password_hash(os.environ["DEFAULT_ADMIN_PASSWORD"]),
            "role": "full_access",
            "created_at": datetime.utcnow()
        }
        await db.admins.insert_one(admin_doc)
        logger.info("Default admin created")


# ============== PHASE 2: BACKGROUND SCHEDULER ==============
scheduler = AsyncIOScheduler(timezone="UTC")

async def check_not_started_jobs():
    """Every 5 min: flag jobs where pickup_date+pickup_time + 30min < now AND job_started=false."""
    try:
        now = datetime.utcnow()
        threshold = now - timedelta(minutes=30)
        # Find paid jobs not started yet, with pickup_date+pickup_time
        candidates = await db.jobs.find({
            "status": "paid",
            "job_started": {"$ne": True},
            "not_started": {"$ne": True},
        }).to_list(500)
        for job in candidates:
            pickup_date = job.get("pickup_date")
            pickup_time = job.get("pickup_time")
            if not pickup_date or not pickup_time:
                continue
            try:
                pickup_dt = datetime.fromisoformat(f"{pickup_date}T{pickup_time}")
            except Exception:
                continue
            if pickup_dt > threshold:
                continue  # not yet 30 min past pickup
            # Flag and notify driver
            await db.jobs.update_one({"_id": job["_id"]}, {"$set": {"not_started": True, "not_started_at": now}})
            driver_id = job.get("assigned_driver_id")
            if driver_id:
                try:
                    await db.drivers.update_one(
        {"_id": ObjectId(driver_id)},
                        {"$push": {"notifications": {
                            "id": str(uuid.uuid4()),
                            "type": "start_reminder",
                            "message": "Reminder: You have not started a paid job that was scheduled to begin 30+ minutes ago. Please start the job or contact support.",
                            "job_id": str(job["_id"]),
                            "created_at": now.isoformat(),
                            "read": False,
                        }}}
                    )
                except Exception as e:
                    logger.warning(f"Failed to notify driver {driver_id} for not-started: {e}")
            await db.audit_logs.insert_one({
                "actor_id": "system",
                "actor_type": "system",
                "action": "flag_not_started",
                "entity": "job",
                "entity_id": str(job["_id"]),
                "details": {"pickup_dt": pickup_dt.isoformat(), "now": now.isoformat()},
                "created_at": now,
            })
            logger.info(f"Flagged job {job['_id']} as not_started")
    except Exception as e:
        logger.exception(f"check_not_started_jobs failed: {e}")


async def check_auto_complete_jobs():
    """Every 5 min: auto-complete jobs where gps_arrived_at + 3h < now AND status != completed."""
    try:
        now = datetime.utcnow()
        threshold = now - timedelta(hours=3)
        candidates = await db.jobs.find({
            "status": {"$ne": "completed"},
            "gps_arrived_at": {"$lte": threshold, "$exists": True, "$ne": None},
        }).to_list(500)
        for job in candidates:
            job_id = str(job["_id"])
            success = await _complete_job_internal(job_id, source="auto")
            if success:
                # Notify customer to confirm
                try:
                    await db.users.update_one(
                        {"_id": ObjectId(job["user_id"])},
                        {"$push": {"notifications": {
                            "id": str(uuid.uuid4()),
                            "type": "auto_completed",
                            "message": "Your job was auto-completed because the driver arrived 3+ hours ago. Please confirm and rate the move.",
                            "job_id": job_id,
                            "created_at": now.isoformat(),
                            "read": False,
                        }}}
                    )
                except Exception as e:
                    logger.warning(f"Failed to notify user for auto-complete: {e}")
                await db.audit_logs.insert_one({
                    "actor_id": "system",
                    "actor_type": "system",
                    "action": "auto_complete",
                    "entity": "job",
                    "entity_id": job_id,
                    "details": {"gps_arrived_at": job.get("gps_arrived_at").isoformat() if isinstance(job.get("gps_arrived_at"), datetime) else job.get("gps_arrived_at"), "now": now.isoformat()},
                    "created_at": now,
                })
                logger.info(f"Auto-completed job {job_id}")
    except Exception as e:
        logger.exception(f"check_auto_complete_jobs failed: {e}")


# ---------- Notification → email fan-out (every ~1 min) ----------
# Baseline: only notifications created AFTER this timestamp are ever emailed.
# Prevents historical (already-shown) notifications from spamming inboxes on
# first deploy of the feature.
NOTIFICATION_EMAIL_BASELINE = datetime.utcnow()

# Notification types that MUST NOT trigger an email to admins. The user
# explicitly excluded registrations. We keep a small allow-list-of-exclusions
# so future types default to being emailed.
_ADMIN_EMAIL_EXCLUDED_TYPES = {
    "user_registered", "driver_registered", "email_verified", "verification_code",
}

# Cache of notification IDs we've already fanned-out to admins so a delayed
# second sweep doesn't double-email them. Bounded by process lifetime; on
# restart, the baseline moves forward so the cache doesn't need to persist.
_ADMIN_EMAILED_NOTIF_IDS: set[str] = set()


def _friendly_notif_subject(ntype: str, fallback_msg: str) -> str:
    """Map an internal notification `type` to a human-friendly email subject."""
    mapping = {
        "new_job": "New job available",
        "quote_received": "You received a new quote",
        "quote_accepted": "Your quote was accepted",
        "payment_received": "Payment received",
        "payment_success": "Payment confirmed",
        "job_started": "Your job has started",
        "driver_arrived": "Your driver has arrived",
        "job_completed": "Job completed",
        "auto_completed": "Job auto-completed",
        "job_refund": "Refund issued for your job",
        "refund_processed": "Your refund has been processed",
        "credit_issued": "Wallet credit issued",
        "wallet_payment": "Wallet payment",
        "wallet_refund": "Wallet refund",
        "withdrawal": "Withdrawal update",
        "withdrawal_approved": "Withdrawal approved",
        "earning": "Payout released",
        "driver_cancelled": "Driver cancelled — action needed",
        "driver_cancelled_mid_job": "Driver cancelled during job",
        "driver_no_show": "Driver no-show reported",
        "late_report": "Late-driver report filed",
        "start_reminder": "Reminder: your job hasn't started",
        "dispute_opened": "A dispute was opened",
        "verification_approved": "You're verified!",
        "verification_declined": "Verification update",
        "account_blocked": "Account status update",
        "new_message": "New message on Mover",
        "support_message": "New support message",
        "suggestion_response": "Response to your suggestion",
    }
    subject = mapping.get(ntype)
    if subject:
        return f"Mover — {subject}"
    # Fallback: derive from first 6 words of the message
    words = (fallback_msg or "Notification").split()
    short = " ".join(words[:8])
    return f"Mover — {short[:80]}"


def _coerce_dt(value) -> Optional[datetime]:
    """Accept either datetime or ISO string, return a datetime or None."""
    if isinstance(value, datetime):
        return value
    if isinstance(value, str):
        try:
            return datetime.fromisoformat(value.replace("Z", ""))
        except Exception:
            return None
    return None


async def dispatch_pending_notification_emails():
    """Every minute: read fresh in-app notifications and email them out.
    - Users/drivers receive an email per notification pushed to their doc.
    - Full-access admins receive a per-event email for ANY new notification
      whose type is NOT in _ADMIN_EMAIL_EXCLUDED_TYPES.
    - A notification is stamped `emailed=True` ONLY after the user email
      succeeds (send_email retries 3× internally on transient failures).
      This gives at-least-once semantics: if SMTP is temporarily down, the
      next sweep will retry the same notification instead of silently
      dropping it. Admin fan-out is tracked separately in
      _ADMIN_EMAILED_NOTIF_IDS so a partial success (admin ok, user failed)
      doesn't double-email admins on retry.
    - Anything older than NOTIFICATION_EMAIL_BASELINE is skipped and
      marked emailed so we don't scan it forever.
    """
    try:
        # Accounts with at least one un-emailed, in-window notification.
        # Iterate both users and drivers collections.
        _notif_query = {
            "email": {"$exists": True, "$ne": None},
            "notifications": {"$elemMatch": {"emailed": {"$ne": True}}},
        }

        admins_cache: Optional[list] = None  # lazy-load

        for _acct_col in [db.users, db.drivers]:
            async for u in _acct_col.find(_notif_query):
                uid = u["_id"]
                user_email = u.get("email")
                user_name = u.get("full_name") or "there"
                notifications = u.get("notifications", []) or []

                successful_ids: list = []  # user email confirmed sent
                stale_ids: list = []       # pre-baseline — mark to skip future

                for n in notifications:
                    if n.get("emailed") is True:
                        continue
                    nid = n.get("id")
                    created_at = _coerce_dt(n.get("created_at"))
                    if not created_at or created_at < NOTIFICATION_EMAIL_BASELINE:
                        # Pre-baseline — never email, but flag so we don't scan again.
                        if nid:
                            stale_ids.append(nid)
                        continue

                    ntype = n.get("type", "notification")
                    message = n.get("message") or ""
                    subject = _friendly_notif_subject(ntype, message)

                    # --- USER/DRIVER email (blocking so we can gate the flag) ---
                    user_ok = False
                    if user_email:
                        body_html = email_template(
                            subject,
                            (
                                f"<p>Hi {user_name},</p>"
                                f"<p>{message}</p>"
                                f"<p>Open the Mover app to see the full details.</p>"
                            ),
                        )
                        user_ok = await send_email(
                            user_email, subject, body_html, category="transactional",
                        )
                    else:
                        # No email on file — nothing to send. Treat as done so we
                        # don't scan forever.
                        user_ok = True

                    # --- ADMIN fan-out (fire-and-forget, tracked separately) ---
                    if (
                        ntype not in _ADMIN_EMAIL_EXCLUDED_TYPES
                        and nid
                        and nid not in _ADMIN_EMAILED_NOTIF_IDS
                    ):
                        if admins_cache is None:
                            admins_cache = await db.admins.find({
                                "role": {"$in": ["full_access", "superadmin"]},
                            }).to_list(100)
                        if admins_cache:
                            admin_subject = f"[Mover Admin] {subject.replace('Mover — ', '')}"
                            admin_html = email_template(
                                admin_subject,
                                (
                                    f"<p>Hello admin,</p>"
                                    f"<p><strong>Event:</strong> {ntype}</p>"
                                    f"<p><strong>Recipient:</strong> {user_name} &lt;{user_email or 'n/a'}&gt;</p>"
                                    f"<p><strong>Message:</strong> {message}</p>"
                                    f"<p>Open the admin dashboard for the full context.</p>"
                                ),
                            )
                            all_admin_ok = True
                            for admin in admins_cache:
                                aemail = admin.get("email")
                                if not aemail:
                                    continue
                                ok = await send_email(
                                    aemail, admin_subject, admin_html,
                                    category="transactional",
                                )
                                all_admin_ok = all_admin_ok and ok
                            if all_admin_ok:
                                _ADMIN_EMAILED_NOTIF_IDS.add(nid)
                            # If one or more admin recipients fail this sweep,
                            # `nid` is NOT added to the cache. However, once the
                            # user email succeeds (below) the notification will
                            # be flipped `emailed=True` and won't be scanned
                            # again — so partial-admin failures are effectively
                            # a best-effort. If you need strict at-least-once
                            # semantics for admin fan-out, add a dedicated
                            # `admin_emailed` boolean per notification and
                            # widen the outer $elemMatch to include it.

                    if user_ok and nid:
                        successful_ids.append(nid)

                # Single write per user: mark confirmed-delivered + pre-baseline
                # notifications as emailed. Failed sends stay flagged unemailed
                # so the next sweep retries them.
                mark_ids = [i for i in (successful_ids + stale_ids) if i]
                if mark_ids:
                    try:
                        await _acct_col.update_one(
                            {"_id": uid},
                            {"$set": {"notifications.$[el].emailed": True}},
                            array_filters=[{"el.id": {"$in": mark_ids}}],
                        )
                    except Exception as e:
                        logger.warning(f"dispatch_pending_notification_emails: mark-emailed failed for {uid}: {e}")
    except Exception as e:
        logger.exception(f"dispatch_pending_notification_emails failed: {e}")




async def warn_admin_password_expiry():
    """Daily: email admins whose password is within 7 days of expiring.
    Deduped via `password_warned_at` so we don't spam. Reset on password
    change (see admin_change_password $unset)."""
    try:
        now = datetime.utcnow()
        warn_threshold_low = now - (ADMIN_PASSWORD_MAX_AGE - ADMIN_PASSWORD_WARN_WINDOW)
        # Admins whose password_last_changed_at is between (max_age - 7d) and (max_age),
        # i.e. inside the warn window but not yet expired.
        cursor = db.admins.find({
            "password_last_changed_at": {"$lte": warn_threshold_low},
        })
        async for admin in cursor:
            plc = admin.get("password_last_changed_at")
            if not isinstance(plc, datetime):
                continue
            age = now - plc
            if age >= ADMIN_PASSWORD_MAX_AGE:
                continue  # Already expired — login flow forces change; no warn needed.
            last_warn = admin.get("password_warned_at")
            if isinstance(last_warn, datetime) and (now - last_warn) < timedelta(days=1):
                continue  # Warned in the last 24h.
            days_left = (ADMIN_PASSWORD_MAX_AGE - age).days
            asyncio.create_task(send_email(
                admin["email"],
                f"Mover Admin — password expires in {days_left} day(s)",
                email_template(
                    "Password expiring soon",
                    f"<p>Hi admin,</p>"
                    f"<p>Your Mover admin password will expire in "
                    f"<strong>{days_left} day(s)</strong>. "
                    f"Sign in and change it before then to avoid being locked out.</p>"
                    f"<p>You'll be prompted to change it automatically on your next "
                    f"login once it expires — but changing it early is safer.</p>"
                ),
                category="transactional",
            ))
            await db.admins.update_one(
                {"_id": admin["_id"]},
                {"$set": {"password_warned_at": now}},
            )
    except Exception as e:
        logger.exception(f"warn_admin_password_expiry failed: {e}")



async def auto_resolve_stale_support():
    """Every 30 min: auto-resolve active support chats AND open disputes that
    have been idle for more than 2 days (no new messages / no activity).

    Rationale: if neither the user nor the driver has replied for >48h after
    the last admin reply, treat the case as effectively concluded so admins
    aren't left with a graveyard of forgotten threads. A system message is
    posted to the chat for traceability; the linked dispute (if any) is
    cascade-resolved with a clear resolution note.
    """
    try:
        now = datetime.utcnow()
        threshold = now - timedelta(days=2)

        # --- 1) Stale active support chats ---
        stale_chats = await db.support_chats.find({
            "status": "active",
            "last_message_at": {"$lte": threshold, "$ne": None},
        }).to_list(500)

        for chat in stale_chats:
            chat_id = str(chat["_id"])
            # Mark chat resolved (system-initiated). resolved_by_type='system'
            # so the audit log / Resolved list can distinguish auto-closes.
            await db.support_chats.update_one(
                {"_id": chat["_id"]},
                {"$set": {
                    "status": "resolved",
                    "resolved_at": now,
                    "resolved_by_id": "system",
                    "resolved_by_type": "system",
                    "last_message_at": now,
                    "last_message_preview": "Auto-resolved (no reply for 2+ days).",
                }}
            )

            # Drop a system message into the chat for trail.
            try:
                await db.support_messages.insert_one({
                    "chat_id": chat_id,
                    "sender_id": "system",
                    "sender_type": "system",
                    "sender_name": "Mover",
                    "content": "This chat was automatically resolved because there was no reply for 2 days. Please open a new chat if you still need help.",
                    "created_at": now,
                })
            except Exception:
                # Some installs keep messages inline on the chat doc — fall
                # back to $push so we never silently lose the audit trail.
                try:
                    await db.support_chats.update_one(
                        {"_id": chat["_id"]},
                        {"$push": {"messages": {
                            "id": str(uuid.uuid4()),
                            "sender_id": "system",
                            "sender_type": "system",
                            "sender_name": "Mover",
                            "content": "This chat was automatically resolved because there was no reply for 2 days.",
                            "created_at": now.isoformat(),
                        }}}
                    )
                except Exception:
                    pass

            # Cascade-resolve any linked open dispute.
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
                                "resolved_by": "system",
                                "resolution_notes": "Auto-resolved: no reply for 2+ days on the linked support chat.",
                            }}
                        )
                        # Clear has_open_dispute on the job if no other open disputes remain.
                        job_id = dispute.get("job_id")
                        if job_id:
                            other_open = await db.disputes.find_one({"job_id": job_id, "status": "open"})
                            if not other_open:
                                try:
                                    await db.jobs.update_one(
                                        {"_id": ObjectId(job_id)},
                                        {"$set": {"has_open_dispute": False}},
                                    )
                                except Exception:
                                    pass
                except Exception as e:
                    logger.warning(f"auto_resolve_stale_support: failed dispute cascade {dispute_id}: {e}")

            await db.audit_logs.insert_one({
                "actor_id": "system",
                "actor_type": "system",
                "action": "auto_resolve_support_chat",
                "entity": "support_chat",
                "entity_id": chat_id,
                "details": {"reason": "no_reply_2d", "last_message_at": chat.get("last_message_at").isoformat() if isinstance(chat.get("last_message_at"), datetime) else chat.get("last_message_at")},
                "created_at": now,
            })

        if stale_chats:
            logger.info(
                f"auto_resolve_stale_support: auto-resolved {len(stale_chats)} support chat(s) idle >2d"
            )

        # --- 2) Open disputes WITHOUT a linked chat (or whose chat we just
        # resolved already cascaded). We additionally close any orphan
        # open-dispute whose own `created_at` is older than 2 days, since
        # those have no chat activity to track. ---
        stale_disputes = await db.disputes.find({
            "status": "open",
            "$or": [
                {"chat_id": None},
                {"chat_id": {"$exists": False}},
            ],
            "created_at": {"$lte": threshold, "$ne": None},
        }).to_list(500)

        for d in stale_disputes:
            d_id = d["_id"]
            await db.disputes.update_one(
                {"_id": d_id},
                {"$set": {
                    "status": "resolved",
                    "resolved_at": now,
                    "resolved_by": "system",
                    "resolution_notes": "Auto-resolved: no activity for 2+ days.",
                }}
            )
            job_id = d.get("job_id")
            if job_id:
                other_open = await db.disputes.find_one({"job_id": job_id, "status": "open"})
                if not other_open:
                    try:
                        await db.jobs.update_one(
                            {"_id": ObjectId(job_id)},
                            {"$set": {"has_open_dispute": False}},
                        )
                    except Exception:
                        pass
            await db.audit_logs.insert_one({
                "actor_id": "system",
                "actor_type": "system",
                "action": "auto_resolve_dispute",
                "entity": "dispute",
                "entity_id": str(d_id),
                "details": {"reason": "no_activity_2d"},
                "created_at": now,
            })

        if stale_disputes:
            logger.info(
                f"auto_resolve_stale_support: auto-resolved {len(stale_disputes)} orphan open dispute(s) idle >2d"
            )
    except Exception as e:
        logger.exception(f"auto_resolve_stale_support failed: {e}")


async def cleanup_old_resolved_support():
    """Hourly cleanup: delete support chats AND linked dispute records that
    were resolved more than 30 days ago. Messages stored inline in chats are
    removed as part of the chat deletion. Also purges any orphaned messages
    collection rows that reference now-deleted chats."""
    try:
        now = datetime.utcnow()
        threshold = now - timedelta(days=30)

        # SOFT-DELETE strategy: instead of hard-deleting historical support
        # records on startup (which is destructive and disallowed by
        # deployment policy), we mark them archived via `archived_at` and
        # the read endpoints/queries filter them out. This preserves the
        # user's 30-day cleanup contract from the UI perspective while
        # keeping the underlying rows available for audit / recovery.

        # 1) Archive resolved chats older than 30 days (idempotent).
        chat_update = await db.support_chats.update_many(
            {
                "status": "resolved",
                "resolved_at": {"$lte": threshold, "$ne": None},
                "archived_at": {"$exists": False},
            },
            {"$set": {"archived_at": now}},
        )
        if getattr(chat_update, "modified_count", 0):
            logger.info(
                f"cleanup_old_resolved_support: archived {chat_update.modified_count} resolved support chat(s) older than 30 days"
            )

        # 2) Archive resolved disputes older than 30 days (idempotent).
        dispute_update = await db.disputes.update_many(
            {
                "status": "resolved",
                "resolved_at": {"$lte": threshold, "$ne": None},
                "archived_at": {"$exists": False},
            },
            {"$set": {"archived_at": now}},
        )
        if getattr(dispute_update, "modified_count", 0):
            logger.info(
                f"cleanup_old_resolved_support: archived {dispute_update.modified_count} resolved dispute record(s) older than 30 days"
            )
    except Exception as e:
        logger.exception(f"cleanup_old_resolved_support failed: {e}")


@app.on_event("startup")
async def start_scheduler():
    """Phase 2: launch background scheduler for reminder & auto-complete jobs (every 5 min)."""
    if scheduler.running:
        return
    # Run the one-time users/drivers collection split migration
    await _migrate_drivers_to_separate_collection()
    # Hydrate JWT rotation state before we start signing any tokens so a
    # container restart doesn't invalidate existing sessions.
    await _load_jwt_state_from_db()
    try:
        await db.google_pending_signups.create_index("ticket", unique=True)
        await db.google_pending_signups.create_index("expires_at", expireAfterSeconds=0)
    except Exception as e:
        logger.warning(f"google_pending_signups index setup skipped: {e}")

    scheduler.add_job(check_not_started_jobs, "interval", minutes=5, id="check_not_started", replace_existing=True)
    scheduler.add_job(check_auto_complete_jobs, "interval", minutes=5, id="check_auto_complete", replace_existing=True)
    # Notification → email fan-out. Every minute, sweep fresh in-app
    # notifications and email users/drivers (per-notification) and admins
    # (per-event, excluding registration types).
    scheduler.add_job(
        dispatch_pending_notification_emails,
        "interval",
        minutes=1,
        id="dispatch_pending_notification_emails",
        replace_existing=True,
    )
    # JWT secret rotation — evaluate daily; only rotates when >=30 days
    # since the last rotation. Grace of 7 days for the previous secret.
    scheduler.add_job(
        rotate_jwt_secret_if_due,
        "interval",
        hours=24,
        id="rotate_jwt_secret_if_due",
        replace_existing=True,
    )
    # Admin password expiry warnings — daily.
    scheduler.add_job(
        warn_admin_password_expiry,
        "interval",
        hours=24,
        id="warn_admin_password_expiry",
        replace_existing=True,
    )
    # Auto-resolve support chats / disputes that have been idle for >2 days.
    # Runs every 30 min so the lag is at most that.
    scheduler.add_job(
        auto_resolve_stale_support,
        "interval",
        minutes=30,
        id="auto_resolve_stale_support",
        replace_existing=True,
    )
    # 30-day retention sweep for resolved support chats + disputes. Runs once
    # an hour; cheap because it only inspects already-resolved rows.
    scheduler.add_job(
        cleanup_old_resolved_support,
        "interval",
        hours=1,
        id="cleanup_old_resolved_support",
        replace_existing=True,
    )
    scheduler.start()
    logger.info("Phase 2 scheduler started: not-started reminder + auto-complete (5 min) + notification email fan-out (1 min) + 2-day stale support auto-resolve (30 min) + 30-day support cleanup (hourly)")

# Include router and middleware
app.include_router(api_router)

# Modular routers (extracted from the monolith). Each new file under
# `routers/` should be `include_router`-ed here.
from routers import countries as _countries_router  # noqa: E402
app.include_router(_countries_router.router)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=os.environ.get("CORS_ORIGINS", "*").split(","),
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.on_event("shutdown")
async def shutdown_db_client():
    try:
        if scheduler.running:
            scheduler.shutdown(wait=False)
    except Exception:
        pass
    client.close()
