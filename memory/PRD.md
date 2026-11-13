# Mover — Product Requirements Document

## App Overview
Mover is a multi-role mobile marketplace (Admin / User / Driver) built with Expo React Native + FastAPI + MongoDB. Users post moving jobs, drivers submit quotes with optional labour headcount, admins mediate disputes and monitor in-progress jobs.

## Current Feature Set (production-ready)

### User
- Post jobs, receive & accept driver quotes, pay via Paystack (LIVE), Paystack callback + wallet credits
- Drop-off confirmation modal, live job chat (now real-time via WebSockets), dispute/support chat
- Multi-currency display via exchange-rate service; register/login with country → currency mapping

### Driver
- Submit / edit quotes with optional labour field, start & arrive workflow with photo proof (1–3 pickup, ≥2 drop-off)
- **NEW: Offline photo queue** — pickup/drop-off submissions auto-save to AsyncStorage on network failure and re-sync on reconnect via NetInfo + AppState hooks; visible warning banner shows pending count
- GPS mismatch detection, cancel job, withdraw earnings, review pending balance

### Admin
- Full dashboard, revenue by country, in-progress jobs with granular driver/user completion checkboxes + labour visibility
- Disputes & support chat management: 3-role bubble scheme, resolve button, 2-day stale auto-resolve, 30-day auto-purge
- Notification fan-out to full-access admins via APScheduler
- Change password (forced on first login after rotation), audit logs

### Cross-cutting
- **NEW: Real-time chat via WebSockets** at `/api/ws/support-chat/{id}` and `/api/ws/job-chat/{id}` — REST polling kept as safety-net (15s cadence for support, driver by loadJob for job)
- Rotating JWT secret (30-day cadence, 7-day grace), rotating admin password (90-day)
- Live SMTP dispatch (info@ + support@ mailboxes), 6-digit email verification
- Dynamic MongoDB connection (Atlas → local fallback)
- Live Paystack keys, Play/App Store review prompt with correct package identity

## Architecture
```
/app
├── backend
│   ├── server.py                # Monolith (~6000 lines, split in progress)
│   ├── data/countries.py        # NEW — COUNTRIES_DATA moved here
│   ├── routers/countries.py     # NEW — first extracted router (seed)
│   └── tests/                   # 20+ regression tests
└── frontend
    ├── app.json                 # android.package = org.wheelymovers.mover
    ├── app/                     # expo-router screens
    └── src
        ├── services/api.ts
        ├── services/socket.ts       # NEW — WebSocket helper w/ reconnect
        ├── services/uploadQueue.ts  # NEW — offline photo queue
        └── ...
```

## Recent Changes (this session)

### Android Package Rename — Play Console fix
- `expo.android.package`: `com.mover.app` → `org.wheelymovers.mover` (matches iOS)
- Play Store & App Store URLs in `ReviewPrompt.tsx` updated
- Zero remaining references to old package name anywhere in source

### Real-Time Chat (WebSockets)
- Backend: `WSConnectionManager` + 2 endpoints on api_router (accept-first for ingress compatibility)
- Broadcast is fired after successful REST message insert, so persistence + notifications + unread counters remain source of truth
- Frontend: `subscribeToRoom("support:<id>", handler)` / `subscribeToRoom("job:<id>", handler)` with exponential-backoff reconnect + 25s heartbeat
- Support chat poll interval dropped from 3s → 15s (safety net)
- Job-details screens (user + driver) refresh via WS event

### Offline Photo Queue
- `uploadQueue.ts` — AsyncStorage-backed FIFO queue with pluggable executor
- NetInfo `isConnected` + AppState 'active' triggers auto-flush
- 4xx server rejects drop from queue; 5xx / network errors retry
- Wired into driver `submitStartJob` + `submitArrived` (only kicks in when `!error?.response`, i.e. true network failure)
- UI: amber sync banner in driver job-details when `queuePending > 0`

### Server Refactor Seed
- 3 `/api/countries*` endpoints extracted to `routers/countries.py`
- `COUNTRIES_DATA` moved to `data/countries.py`, still imported by server.py for existing consumers (registration flow, revenue-by-country)
- Includes documented pattern for future extraction of auth/, jobs/, chat/, admin/ routers

