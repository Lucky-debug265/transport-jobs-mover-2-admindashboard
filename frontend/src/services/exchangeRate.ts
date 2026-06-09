import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Live USD→ZAR exchange rate with 1-hour cache.
 *
 * Uses the free, key-less ExchangeRate-API community endpoint
 * (https://open.er-api.com/v6/latest/USD). If the network is unreachable, falls
 * back to the most recent cached value, then to a sane static fallback so the
 * checkout UI never breaks.
 */

const CACHE_KEY = '@mover:fx:usd_zar:v1';
const TTL_MS = 60 * 60 * 1000; // 1 hour
const FALLBACK_RATE = 18.5; // last-resort static rate; only used if network + cache both fail

interface CachedRate {
  rate: number;
  fetchedAt: number;
}

let memoryCache: CachedRate | null = null;
let inflight: Promise<number> | null = null;

const isFresh = (entry: CachedRate | null): entry is CachedRate =>
  !!entry && typeof entry.rate === 'number' && Date.now() - entry.fetchedAt < TTL_MS;

const readAsyncCache = async (): Promise<CachedRate | null> => {
  try {
    const raw = await AsyncStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedRate;
    if (typeof parsed?.rate !== 'number' || typeof parsed?.fetchedAt !== 'number') return null;
    return parsed;
  } catch {
    return null;
  }
};

const writeAsyncCache = async (entry: CachedRate): Promise<void> => {
  try {
    await AsyncStorage.setItem(CACHE_KEY, JSON.stringify(entry));
  } catch {}
};

const fetchFromNetwork = async (): Promise<number> => {
  const ctrl = new AbortController();
  const timeout = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetch('https://open.er-api.com/v6/latest/USD', { signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    const rate = json?.rates?.ZAR;
    if (typeof rate !== 'number' || !isFinite(rate) || rate <= 0) {
      throw new Error('Invalid rate payload');
    }
    return rate;
  } finally {
    clearTimeout(timeout);
  }
};

/**
 * Returns the current USD→ZAR rate. Hits the network at most once per hour and
 * de-duplicates concurrent callers. Safe to call from anywhere in the app.
 */
export async function getUsdToZarRate(): Promise<number> {
  if (isFresh(memoryCache)) return memoryCache.rate;

  if (!memoryCache) {
    const persisted = await readAsyncCache();
    if (persisted) memoryCache = persisted;
    if (isFresh(memoryCache)) return memoryCache!.rate;
  }

  if (inflight) return inflight;

  inflight = (async () => {
    try {
      const rate = await fetchFromNetwork();
      const entry: CachedRate = { rate, fetchedAt: Date.now() };
      memoryCache = entry;
      writeAsyncCache(entry); // fire-and-forget
      return rate;
    } catch {
      // Fall back to stale cache or static rate
      return memoryCache?.rate ?? FALLBACK_RATE;
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

/** Convert a USD amount to ZAR using the live rate. */
export async function convertUsdToZar(usd: number): Promise<number> {
  const rate = await getUsdToZarRate();
  return usd * rate;
}

/** Synchronously returns whatever rate is currently in memory, or undefined. */
export function getCachedUsdToZarRate(): number | undefined {
  return memoryCache?.rate;
}
