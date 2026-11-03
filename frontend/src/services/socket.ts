/**
 * Lightweight WebSocket helper for real-time chat rooms.
 *
 * Design goals:
 *  - Additive to the existing REST + polling flow. If the socket fails to
 *    connect (network, backend restart, cold start) the caller still polls
 *    and nothing breaks.
 *  - Auto reconnect with capped exponential backoff.
 *  - Heartbeat every 25s so proxies don't idle-close the socket.
 *  - Simple room API: `subscribe(room, onMessage)` returns `unsubscribe()`.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

type Handler = (msg: any) => void;

const API_URL = process.env.EXPO_PUBLIC_BACKEND_URL || '';

function toWsUrl(path: string): string {
  // API_URL is like "https://foo.bar.com" — convert to wss://
  // If empty (local dev), fall back to the same origin the app is served on.
  const base = API_URL || '';
  if (base.startsWith('https://')) return 'wss://' + base.slice(8) + path;
  if (base.startsWith('http://')) return 'ws://' + base.slice(7) + path;
  // No scheme configured — construct from location (web) or leave blank.
  return path;
}

async function pickToken(useAdminToken: boolean): Promise<string | null> {
  if (useAdminToken) {
    return (await AsyncStorage.getItem('adminToken')) ||
           (await AsyncStorage.getItem('token'));
  }
  return (await AsyncStorage.getItem('token')) ||
         (await AsyncStorage.getItem('adminToken'));
}

interface RoomState {
  ws: WebSocket | null;
  path: string;
  handlers: Set<Handler>;
  useAdminToken: boolean;
  reconnectAttempts: number;
  reconnectTimer: any;
  heartbeatTimer: any;
  closed: boolean;
}

const rooms: Map<string, RoomState> = new Map();

async function openSocket(state: RoomState) {
  if (state.closed) return;
  const token = await pickToken(state.useAdminToken);
  if (!token) return; // Not logged in yet — silently skip. Polling still works.
  const url = toWsUrl(state.path) + `?token=${encodeURIComponent(token)}`;
  try {
    const ws = new WebSocket(url);
    state.ws = ws;

    ws.onopen = () => {
      state.reconnectAttempts = 0;
      // Heartbeat every 25s
      if (state.heartbeatTimer) clearInterval(state.heartbeatTimer);
      state.heartbeatTimer = setInterval(() => {
        try { ws.send('ping'); } catch { /* noop */ }
      }, 25000);
    };

    ws.onmessage = (evt) => {
      let data: any = null;
      try { data = JSON.parse(evt.data); } catch { return; }
      if (!data || data.type === 'pong' || data.type === 'connected') return;
      state.handlers.forEach(h => {
        try { h(data); } catch { /* handler crash shouldn't kill socket */ }
      });
    };

    ws.onerror = () => { /* onclose will handle reconnect */ };

    ws.onclose = () => {
      if (state.heartbeatTimer) { clearInterval(state.heartbeatTimer); state.heartbeatTimer = null; }
      state.ws = null;
      if (state.closed || state.handlers.size === 0) return;
      // Exponential backoff: 1s → 2s → 4s → … capped at 30s
      state.reconnectAttempts += 1;
      const delay = Math.min(30000, 1000 * Math.pow(2, state.reconnectAttempts - 1));
      state.reconnectTimer = setTimeout(() => openSocket(state), delay);
    };
  } catch {
    // If constructor throws, retry with backoff
    state.reconnectAttempts += 1;
    const delay = Math.min(30000, 1000 * Math.pow(2, state.reconnectAttempts - 1));
    state.reconnectTimer = setTimeout(() => openSocket(state), delay);
  }
}

/**
 * Subscribe to a room. Returns an unsubscribe function.
 *
 * @param room "support:<chatId>" | "job:<jobId>" | "location:<jobId>"
 * @param onMessage handler invoked for every incoming server message
 * @param opts.useAdminToken pass true when the caller is authenticated as admin
 */
export function subscribeToRoom(
  room: string,
  onMessage: Handler,
  opts: { useAdminToken?: boolean } = {}
): () => void {
  // Convert room → path.
  let path = '';
  if (room.startsWith('support:'))  path = `/api/ws/support-chat/${room.slice(8)}`;
  else if (room.startsWith('job:')) path = `/api/ws/job-chat/${room.slice(4)}`;
  else if (room.startsWith('location:')) path = `/api/ws/location/${room.slice(9)}`;
  else return () => {};

  let state = rooms.get(room);
  if (!state) {
    state = {
      ws: null,
      path,
      handlers: new Set(),
      useAdminToken: !!opts.useAdminToken,
      reconnectAttempts: 0,
      reconnectTimer: null,
      heartbeatTimer: null,
      closed: false,
    };
    rooms.set(room, state);
    openSocket(state);
  }
  state.handlers.add(onMessage);

  return () => {
    if (!state) return;
    state.handlers.delete(onMessage);
    if (state.handlers.size === 0) {
      state.closed = true;
      if (state.reconnectTimer) clearTimeout(state.reconnectTimer);
      if (state.heartbeatTimer) clearInterval(state.heartbeatTimer);
      try { state.ws?.close(); } catch { /* noop */ }
      rooms.delete(room);
    }
  };
}

/**
 * Send a JSON message to a room's open WebSocket.
 * Used by drivers to emit live location updates.
 * Silently no-ops if the socket is not yet open.
 */
export function sendToRoom(room: string, data: any): void {
  const state = rooms.get(room);
  if (!state?.ws || state.ws.readyState !== WebSocket.OPEN) return;
  try {
    state.ws.send(JSON.stringify(data));
  } catch { /* noop */ }
}
