"""Central configuration — env vars, constants, shared infrastructure instances."""
import os
import logging
from pathlib import Path
from dotenv import load_dotenv
from slowapi import Limiter
from slowapi.util import get_remote_address

ROOT_DIR = Path(__file__).parent

# Only load .env when MONGO_URL isn't already provided by the environment.
if not os.environ.get("MONGO_URL"):
    load_dotenv(ROOT_DIR / ".env")

# ── MongoDB ────────────────────────────────────────────────────────────────
MONGO_URL: str = os.environ.get("MONGO_URL") or os.environ["MONGODB_URI"]
DB_NAME: str = os.environ["DB_NAME"]

# ── JWT ───────────────────────────────────────────────────────────────────
JWT_SECRET: str = os.environ["JWT_SECRET"]
JWT_ALGORITHM: str = "HS256"

# ── Paystack ──────────────────────────────────────────────────────────────
PAYSTACK_SECRET_KEY: str = os.environ.get("PAYSTACK_SECRET_KEY", "")
PAYSTACK_PUBLIC_KEY: str = os.environ.get("PAYSTACK_PUBLIC_KEY", "")

# ── App constants ─────────────────────────────────────────────────────────
APP_COMMISSION_RATE: float = 0.08  # 8% (standard)
STAFF_TRANSPORT_COMMISSION_RATE: float = 0.20  # 20% (staff transport)

# ── SMTP ──────────────────────────────────────────────────────────────────
SMTP_SERVER: str = os.environ.get("SMTP_SERVER", "smtp.gmail.com")
SMTP_PORT: int = int(os.environ.get("SMTP_PORT", "587"))
SMTP_USE_SSL: bool = os.environ.get("SMTP_USE_SSL", "false").lower() in ("1", "true", "yes")
SMTP_INFO_USERNAME: str = os.environ.get("SMTP_INFO_USERNAME") or os.environ.get("SMTP_USERNAME", "")
SMTP_INFO_PASSWORD: str = os.environ.get("SMTP_INFO_PASSWORD") or os.environ.get("SMTP_PASSWORD", "")
SMTP_SUPPORT_USERNAME: str = os.environ.get("SMTP_SUPPORT_USERNAME") or SMTP_INFO_USERNAME
SMTP_SUPPORT_PASSWORD: str = os.environ.get("SMTP_SUPPORT_PASSWORD") or SMTP_INFO_PASSWORD
SMTP_REPLY_TO: str = os.environ.get("SMTP_REPLY_TO") or SMTP_SUPPORT_USERNAME
SMTP_USERNAME: str = SMTP_INFO_USERNAME
SMTP_PASSWORD: str = SMTP_INFO_PASSWORD
SMTP_FROM_NAME: str = os.environ.get("SMTP_FROM_NAME", "Mover")

# ── Geocoding ─────────────────────────────────────────────────────────────
GPS_TOLERANCE_M: int = 200
NOMINATIM_URL: str = "https://nominatim.openstreetmap.org/search"
NOMINATIM_HEADERS: dict = {"User-Agent": "Mover-App/1.0 (support@mover.app)"}

# ── Rate limiter (shared across app + routers) ────────────────────────────
limiter: Limiter = Limiter(key_func=get_remote_address)

# ── Logging ───────────────────────────────────────────────────────────────
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s - %(name)s - %(levelname)s - %(message)s",
)
