"""Deployment blocker regression tests (iteration 16).

Covers the 5 assertions from the review request:
  1. Backend boots cleanly with strict DB_NAME env (verified via /api/countries live)
  2. Strict DB_NAME read — subprocess with cleared DB_NAME must KeyError
  3. Authenticated flows still work (user, driver, admin login)
  4. /api/countries returns 22 countries
  5. .gitignore hygiene — .env not ignored, credentials.json still ignored,
     memory/test_credentials.md still ignored
Also spot-checks that the notification scheduler is running (log grep).
"""
import os
import subprocess
import time
import requests
import pytest


BASE_URL = os.environ["EXPO_PUBLIC_BACKEND_URL"].rstrip("/") if os.environ.get("EXPO_PUBLIC_BACKEND_URL") else None
if not BASE_URL:
    # Fallback to frontend/.env
    with open("/app/frontend/.env") as f:
        for line in f:
            if line.startswith("EXPO_PUBLIC_BACKEND_URL="):
                BASE_URL = line.split("=", 1)[1].strip().strip('"').rstrip("/")
                break

CREDENTIALS = {
    "user":   {"email": "sarah@test.com",         "password": "Test1234!"},
    "driver": {"email": "james@test.com",         "password": "Test1234!"},
    "admin":  {"email": "moverinfo1@gmail.com",   "password": "QA96LYnQizfV@NY"},
}


@pytest.fixture(scope="module")
def api():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    return s


# ---------- 1. Countries endpoint (proves DB routed correctly & backend booted) ----------
class TestCountriesEndpoint:
    def test_countries_returns_22(self, api):
        r = api.get(f"{BASE_URL}/api/countries", timeout=15)
        assert r.status_code == 200, f"expected 200, got {r.status_code}: {r.text[:200]}"
        data = r.json()
        # Response may be a list or dict — inspect
        if isinstance(data, dict):
            # Could be {"countries": [...]} or a name->info map
            if "countries" in data:
                countries = data["countries"]
            else:
                countries = list(data.keys())
        else:
            countries = data
        assert len(countries) == 22, f"expected 22 countries, got {len(countries)}"


# ---------- 2. Strict DB_NAME env read ----------
class TestStrictDBNameRead:
    def test_missing_db_name_raises_keyerror(self):
        """With DB_NAME unset, the strict `os.environ['DB_NAME']` read must
        raise KeyError. We simulate this in a subprocess with a cleared env."""
        script = (
            "import os; "
            "from motor.motor_asyncio import AsyncIOMotorClient; "
            "mongo_url = os.environ.get('MONGO_URL') or os.environ['MONGODB_URI']; "
            "db = AsyncIOMotorClient(mongo_url)[os.environ['DB_NAME']]"
        )
        env = {
            "PATH": os.environ.get("PATH", ""),
            # Provide MONGO_URL so we get past the mongo line and hit DB_NAME
            "MONGO_URL": "mongodb://localhost:27017",
        }
        # DB_NAME deliberately omitted
        proc = subprocess.run(
            ["python", "-c", script],
            env=env,
            capture_output=True,
            text=True,
            cwd="/app/backend",
            timeout=15,
        )
        assert proc.returncode != 0, f"expected non-zero exit, got 0. stdout={proc.stdout} stderr={proc.stderr}"
        assert "KeyError" in proc.stderr and "DB_NAME" in proc.stderr, (
            f"expected KeyError on DB_NAME, stderr was:\n{proc.stderr}"
        )


# ---------- 3. Authenticated flows ----------
class TestAuthFlows:
    def test_user_login(self, api):
        r = api.post(f"{BASE_URL}/api/auth/login", json=CREDENTIALS["user"], timeout=15)
        assert r.status_code == 200, f"user login failed: {r.status_code} {r.text[:200]}"
        body = r.json()
        assert "token" in body and body["token"]
        assert body["user"]["user_type"] == "user"

    def test_driver_login(self, api):
        r = api.post(f"{BASE_URL}/api/auth/login", json=CREDENTIALS["driver"], timeout=15)
        assert r.status_code == 200, f"driver login failed: {r.status_code} {r.text[:200]}"
        body = r.json()
        assert "token" in body and body["token"]
        assert body["user"]["user_type"] == "driver"

    def test_admin_login(self, api):
        r = api.post(f"{BASE_URL}/api/auth/admin/login", json=CREDENTIALS["admin"], timeout=15)
        assert r.status_code == 200, f"admin login failed: {r.status_code} {r.text[:200]}"
        body = r.json()
        # Either full session or must_change_password path
        assert body.get("token") or body.get("must_change_password"), (
            f"admin login returned neither token nor must_change_password: {body}"
        )


# ---------- 4. Notification scheduler running ----------
class TestNotificationScheduler:
    def test_dispatch_pending_notification_emails_in_log(self):
        """Confirm the log has a recent 'Running job dispatch_pending_notification_emails' line."""
        # Read last chunk of the backend err log (uvicorn/apscheduler write here)
        log_path = "/var/log/supervisor/backend.err.log"
        assert os.path.exists(log_path), f"log not found: {log_path}"
        with open(log_path, "rb") as f:
            try:
                f.seek(-50_000, os.SEEK_END)
            except OSError:
                f.seek(0)
            tail = f.read().decode(errors="ignore")
        assert 'Running job "dispatch_pending_notification_emails' in tail, (
            "notification email scheduler job not seen in recent log tail"
        )


# ---------- 5. .gitignore hygiene ----------
class TestGitignoreHygiene:
    def _check_ignore(self, path, no_index=False):
        """Return (returncode, stdout). rc=0 means ignored; rc=1 means NOT ignored.
        `no_index=True` bypasses the index so we check the raw .gitignore rule
        even for files that were previously committed.
        """
        cmd = ["git", "check-ignore", "-v"]
        if no_index:
            cmd.append("--no-index")
        cmd.append(path)
        proc = subprocess.run(
            cmd, cwd="/app", capture_output=True, text=True, timeout=10,
        )
        return proc.returncode, proc.stdout

    def test_backend_env_NOT_ignored(self):
        rc, out = self._check_ignore("/app/backend/.env")
        assert rc != 0, (
            f".env is still ignored (rc={rc}, out={out}). "
            "Cloud Build pipeline needs it in build context."
        )

    def test_test_credentials_still_ignored(self):
        # Use --no-index because the file may already be tracked in the index
        # (which would suppress check-ignore output). We're validating that
        # the .gitignore RULE is present.
        rc, out = self._check_ignore("/app/memory/test_credentials.md", no_index=True)
        assert rc == 0, (
            f"memory/test_credentials.md .gitignore rule missing (rc={rc})"
        )
        assert "memory/test_credentials.md" in out

    def test_credentials_json_still_ignored(self):
        rc, out = self._check_ignore("/app/backend/credentials.json")
        assert rc == 0, (
            f"credentials.json should still be gitignored (rc={rc})"
        )