### Google Sign-in (Emergent managed) — Users & Drivers
- "Continue with Google" on Login (role from existing account; new accounts pick role) and Register (role already chosen)
- Backend: `POST /api/auth/session` (exchanges one-time session_id → existing account gets 90-day JWT with `tv`; new email gets 30-min `signup_ticket` in `google_pending_signups`, TTL index), `POST /api/auth/google/complete` (role, name, address, country, province, terms → creates account, email_verified=true, drivers pending verification)
- Frontend: `src/services/googleAuth.ts`, `app/(auth)/google-complete.tsx`, root layout handles web redirect + Android cold-start deep link; `src/utils/alert.ts` for web-safe alerts
- Admin emails refused; "Log out everywhere" revokes Google sessions too

### Deployment fixes
- Root `.gitignore` no longer excludes `.env` files (was stripping config from cloud build)
- Removed hand-written `frontend/eas.json` (pipeline generates its own)

## Testing Status
- `/app/test_reports/iteration_21.json` — Google sign-in 12/12 backend PASS, frontend flows PASS; web alert + ticket race + non-JSON 500 fixed afterwards
- `/app/test_reports/iteration_19.json` — 16/17 backend tests PASS, 1 SKIPPED (non-blocking user-registration currency assertion), 9/9 deployment regression PASS, frontend web preview PASS, zero console errors
- Known non-blocking observation: FastAPI 4-digit WS close codes were downgraded by ingress → fixed by accepting-then-closing

## Deployment
- Ready for a new build via **Emergent Publish button** (top-right). The AAB it generates will carry `org.wheelymovers.mover` and no `com.mover.app.firebaseinitprovider` conflict.
- Firebase (optional): if native push/analytics is needed, upload a new `google-services.json` tied to `org.wheelymovers.mover` before the next production build.

## Credentials
- Admin: `moverinfo1@gmail.com` / `QA96LYnQizfV@NY`
- Test User: `sarah@test.com` / `Test1234!`
- Test Driver: `james@test.com` / `Test1234!`

## Open Backlog
- Firebase reconnect for `org.wheelymovers.mover` (needs new google-services.json from user)
- Continue routers/ extraction: auth → jobs → chat → admin → support
- Native push notifications (requires user to deploy + generate build + provide Firebase file)

## Update — Backend split + cleanup (Nov 2026)
- server.py (6,092 lines) split into routers/: auth, users, drivers, jobs, quotes, payments, chat, refunds, misc, admin, disputes, support, tracking, admin_manage, countries (+ routers/common.py shared imports). server.py (~710 lines) keeps app setup, startup tasks, scheduler. All 119 routes unchanged (47/47 regression tests pass).
- Fixed "Unexpected text node" warnings on driver job-details (`!!value &&` guards).
- Driver job-details shows friendly vehicle label (e.g. "Small Vehicle").
- Fixed late_action_reopen missing refund log entry (refund_user/currency undefined).
- Deleted leftover test job 6af6c86e + its quote.

## Update — Standalone "Mover Admin" app (Nov 2026)
- Frontend is now admin-only. User/driver screens, registration, Google sign-in, onboarding, landing and legal pages were deleted. Backend code is unchanged.
- Entry: `/` redirects to `/(auth)/admin-login` (or the dashboard if signed in). The root layout redirects every non-auth route when there is no session. Only the admin token is used.
- Backend: `src/config.ts` reads EXPO_PUBLIC_ADMIN_API_URL from frontend/.env (falls back to https://mover-driver-app.emergent.host). api.ts, socket.ts and pending-drivers all use it.
- Auto sign-out after 30 min of inactivity (`src/hooks/useIdleLogout.ts` plus `touch()`/`isIdleExpired()` in authStore, key `adminLastActive`).
- app.json: name "Mover Admin", slug mover-admin, bundle/package org.wheelymovers.moveradmin. Removed google-services, location and camera permissions.
- Pending: the live admin password differs from the dev one (the user must use their live admin login).
