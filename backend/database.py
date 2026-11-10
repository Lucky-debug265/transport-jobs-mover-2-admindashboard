"""MongoDB client and collection helpers."""
import logging
from motor.motor_asyncio import AsyncIOMotorClient
from config import MONGO_URL, DB_NAME

logger = logging.getLogger(__name__)

client: AsyncIOMotorClient = AsyncIOMotorClient(MONGO_URL)
db = client[DB_NAME]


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
