/**
 * Backend base URL — resolved automatically per environment.
 * Preview  : EXPO_PUBLIC_BACKEND_URL is set to the proxy URL by Expo/Emergent,
 *            so /api/* calls are forwarded to the local backend on port 8001.
 * Production: Emergent sets EXPO_PUBLIC_BACKEND_URL to the live deployment URL,
 *             so /api/* calls reach the deployed backend automatically.
 * No manual switching is ever needed.
 */
export const API_BASE_URL = (
  process.env.EXPO_PUBLIC_BACKEND_URL || 'https://mover-driver-app.emergent.host'
).replace(/\/$/, '');

/** Admin is signed out after this much inactivity. */
export const IDLE_TIMEOUT_MS = 30 * 60 * 1000;
