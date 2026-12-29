import { EVENTS } from './constants';

const CLIENT_ID_KEY = 'cf_game_client_id';
const SESSION_KEY = 'cf_game_session';
const MAX_UNANSWERED_PINGS = 4; // One ping every 4s: about 16s without an answer...
const ANSWER_MS = 8_000; // A server that takes longer than this for a tiny request counts as not there
const MAX_SILENCE_MS = 12_000; // ...and nothing else arriving either means the connection is dead

function hasInviteRoomParam() {
  try {
    const params = new URLSearchParams(window.location.search);
    const code = (params.get('room') || '').trim().toUpperCase();
    return /^[A-Z0-9]{6}$/.test(code);
  } catch {
    return false;
  }
}

function generateFreshClientId() {
  return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
    : Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}

function getOrCreateClientId() {
  // Opening an explicit invite link (?room=XXXXXX) always gets a fresh player identity
  // so duplicating the host tab never collides with the host's clientId or session!
  if (hasInviteRoomParam()) {
    const fresh = generateFreshClientId();
    try {
      sessionStorage.setItem(CLIENT_ID_KEY, fresh);
      sessionStorage.removeItem(SESSION_KEY);
    } catch {
      // ignore
    }
    return fresh;
  }

  try {
    const existing = sessionStorage.getItem(CLIENT_ID_KEY);
    if (existing && existing.length >= 8) return existing;
  } catch {
    // ignore storage errors
  }
  const id = generateFreshClientId();
  try {
    sessionStorage.setItem(CLIENT_ID_KEY, id);
  } catch {
    // ignore
  }
  return id;
}

function loadSavedSession() {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && parsed.roomId && parsed.sessionToken) return parsed;
  } catch {
    // ignore
  }
  return null;
}

