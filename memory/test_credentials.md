# Test Credentials

> **Note**: This file lives in `/app/memory/` and is used by the internal
> testing_agent for automated flows. It is NOT shipped in production
> deployment artifacts.

## Admin (seeded on fresh deploy)
- Email: `moverinfo1@gmail.com`
- Password: value of `DEFAULT_ADMIN_PASSWORD` env var (currently `2AfPncYo7QAsVqby5Te0qSqWTi2uzHPi`)
- **First login prompts a password change** — if you've already logged in on this environment, use the password you set.
- Password may be rotated by the scheduled `rotate_admin_password_if_due` job every 90 days.

## Test User (created manually during QA — NOT auto-seeded)
- Email: `sarah@test.com`
- Password: `Test1234!`
- Country: South Africa
- Note: Only exists on dev/staging DBs where this account was registered manually. On a fresh production deploy this user must be re-registered via `/auth/register`.

## Test Driver (created manually during QA — NOT auto-seeded)
- Email: `james@test.com`
- Password: `Test1234!`
- Note: Only exists where manually registered. Not seeded automatically.

## Google Sign-in (Emergent managed) — Users & Drivers only
- No app password. Real Google login can't be automated; to test the sign-up completion
  path, insert a doc into `google_pending_signups`
  `{ticket, email, full_name, surname, picture, created_at, expires_at(+30m, naive UTC)}`
  then POST `/api/auth/google/complete` with that `signup_ticket`.
- Existing accounts signing in with Google keep their role (user/driver). Admin emails are refused.

## Previously-Rotated Admin Credentials (dev history)
- Historical password from previous manual rotation: `QA96LYnQizfV@NY` — may still work on dev DB if rotation hasn't wiped it.
