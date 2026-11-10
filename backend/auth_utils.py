"""JWT creation/verification, password hashing, FastAPI dependency get_current_user."""
import logging
import secrets
from datetime import datetime, timedelta
from typing import Optional

import bcrypt
import jwt
from bson import ObjectId
from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from config import JWT_SECRET, JWT_ALGORITHM
from database import db, _user_col

logger = logging.getLogger(__name__)

security = HTTPBearer(auto_error=False)

# ── Password helpers ───────────────────────────────────────────────────────

def get_password_hash(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


def verify_password(plain_password: str, hashed_password: str) -> bool:
    return bcrypt.checkpw(plain_password.encode("utf-8"), hashed_password.encode("utf-8"))


# ── JWT rotation state ─────────────────────────────────────────────────────
JWT_ROTATION_INTERVAL = timedelta(days=30)
JWT_ROTATION_GRACE = timedelta(days=90)

_jwt_state: dict = {
    "current": JWT_SECRET,
    "previous": None,
    "rotated_at": None,
    "grace_until": None,
}


def get_jwt_signing_secret() -> str:
    """Return the secret used to SIGN new tokens."""
    return _jwt_state["current"]


def _iter_jwt_verification_secrets():
    """Yield secrets for verification: current first, then previous if in grace window."""
    yield _jwt_state["current"]
    prev = _jwt_state.get("previous")
    grace_until = _jwt_state.get("grace_until")
    if prev and grace_until and datetime.utcnow() < grace_until:
        yield prev


# ── Token creation ─────────────────────────────────────────────────────────
USER_SESSION_DURATION = timedelta(days=90)


def create_access_token(data: dict, expires_delta: timedelta = timedelta(days=7)) -> str:
    to_encode = data.copy()
    expire = datetime.utcnow() + expires_delta
    to_encode.update({"exp": expire})
    secret = get_jwt_signing_secret()
    return jwt.encode(to_encode, secret, algorithm=JWT_ALGORITHM)


async def create_user_session_token(user: dict) -> str:
    """Build a 90-day session token for a user or driver."""
    token_version = int(user.get("token_version") or 0)
    return create_access_token(
        {
            "user_id": str(user["_id"]),
            "user_type": user["user_type"],
            "tv": token_version,
        },
        expires_delta=USER_SESSION_DURATION,
    )


# ── FastAPI dependency ─────────────────────────────────────────────────────

async def get_current_user(
    credentials: HTTPAuthorizationCredentials = Depends(security),
) -> dict:
    if not credentials:
        raise HTTPException(status_code=401, detail="Not authenticated")
    token = credentials.credentials
    for secret in _iter_jwt_verification_secrets():
        try:
            payload = jwt.decode(token, secret, algorithms=[JWT_ALGORITHM])
            user_id = payload.get("user_id")
            user_type = payload.get("user_type")
            if not user_id:
                raise HTTPException(status_code=401, detail="Invalid token")

            if user_type in ("user", "driver"):
                try:
                    user_doc = await _user_col(user_type).find_one(
                        {"_id": ObjectId(user_id)}, {"token_version": 1}
                    )
                except Exception:
                    user_doc = None
                if not user_doc:
                    raise HTTPException(status_code=401, detail="Invalid token")
                payload_tv = int(payload.get("tv") or 0)
                current_tv = int(user_doc.get("token_version") or 0)
                if payload_tv < current_tv:
                    raise HTTPException(
                        status_code=401,
                        detail="Session revoked. Please sign in again.",
                    )

            return {"user_id": user_id, "user_type": user_type}
        except jwt.ExpiredSignatureError:
            raise HTTPException(status_code=401, detail="Token expired")
        except jwt.InvalidTokenError:
            continue
    raise HTTPException(status_code=401, detail="Invalid token")


def _authenticate_ws_token(token: str) -> Optional[dict]:
    """Decode a JWT provided via the WebSocket `?token=` query param."""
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


# ── JWT rotation (called at startup + scheduled daily) ─────────────────────

async def _load_jwt_state_from_db():
    """Hydrate _jwt_state from Mongo so rotations survive container restarts."""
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
    """Rotate the JWT secret if due (daily job, no-op if not yet due)."""
    try:
        now = datetime.utcnow()
        rotated_at = _jwt_state.get("rotated_at") or (
            now - JWT_ROTATION_INTERVAL - timedelta(days=1)
        )
        if now - rotated_at < JWT_ROTATION_INTERVAL:
            return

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
        logger.info(f"JWT secret rotated. Previous secret honoured until {now + JWT_ROTATION_GRACE}")
    except Exception as e:
        logger.exception(f"rotate_jwt_secret_if_due failed: {e}")
