"""Shared imports and helpers for all routers (split from server.py)."""
# ── Standard-library & third-party imports ────────────────────────────────
from fastapi import (
    FastAPI, APIRouter, HTTPException, Depends, UploadFile, File, Form,
    Request, Query, Body, WebSocket, WebSocketDisconnect,
)
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from fastapi.responses import HTMLResponse, StreamingResponse
from starlette.middleware.cors import CORSMiddleware
from slowapi.errors import RateLimitExceeded
from slowapi.middleware import SlowAPIMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
from apscheduler.schedulers.asyncio import AsyncIOScheduler
from bson import ObjectId
from pydantic import BaseModel, Field, EmailStr
from typing import List, Optional, Dict, Any
import os, io, zipfile, json, math, asyncio, random, logging, secrets
import uuid, hmac, hashlib, base64
from datetime import datetime, timedelta
from pathlib import Path
import jwt
import bcrypt
import httpx

# ── Internal utility modules ──────────────────────────────────────────────
from config import (
    MONGO_URL, DB_NAME, JWT_SECRET, JWT_ALGORITHM,
    PAYSTACK_SECRET_KEY, PAYSTACK_PUBLIC_KEY, APP_COMMISSION_RATE, STAFF_TRANSPORT_COMMISSION_RATE,
    SMTP_SERVER, SMTP_PORT, SMTP_USE_SSL,
    SMTP_INFO_USERNAME, SMTP_INFO_PASSWORD,
    SMTP_SUPPORT_USERNAME, SMTP_SUPPORT_PASSWORD,
    SMTP_REPLY_TO, SMTP_USERNAME, SMTP_PASSWORD, SMTP_FROM_NAME,
    GPS_TOLERANCE_M, NOMINATIM_URL, NOMINATIM_HEADERS, limiter,
)
from database import db, client, _user_col, _find_by_email, _migrate_drivers_to_separate_collection
from auth_utils import (
    security,
    get_password_hash, verify_password,
    create_access_token, create_user_session_token, get_current_user,
    _authenticate_ws_token,
    _load_jwt_state_from_db, rotate_jwt_secret_if_due,
    _jwt_state, JWT_ROTATION_INTERVAL, JWT_ROTATION_GRACE,
    get_jwt_signing_secret, _iter_jwt_verification_secrets,
    USER_SESSION_DURATION,
)
from email_utils import send_email, email_template
from exchange_rates import (
    convert_to_zar, convert_from_zar, get_all_rates_to_zar, _RATES_CACHE,
)
from utils import serialize_doc, geocode_address, haversine_distance_m
from websocket_manager import ws_manager, WSConnectionManager
from models import (
    UserRegister, UserLogin, DriverVerification, FleetRegistration,
    JobCreate, JobUpdate, QuoteCreate, QuoteUpdate, ChatMessage,
    WithdrawalRequest, RefundRequest, WalletRefundRequest, BankDetails,
    AdminCreate, SuggestionCreate, DriverRating,
    ForgotPasswordRequest, ResetPasswordRequest,
    EmailVerifyRequest, EmailResendRequest,
    GoogleSessionRequest, GoogleCompleteRequest,
    AdminChangePasswordRequest, ProfileUpdate,
    GeneralChatCreate, DeclineDriverBody,
)
from data.countries import COUNTRIES_DATA

logger = logging.getLogger("server")


def get_commission_rate(item_type: str | None) -> float:
    """Return the platform commission rate for a given item_type.
    Staff Transport jobs attract 20%; all others use the standard 8%."""
    if item_type == "staff_transport":
        return STAFF_TRANSPORT_COMMISSION_RATE
    return APP_COMMISSION_RATE


# Export everything (including underscore helpers) for `from routers.common import *`.
__all__ = [n for n in dir() if not n.startswith('__')]
