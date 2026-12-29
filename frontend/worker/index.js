import { FriendsHub } from './FriendsHub.js';
import { GameRoom } from './GameRoom.js';
import { handleAccount } from './account/index.js';

export { FriendsHub, GameRoom };

const ROOM_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function randomRoomId() {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  let id = '';
  for (let i = 0; i < 6; i++) {
    id += ROOM_CHARS[bytes[i] % ROOM_CHARS.length];
  }
  return id;
}

function getCorsHeaders(request) {
  const origin = request.headers.get('Origin') || '';
  const allowed =
    origin === 'https://raymondgame.pages.dev' ||
    origin.endsWith('.raymondgame.pages.dev') ||
    origin === 'https://tranhiigame.phamtranhuy.workers.dev' ||
    /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);

  const headers = new Headers();
  if (allowed && origin) {
    headers.set('Access-Control-Allow-Origin', origin);
    headers.set('Vary', 'Origin');
  } else {
    headers.set('Access-Control-Allow-Origin', '*');
  }
  headers.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  headers.set('Access-Control-Allow-Headers', 'Content-Type');
  return headers;
}

function jsonWithCors(request, data, init = {}) {
  const headers = getCorsHeaders(request);
  headers.set('Content-Type', 'application/json; charset=utf-8');
  return new Response(JSON.stringify(data), { ...init, headers });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // Before the open CORS answers below: accounts are only for the page's own address
    if (url.pathname.startsWith('/api/account/')) return handleAccount(request, env);

    if (request.method === 'OPTIONS' && url.pathname.startsWith('/api/')) {
      return new Response(null, { status: 204, headers: getCorsHeaders(request) });
    }

    if (url.pathname === '/api/status') {
      return jsonWithCors(request, {
        ok: true,
        platform: 'cloudflare-workers-durable-objects',
        serverTime: Date.now(),
      });
    }

    if (url.pathname === '/api/rooms' && request.method === 'POST') {
      for (let attempt = 0; attempt < 6; attempt++) {
        const roomId = randomRoomId();
        const stub = env.GAME_ROOMS.getByName(roomId);
        const available = await stub.isAvailable();
        if (available) {
          return jsonWithCors(request, { roomId });
        }
      }
      return jsonWithCors(
        request,
        { error: 'Không thể tạo phòng lúc này, vui lòng thử lại!' },
        { status: 503 }
      );
    }

    // Which of the rooms this player visited are still open
    if (url.pathname === '/api/rooms/status') {
      const ids = (url.searchParams.get('ids') || '').toUpperCase().split(',').filter((id) => /^[A-Z0-9]{6}$/.test(id));
      const found = await Promise.all(
        ids.slice(0, 6).map(async (id) => [id, await env.GAME_ROOMS.getByName(id).describe()])
      );
      return jsonWithCors(request, { rooms: Object.fromEntries(found) });
    }

    if (url.pathname === '/ws/friends') {
      if (!env.FRIENDS || env.ACCOUNTS_OFF) return new Response('Not found', { status: 404 });
      return env.FRIENDS.getByName('all').fetch(request);
    }

    if (url.pathname.startsWith('/ws/')) {
      const roomId = url.pathname.slice(4).trim().toUpperCase();
      if (!/^[A-Z0-9]{6}$/.test(roomId)) {
        return new Response('Invalid room ID', { status: 400 });
      }

      const upgradeHeader = request.headers.get('Upgrade');
      if (!upgradeHeader || upgradeHeader.toLowerCase() !== 'websocket') {
        return new Response('Expected Upgrade: websocket', { status: 426 });
      }

      const forwardUrl = new URL(request.url);
      forwardUrl.searchParams.set('roomId', roomId);
      const stub = env.GAME_ROOMS.getByName(roomId);
      return stub.fetch(new Request(forwardUrl.toString(), request));
    }

    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response('Not found', { status: 404 });
  },
};
