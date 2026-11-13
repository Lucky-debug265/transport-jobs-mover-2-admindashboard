/**
 * Mover Admin talks directly to the live Mover backend so all data stays in
 * sync with the customer/driver app. Override with EXPO_PUBLIC_ADMIN_API_URL.
 */
export const API_BASE_URL = (
  process.env.EXPO_PUBLIC_ADMIN_API_URL || 'https://mover-driver-app.emergent.host'
).replace(/\/$/, '');

/** Admin is signed out after this much inactivity. */
export const IDLE_TIMEOUT_MS = 30 * 60 * 1000;
