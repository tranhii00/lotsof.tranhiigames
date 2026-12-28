import { vi } from 'vitest';

vi.mock('cloudflare:workers', () => ({
  DurableObject: class {
    constructor(ctx, env) {
      this.ctx = ctx;
      this.env = env;
    }
  },
}));
const { GameRoom } = await import('../worker/GameRoom.js');

// A real GameRoom on top of an in-memory stand-in for Durable Object storage and sockets
export function createRoom(env = {}) {
  const rows = new Map();
  const sockets = [];
  const storage = {
    alarmAt: null,
    sql: {
      exec(query, value) {
        const key = query.match(/'(room|timers|outbox)'/)?.[1];
        if (query.startsWith('SELECT')) return { toArray: () => (rows.has(key) ? [{ value: rows.get(key) }] : []) };
        if (query.startsWith('INSERT')) rows.set(key, value);
        if (query.startsWith('DELETE')) rows.delete(key);
        return { toArray: () => [] };
      },
    },
    async setAlarm(at) { this.alarmAt = at; },
    async deleteAlarm() { this.alarmAt = null; },
  };
  const room = new GameRoom(
    { storage, getWebSockets: () => sockets, blockConcurrencyWhile: (fn) => fn() },
    env
  );
  room.startTankLoop = (tick) => { room.tick = tick; };

  const connect = async (clientId, event, payload) => {
    const ws = {
      log: [],
      send(raw) { this.log.push(JSON.parse(raw)); },
      close() { if (sockets.includes(ws)) sockets.splice(sockets.indexOf(ws), 1); },
      deserializeAttachment: () => ({ clientId, roomId: 'ROOM01', origin: '', connId: ws }),
      last: (e) => ws.log.filter((m) => m.event === e).at(-1)?.payload,
      emit: (e, p) => room.webSocketMessage(ws, JSON.stringify({ event: e, payload: p })),
      async drop() { ws.close(); await room.webSocketClose(ws, 1001, ''); },
    };
    sockets.push(ws);
    await ws.emit(event, { roomId: 'ROOM01', ...payload });
    return ws;
  };
  const advance = async (ms) => {
    vi.setSystemTime(Date.now() + ms);
    while (storage.alarmAt !== null && storage.alarmAt <= Date.now()) {
      storage.alarmAt = null;
      await room.alarm();
    }
  };
  return { room, connect, advance };
}
