/**
 * Offline photo/action upload queue.
 *
 * The driver flow uploads pickup + drop-off proof photos as part of
 * `driverStart` and `driverArrived` API calls (photos are base64-embedded
 * in the JSON body). When the driver is on the road with a spotty
 * connection, a failed request means they'd have to redo the whole
 * modal, re-pick photos, and re-submit — a painful UX.
 *
 * This module persists such payloads in AsyncStorage the moment the user
 * attempts to submit. If the network fails, the payload stays queued and
 * we auto-retry when:
 *  - NetInfo reports the device is online again
 *  - The app comes back to the foreground
 *  - The user manually re-opens the app
 *
 * Design notes:
 *  - Payloads are opaque `{action, args}` objects. The queue delegates
 *    the actual API call back to a caller-registered `executor` so this
 *    file stays free of jobAPI/chatAPI imports (no circular deps).
 *  - Every item has a stable `id` so consumers can render a "syncing…"
 *    indicator.
 *  - Failed retries are logged but never surfaced as blocking errors;
 *    we simply try again on the next connectivity event.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import { AppState } from 'react-native';

const QUEUE_KEY = 'mover.uploadQueue.v1';

export type QueuedAction =
  | { id: string; type: 'driverStart'; jobId: string; photos: string[]; lat?: number; lng?: number; createdAt: number }
  | { id: string; type: 'driverArrived'; jobId: string; photos: string[]; lat?: number; lng?: number; createdAt: number };

type Executor = (action: QueuedAction) => Promise<void>;
type Listener = (queue: QueuedAction[]) => void;

let executor: Executor | null = null;
const listeners = new Set<Listener>();
let flushing = false;
let inited = false;

async function readQueue(): Promise<QueuedAction[]> {
  try {
    const raw = await AsyncStorage.getItem(QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function writeQueue(q: QueuedAction[]) {
  try {
    await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(q));
  } catch (e) {
    console.warn('uploadQueue: write failed', e);
  }
  listeners.forEach(l => { try { l(q); } catch {} });
}

export function subscribeQueue(l: Listener): () => void {
  listeners.add(l);
  // Emit initial state
  readQueue().then(q => { try { l(q); } catch {} });
  return () => { listeners.delete(l); };
}

export async function getQueue(): Promise<QueuedAction[]> {
  return readQueue();
}

export function registerExecutor(fn: Executor) {
  executor = fn;
  // Kick off a flush in case items are already sitting from a prior session.
  flush();
}

/** Enqueue an action. Returns true if it was queued (i.e. saved locally). */
export async function enqueueAction(action: Omit<QueuedAction, 'id' | 'createdAt'>): Promise<string> {
  const id = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const item = { ...action, id, createdAt: Date.now() } as QueuedAction;
  const q = await readQueue();
  q.push(item);
  await writeQueue(q);
  // Try immediately in case we're online; failure is silent (it stays queued).
  flush();
  return id;
}

async function removeById(id: string) {
  const q = await readQueue();
  const next = q.filter(a => a.id !== id);
  if (next.length !== q.length) await writeQueue(next);
}

/**
 * Attempt to flush the entire queue in FIFO order. Safe to call at any
 * time; concurrent calls are collapsed via the `flushing` flag.
 */
export async function flush(): Promise<void> {
  if (flushing || !executor) return;
  flushing = true;
  try {
    let q = await readQueue();
    while (q.length > 0) {
      const head = q[0];
      try {
        await executor(head);
        await removeById(head.id);
        q = await readQueue();
      } catch (e: any) {
        // Distinguish "no network" from "server rejected". If the server
        // rejected (4xx status), don't loop forever — drop the item so
        // the queue can drain. Otherwise (timeout / network) stop and
        // wait for the next connectivity event.
        const status = e?.response?.status;
        if (status && status >= 400 && status < 500) {
          console.warn(`uploadQueue: dropping ${head.type} (server rejected ${status})`, e);
          await removeById(head.id);
          q = await readQueue();
          continue;
        }
        // Network / 5xx — pause and retry later.
        break;
      }
    }
  } finally {
    flushing = false;
  }
}

/** Wire up automatic flush triggers. Idempotent. */
export function initAutoFlush() {
  if (inited) return;
  inited = true;
  // 1) Re-flush whenever the network is reachable
  NetInfo.addEventListener(state => {
    if (state.isConnected && state.isInternetReachable !== false) flush();
  });
  // 2) Re-flush when the app returns to the foreground
  AppState.addEventListener('change', s => {
    if (s === 'active') flush();
  });
}
