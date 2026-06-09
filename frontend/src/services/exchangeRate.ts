/**
 * Live multi-currency exchange rates with 1-hour cache.
 *
 * Hits the backend's `/api/exchange-rates` proxy (which itself caches the
 * upstream ExchangeRate-API community endpoint server-side for 1 hour). This
 * way the client never needs an API key and we don't fan-out external calls
 * from every device.
 *
 * Returned rates are "1 <currency_code> = X ZAR" — i.e. multiply local→ZAR,
 * divide ZAR→local. ZAR is the platform billing currency.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';

const CACHE_KEY = '@mover:fx:rates_to_zar:v2';
const TTL_MS = 60 * 60 * 1000; // 1 hour
const FALLBACK_RATES_TO_ZAR: Record<string, number> = {
  ZAR: 1.0,
  USD: 18.5,
  EUR: 20.5,
  GBP: 24.0,
  NGN: 0.012,
  KES: 0.13,
  GHS: 1.6,
};

interface CachedRates {
  rates: Record<string, number>;
  fetchedAt: number;
}

let memoryCache: CachedRates | null = null;
let inflight: Promise<Record<string, number>> | null = null;

const isFresh = (entry: CachedRates | null): entry is CachedRates =>
  !!entry && Date.now() - entry.fetchedAt < TTL_MS && Object.keys(entry.rates).length > 1;

const readAsyncCache = async (): Promise<CachedRates | null> => {
  try {
    const raw = await AsyncStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedRates;
    if (!parsed?.rates || typeof parsed?.fetchedAt !== 'number') return null;
    return parsed;
  } catch {
    return null;
  }
};

const writeAsyncCache = async (entry: CachedRates): Promise<void> => {
  try {
    await AsyncStorage.setItem(CACHE_KEY, JSON.stringify(entry));
  } catch {}
};

const fetchFromBackend = async (): Promise<Record<string, number>> => {
  const base = (process.env.EXPO_PUBLIC_BACKEND_URL || '').replace(/\/$/, '');
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetch(`${base}/api/exchange-rates`, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    const rates = json?.rates_to_zar;
    if (!rates || typeof rates !== 'object' || !rates.ZAR) {
      throw new Error('Invalid rate payload');
    }
    return rates as Record<string, number>;
  } finally {
    clearTimeout(t);
  }
};

/** Returns the full "1 currency = X ZAR" rate map. Cached 1 hour. */
export async function getRatesToZar(): Promise<Record<string, number>> {
  if (isFresh(memoryCache)) return memoryCache.rates;

  if (!memoryCache) {
    const persisted = await readAsyncCache();
    if (persisted) memoryCache = persisted;
    if (isFresh(memoryCache)) return memoryCache!.rates;
  }

  if (inflight) return inflight;

  inflight = (async () => {
    try {
      const rates = await fetchFromBackend();
      const entry: CachedRates = { rates, fetchedAt: Date.now() };
      memoryCache = entry;
      writeAsyncCache(entry);
      return rates;
    } catch {
      return memoryCache?.rates ?? FALLBACK_RATES_TO_ZAR;
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

/** 1 <code> = X ZAR. Returns 1.0 for ZAR; falls back gracefully. */
export async function rateToZar(code: string): Promise<number> {
  const c = (code || 'ZAR').toUpperCase();
  if (c === 'ZAR') return 1.0;
  const r = await getRatesToZar();
  return r[c] || FALLBACK_RATES_TO_ZAR[c] || 1.0;
}

/** Convert `amount` from `fromCurrency` to ZAR. */
export async function convertToZar(amount: number, fromCurrency: string): Promise<number> {
  if (!amount) return 0;
  const rate = await rateToZar(fromCurrency);
  return amount * rate;
}

/** Convert a ZAR amount to `toCurrency`. */
export async function convertFromZar(amountZar: number, toCurrency: string): Promise<number> {
  if (!amountZar) return 0;
  const code = (toCurrency || 'ZAR').toUpperCase();
  if (code === 'ZAR') return amountZar;
  const rate = await rateToZar(code);
  if (!rate) return amountZar;
  return amountZar / rate;
}

/** Convert from one currency to another (via ZAR). */
export async function convertBetween(
  amount: number,
  from: string,
  to: string,
): Promise<number> {
  if (!amount) return 0;
  const zar = await convertToZar(amount, from);
  return convertFromZar(zar, to);
}

/** Synchronously returns whatever is currently in memory, or undefined. */
export function getCachedRatesToZar(): Record<string, number> | undefined {
  return memoryCache?.rates;
}

/* ===== Legacy USD↔ZAR helpers, kept for the older CurrencySelector ===== */
export async function getUsdToZarRate(): Promise<number> {
  return rateToZar('USD');
}
export async function convertUsdToZar(usd: number): Promise<number> {
  return convertToZar(usd, 'USD');
}
export function getCachedUsdToZarRate(): number | undefined {
  return memoryCache?.rates?.USD;
}

