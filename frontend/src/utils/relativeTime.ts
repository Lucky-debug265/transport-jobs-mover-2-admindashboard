/**
 * Relative-time helpers for in-app notifications.
 *
 * The backend stores `created_at` as `datetime.utcnow().isoformat()` which
 * produces ISO strings WITHOUT a timezone suffix (e.g. "2026-06-09T20:00:00").
 * JavaScript's `new Date(str)` interprets such strings as LOCAL time, which
 * causes "Just now" entries to appear hours off. We normalise the string to
 * explicit UTC before parsing.
 */

import { useEffect, useState } from 'react';

/** Parse a backend ISO date string, treating naive strings as UTC. */
export function parseServerDate(input: string | Date | null | undefined): Date {
  if (!input) return new Date(NaN);
  if (input instanceof Date) return input;
  const s = String(input).trim();
  // If it already has an explicit zone (Z or +HH:MM / -HH:MM at the tail), use as-is.
  const hasZone = /Z$|[+-]\d{2}:?\d{2}$/.test(s);
  return new Date(hasZone ? s : `${s}Z`);
}

/**
 * Human-friendly relative timestamp (e.g. "Just now", "5m ago", "2h ago").
 * `now` is optional so callers can pass a ticking value from `useNow()` to
 * keep the label live without re-fetching.
 */
export function formatNotifTime(
  dateStr: string | Date | null | undefined,
  now: Date = new Date(),
): string {
  const date = parseServerDate(dateStr);
  if (isNaN(date.getTime())) return '';

  const diffMs = Math.max(0, now.getTime() - date.getTime());
  const diffSecs = Math.floor(diffMs / 1000);
  const diffMins = Math.floor(diffMs / 60_000);
  const diffHours = Math.floor(diffMs / 3_600_000);
  const diffDays = Math.floor(diffMs / 86_400_000);

  if (diffSecs < 10) return 'Just now';
  if (diffSecs < 60) return `${diffSecs}s ago`;
  if (diffMins < 60) return `${diffMins}m ago`;
  if (diffHours < 24) return `${diffHours}h ago`;
  if (diffDays < 7) return `${diffDays}d ago`;
  return date.toLocaleDateString();
}

/**
 * React hook that returns a `Date` value which advances every `intervalMs`
 * (default 30s). Use it as the second argument to `formatNotifTime` so that
 * relative timestamps tick live while the screen is mounted.
 */
export function useNow(intervalMs: number = 30_000): Date {
  const [now, setNow] = useState<Date>(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

/**
 * Format a backend ISO timestamp as a local wall-clock time (e.g. "10:03 PM").
 * Backend stores naive UTC; `parseServerDate` appends Z so toLocale* uses the
 * device's actual time zone.
 */
export function formatLocalTime(
  dateStr: string | Date | null | undefined,
): string {
  const d = parseServerDate(dateStr);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

/**
 * Format a backend ISO timestamp as a local date+time string for list rows
 * (e.g. "29 Jun 2026, 22:03"). Honours the device locale.
 */
export function formatLocalDateTime(
  dateStr: string | Date | null | undefined,
): string {
  const d = parseServerDate(dateStr);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleString();
}