function saveSession(session) {
  try {
    if (!session) sessionStorage.removeItem(SESSION_KEY);
    else sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch {
    // ignore
  }
}

const WORKER_API_ORIGIN = 'https://tranhiigame.phamtranhuy.workers.dev';

function getBaseOrigin() {
  const custom = import.meta.env.VITE_CF_API_URL;
  if (custom) return custom.replace(/\/+$/, '');
  const host = window.location.hostname;
  if (host === 'raymondgame.pages.dev' || host.endsWith('.raymondgame.pages.dev')) {
    return WORKER_API_ORIGIN;
  }
  return window.location.origin;
}

const patience = () => (typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(ANSWER_MS) : undefined);

/** What is going on in these rooms: { [id]: info, or null when the room is gone } */
export async function fetchRoomStatus(ids) {
  const res = await fetch(`${getBaseOrigin()}/api/rooms/status?ids=${ids.join(',')}`, { cache: 'no-store' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()).rooms;
}

function toWsOrigin(httpOrigin) {
  return httpOrigin.replace(/^http/, 'ws');
}

/** Where the WebSockets of this page go. */
export const wsOrigin = () => toWsOrigin(getBaseOrigin());

class CloudflareGameSocket {
  constructor() {
    this.id = getOrCreateClientId();
    this.listeners = new Map();
    this.ws = null;
    this.intentionalClose = false;
    this.heartbeatTimer = null;
    this.retryTimer = null;
    this.healthTimer = null;
    this.connected = false;
    this.clockOffsetMs = 0;
    this.rttMs = 60;
    this.rttSamples = 0;
    this.pendingPings = new Map();
    this.lastMessageAt = 0;
    this.activeSession = loadSavedSession();
    this.isAutoResuming = false;
    this.reconnectAttempts = 0;
    this.wish = 0; // Counts "open/join/leave", so a slow answer to an older one is ignored
  }

  getServerNow() {
    return Date.now() + this.clockOffsetMs;
  }

  getRttMs() {
    return Math.max(8, Math.min(450, this.rttMs));
  }

  getHalfRttMs() {
    return this.getRttMs() / 2;
  }

  on(event, fn) {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set());
    this.listeners.get(event).add(fn);
    return this;
  }

  off(event, fn) {
    if (!event) {
      this.listeners.clear();
      return this;
    }
    if (!fn) {
      this.listeners.delete(event);
      return this;
    }
    const set = this.listeners.get(event);
    if (set) set.delete(fn);
    return this;
  }

  _trigger(event, payload) {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const fn of set) {
      try {
        fn(payload);
      } catch (err) {
        console.error(`[WS] Handler error for "${event}":`, err);
      }
    }
  }

  clearSavedSession() {
    this.activeSession = null;
    saveSession(null);
  }

  connect() {
    this._checkHealth(false);
    return this;
  }

  async _checkHealth(isRetry) {
    clearTimeout(this.healthTimer);
    const t0 = Date.now();
    try {
      const res = await fetch(`${getBaseOrigin()}/api/status`, { cache: 'no-store', signal: patience() });
      const data = await res.json();
      if (!res.ok || !data?.ok) throw new Error(`HTTP ${res.status}`);

      if (typeof data.serverTime === 'number') {
        const rtt = Date.now() - t0;
        this.clockOffsetMs = data.serverTime - (t0 + rtt / 2);
      }

      const wasConnected = this.connected;
      this.connected = true;
      this._trigger(isRetry && wasConnected ? 'reconnect' : 'connect');

      // Automatically attempt to resume saved room session (F5 refresh / tab reload)
      if (this.activeSession && !this.ws) {
        this.isAutoResuming = true;
        this._openRoomSocket(this.activeSession.roomId, EVENTS.RESUME_ROOM, {
          roomId: this.activeSession.roomId,
          sessionToken: this.activeSession.sessionToken,
        });
      }
    } catch {
      this.connected = false;
      this._trigger(isRetry ? 'reconnect_attempt' : 'disconnect');
      this.healthTimer = setTimeout(() => this._checkHealth(true), 2500);
    }
  }

  _closeRoomSocket(clearSession = false) {
    clearInterval(this.heartbeatTimer);
    clearTimeout(this.retryTimer);
    this.heartbeatTimer = null;
    this.retryTimer = null;
    if (clearSession) this.clearSavedSession();

    if (this.ws) {
      this.intentionalClose = true;
      const oldWs = this.ws;
      this.ws = null;
      try {
        oldWs.close(1000, 'client_switch');
      } catch {
        // ignore
      }
    }
  }

  disconnect() {
    clearTimeout(this.healthTimer);
    this._closeRoomSocket(false);
    return this;
  }

  _endSession(reason) {
    this.clearSavedSession();
    this._trigger('reconnect'); // Clears the "reconnecting" banner
    this._trigger(EVENTS.OPPONENT_DISCONNECTED, { reason });
  }

  _scheduleRoomReconnect() {
    if (!this.activeSession) {
      this._checkHealth(true);
      return;
    }
    this.reconnectAttempts += 1;
    if (this.reconnectAttempts > 14) {
      // Grace period exceeded (~28s)
      this.clearSavedSession();
      this._trigger('disconnect');
      this._trigger(EVENTS.OPPONENT_DISCONNECTED, { reason: 'self_timeout' });
      this._checkHealth(true);
      return;
    }
    this._trigger('reconnect_attempt');
    const delay = Math.min(2500, 800 + this.reconnectAttempts * 250);
    clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => {
      if (!this.activeSession || this.ws) return;
      this._openRoomSocket(this.activeSession.roomId, EVENTS.RESUME_ROOM, {
        roomId: this.activeSession.roomId,
        sessionToken: this.activeSession.sessionToken,
      });
    }, delay);
  }

  _openRoomSocket(roomId, initialEvent, initialPayload) {
    this._closeRoomSocket(false);
    this.intentionalClose = false;

    const wsUrl = `${toWsOrigin(getBaseOrigin())}/ws/${encodeURIComponent(roomId)}?clientId=${encodeURIComponent(this.id)}`;
    const ws = new WebSocket(wsUrl);
    this.ws = ws;

    ws.addEventListener('open', () => {
      if (this.ws !== ws) return;
      this.reconnectAttempts = 0;
      ws.send(JSON.stringify({ event: initialEvent, payload: initialPayload }));

      // Heartbeat + fast initial RTT calibration using monotonic performance.now()
      this.pendingPings.clear();
      this.lastMessageAt = performance.now();
      const sendPing = () => {
        if (this.ws !== ws) return;
        const silentMs = performance.now() - this.lastMessageAt;
        if (this.pendingPings.size >= MAX_UNANSWERED_PINGS && silentMs > MAX_SILENCE_MS) {
          // Switching Wi-Fi/4G can leave a socket "open" that never delivers anything again
          clearInterval(this.heartbeatTimer);
          this.ws = null;
          ws.close();
          this._scheduleRoomReconnect();
          return;
        }
        if (ws.readyState === WebSocket.OPEN) {
          const clientTime = Date.now();
          this.pendingPings.set(clientTime, performance.now());
          ws.send(JSON.stringify({ event: EVENTS.PING, payload: { t: clientTime } }));
        }
      };
      sendPing();
      setTimeout(sendPing, 250);
      setTimeout(sendPing, 650);
      this.heartbeatTimer = setInterval(sendPing, 4_000);
    });

    ws.addEventListener('message', (evt) => {
      if (this.ws !== ws) return;
      this.lastMessageAt = performance.now();
      let msg;
      try {
        msg = JSON.parse(evt.data);
      } catch {
        return;
      }
      if (!msg || !msg.event) return;

      if (msg.event === EVENTS.PONG) {
        if (typeof msg.payload?.serverTime === 'number' && typeof msg.payload?.clientTime === 'number') {
          const sentPerf = this.pendingPings.get(msg.payload.clientTime);
          this.pendingPings.delete(msg.payload.clientTime);
          const rawRtt =
            typeof sentPerf === 'number'
              ? performance.now() - sentPerf
              : Date.now() - msg.payload.clientTime;
          const rtt = Math.max(4, Math.min(600, rawRtt));
          this.rttSamples += 1;
          this.rttMs = this.rttSamples <= 1 ? rtt : this.rttMs * 0.72 + rtt * 0.28;
          const sampleOffset = msg.payload.serverTime - (msg.payload.clientTime + rtt / 2);
          this.clockOffsetMs =
            this.rttSamples <= 1 ? sampleOffset : this.clockOffsetMs * 0.72 + sampleOffset * 0.28;
        }
        return;
      }

      // Persist session token when room created or joined
      if (msg.event === EVENTS.ROOM_CREATED && msg.payload?.sessionToken) {
        this.activeSession = { roomId: msg.payload.roomId, sessionToken: msg.payload.sessionToken };
        saveSession(this.activeSession);
      } else if (msg.event === EVENTS.ROOM_READY && msg.payload?.sessionToken) {
        this.activeSession = { roomId: msg.payload.roomId, sessionToken: msg.payload.sessionToken };
        saveSession(this.activeSession);
      } else if (msg.event === EVENTS.ROOM_STATE_SYNC) {
        this.isAutoResuming = false;
        this.connected = true;
        if (msg.payload?.sessionToken) {
          this.activeSession = { roomId: msg.payload.roomId, sessionToken: msg.payload.sessionToken };
          saveSession(this.activeSession);
        }
        if (typeof msg.payload?.serverNow === 'number') {
          this.clockOffsetMs = msg.payload.serverNow - Date.now();
        }
        this._trigger('reconnect');
      } else if (msg.event === EVENTS.JOIN_ERROR) {
        this.intentionalClose = true;
        if (this.isAutoResuming) {
          // Silent cleanup of expired F5 session so Menu stays clean
          this.isAutoResuming = false;
          this.clearSavedSession();
          this._trigger('resume_failed');
          return;
        }
        if (this.activeSession) {
          // Dropped mid-game and the room is gone: say so instead of showing "reconnecting" forever
          this._endSession('self_timeout');
          return;
        }
      } else if (msg.event === EVENTS.REMOVED_FROM_ROOM) {
        this.intentionalClose = true;
        this.clearSavedSession();
      }

      this._trigger(msg.event, msg.payload);
    });

    ws.addEventListener('close', (evt) => {
      if (this.ws !== ws) return;
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
      this.ws = null;

      if (evt.reason === 'replaced') {
        // The same player opened the room in another tab; fighting over the seat would drop both forever
        this._endSession('replaced');
      } else if (!this.intentionalClose && this.activeSession) {
        this._scheduleRoomReconnect();
      } else if (!this.intentionalClose) {
        this._trigger('disconnect');
        this.healthTimer = setTimeout(() => this._checkHealth(true), 1500);
      }
      this.intentionalClose = false;
    });

    ws.addEventListener('error', () => {
      if (this.ws !== ws) return;
      if (ws.readyState !== WebSocket.OPEN && !this.intentionalClose && !this.activeSession) {
        this._trigger(EVENTS.JOIN_ERROR, 'Không thể kết nối đến phòng game. Vui lòng thử lại!');
        this.intentionalClose = true;
      }
    });
  }

  async emit(event, payload) {
    if (event === EVENTS.CREATE_ROOM) {
      this.isAutoResuming = false;
      this.clearSavedSession();
      const wish = ++this.wish;
      try {
        const res = await fetch(`${getBaseOrigin()}/api/rooms`, { method: 'POST', signal: patience() });
        const data = await res.json();
        if (wish !== this.wish) return;
        if (!res.ok || !data.roomId) {
          this._trigger(EVENTS.JOIN_ERROR, data.error || 'Không thể tạo phòng lúc này!');
          return;
        }
        this._openRoomSocket(data.roomId, EVENTS.CREATE_ROOM, payload);
      } catch {
        if (wish !== this.wish) return;
        this._trigger(EVENTS.JOIN_ERROR, 'Mất kết nối đến máy chủ Cloudflare!');
        this.connected = false;
        this._trigger('disconnect');
        this._checkHealth(true); // Keeps asking until the server is back
      }
      return;
    }

    if (event === EVENTS.JOIN_ROOM) {
      this.wish += 1;
      this.isAutoResuming = false;
      this.clearSavedSession();
      const rid = String(payload?.roomId || '').trim().toUpperCase();
      if (!/^[A-Z0-9]{6}$/.test(rid)) {
        this._trigger(EVENTS.JOIN_ERROR, 'Mã phòng phải gồm đúng 6 ký tự');
        return;
      }
      const name = String(payload?.playerName || '').trim();
      if (!name) {
        this._trigger(EVENTS.JOIN_ERROR, 'Tên không được để trống');
        return;
      }
      if (name.length > 20) {
        this._trigger(EVENTS.JOIN_ERROR, 'Tên tối đa 20 ký tự');
        return;
      }
      this._openRoomSocket(rid, EVENTS.JOIN_ROOM, { ...payload, roomId: rid });
      return;
    }

    if (event === EVENTS.LEAVE_ROOM || event === EVENTS.CANCEL_ROOM) {
      this.wish += 1;
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.intentionalClose = true;
        this.ws.send(JSON.stringify({ event, payload }));
      }
      this._closeRoomSocket(true);
      return;
    }

    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ event, payload }));
    }
  }
}

export const socket = new CloudflareGameSocket();
