import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EVENTS, GAME_TYPES, RECONNECT_GRACE_MS } from '../shared/protocol.js';
import { createInitialState, gameReducer } from '../src/state/gameReducer.js';
import { endEwbRound, forfeitWordBuilder, handleWordBuilderAlarm } from '../worker/games/wordBuilder.js';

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
function createRoom() {
  const rows = new Map();
  const sockets = [];
  const storage = {
    alarmAt: null,
    sql: {
      exec(query, value) {
        const key = query.match(/'(room|timers)'/)?.[1];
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
    {}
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

beforeEach(() => vi.useFakeTimers({ toFake: ['Date'] }));
afterEach(() => vi.useRealTimers());

describe('Host waiting alone', () => {
  it('keeps the room while the host sends the invite, and tells the guest the host is away', async () => {
    const { connect, advance } = createRoom();
    const host = await connect('host', EVENTS.CREATE_ROOM, { playerName: 'Host' });
    const { sessionToken } = host.last(EVENTS.ROOM_CREATED);
    await host.drop();
    await advance(RECONNECT_GRACE_MS + 60_000);

    const guest = await connect('guest', EVENTS.JOIN_ROOM, { playerName: 'Guest' });
    expect(guest.last(EVENTS.JOIN_ERROR)).toBeUndefined();
    expect(guest.last(EVENTS.OPPONENT_RECONNECTING)).toMatchObject({ clientId: 'host', playerName: 'Host' });

    const back = await connect('host', EVENTS.RESUME_ROOM, { sessionToken });
    expect(back.last(EVENTS.ROOM_STATE_SYNC).status).toBe('lobby');
    expect(guest.last(EVENTS.OPPONENT_RECONNECTED)).toMatchObject({ clientId: 'host' });
  });

  it('still frees the room in the end', async () => {
    const { room, connect, advance } = createRoom();
    const host = await connect('host', EVENTS.CREATE_ROOM, { playerName: 'Host' });
    await host.drop();
    await advance(6 * 60_000);
    expect(room.loadRoom()).toBeNull();
  });

  it('tells a guest who joined just before the host cancelled', async () => {
    const { room, connect } = createRoom();
    const host = await connect('host', EVENTS.CREATE_ROOM, { playerName: 'Host' });
    const guest = await connect('guest', EVENTS.JOIN_ROOM, { playerName: 'Guest' });
    await host.emit(EVENTS.CANCEL_ROOM);
    expect(guest.last(EVENTS.OPPONENT_DISCONNECTED)).toMatchObject({ reason: 'left' });
    expect(room.loadRoom()).toBeNull();
  });

  it('ignores a null payload', async () => {
    const { connect } = createRoom();
    const host = await connect('host', EVENTS.CREATE_ROOM, { playerName: 'Host' });
    await connect('guest', EVENTS.JOIN_ROOM, { playerName: 'Guest' });
    await expect(host.emit(EVENTS.SELECT_GAME, null)).resolves.toBeUndefined();
  });
});

async function startGame(gameType) {
  const env = createRoom();
  const a = await env.connect('a', EVENTS.CREATE_ROOM, { playerName: 'A' });
  const b = await env.connect('b', EVENTS.JOIN_ROOM, { playerName: 'B' });
  await a.emit(EVENTS.SELECT_GAME, { gameType });
  await a.emit(EVENTS.PLAYER_READY);
  await b.emit(EVENTS.PLAYER_READY);
  await env.advance(2_500);
  return { ...env, a, b, tokenOf: (ws) => (ws.last(EVENTS.ROOM_CREATED) || ws.last(EVENTS.ROOM_READY)).sessionToken };
}

describe('Dropping out mid-game', () => {
  it('stops the tank of a player who lost connection, and of one who comes back', async () => {
    const { room, connect, b, tokenOf } = await startGame(GAME_TYPES.RICOCHET_TANKS);
    await b.emit(EVENTS.TANK_INPUT, { mx: 1, my: 0, aim: 0, seq: 1 });
    expect(room.tankRuntime.tanks.b.mx).toBe(1);

    // Replaced without a disconnect being noticed first (F5, Wi-Fi to 4G)
    const back = await connect('b', EVENTS.RESUME_ROOM, { sessionToken: tokenOf(b) });
    expect(room.tankRuntime.tanks.b.mx).toBe(0);

    await back.emit(EVENTS.TANK_INPUT, { mx: 1, my: 0, aim: 0, seq: 2 });
    await back.drop();
    room.tick();
    expect(room.tankRuntime.tanks.b.mx).toBe(0);
  });

  it('gives back only my own secret letter after F5', async () => {
    const { connect, a, b, tokenOf } = await startGame(GAME_TYPES.ENGLISH_WORD_BUILDER);
    await a.emit(EVENTS.EWB_SUBMIT_LETTER, { letter: 'k' });
    const a2 = await connect('a', EVENTS.RESUME_ROOM, { sessionToken: tokenOf(a) });
    const b2 = await connect('b', EVENTS.RESUME_ROOM, { sessionToken: tokenOf(b) });
    expect(a2.last(EVENTS.ROOM_STATE_SYNC).gameSnapshot).toMatchObject({ myLetter: 'k', firstLetter: '' });
    expect(b2.last(EVENTS.ROOM_STATE_SYNC).gameSnapshot).toMatchObject({ myLetter: '', firstLetter: '' });
  });
});

describe('Word builder round ending while the dictionary loads', () => {
  function setup() {
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    const room = {
      status: 'playing',
      players: { p1: { id: 'p1', name: 'A', role: 'host' }, p2: { id: 'p2', name: 'B', role: 'guest' } },
      gameState: {
        round: 1, phase: 'solving', firstLetter: 'q', lastLetter: 'j', targetScore: 1,
        scores: { p1: 0, p2: 0 }, usedWords: [], settings: { minLength: 3 },
      },
    };
    const ctx = {
      env: { ASSETS: { fetch: () => gate } },
      wins: [], alarms: [], sent: [],
      loadRoom: () => room,
      saveRoom() {},
      clearAlarm: async () => {},
      scheduleAlarm: async (ms, meta) => { ctx.alarms.push(meta); },
      broadcast: (event) => { ctx.sent.push(event); },
      sysMsg: (m) => m,
      recordWin: (_, id) => { ctx.wins.push(id); },
    };
    return { ctx, room, release: () => release(new Response('')) };
  }

  it('does not count the match twice when the opponent forfeits meanwhile', async () => {
    const { ctx, room, release } = setup();
    const ending = endEwbRound(ctx, room, 'p1', 'opponent_timeout', null, 'https://dict.test');
    await Promise.resolve();
    await forfeitWordBuilder(ctx, room, 'p2');
    release();
    await ending;
    expect(ctx.wins).toEqual(['p1']);
    expect(ctx.sent.filter((e) => e === EVENTS.EWB_GAME_OVER)).toHaveLength(1);
    expect(ctx.alarms).toHaveLength(0);
  });

  it('ignores a next-round alarm left over from another round', async () => {
    const { ctx, room } = setup();
    await handleWordBuilderAlarm(ctx, room, { type: 'ewb_next_round', round: 1 });
    expect(room.gameState.round).toBe(1);
  });
});

describe('Page state after reconnecting', () => {
  const sync = (state, payload) =>
    gameReducer(state, {
      type: 'ROOM_STATE_SYNC',
      myId: 'a',
      payload: { roomId: 'ROOM01', hostId: 'a', players: { a: { id: 'a', role: 'host' } }, ...payload },
    });

  it.each(['lobby', 'rules_ready', 'countdown'])('drops the old result box and countdown in "%s"', (status) => {
    const before = { ...createInitialState(), screen: 'caro', modal: { title: 'Thua' }, showCountdown: true };
    const after = sync(before, { status, selectedGame: status === 'lobby' ? null : 'caro' });
    expect(after).toMatchObject({ modal: null, showCountdown: false, screen: status === 'lobby' ? 'lobby' : 'rules_ready' });
  });

  it('unlocks the word forms', () => {
    const before = createInitialState();
    const wc = sync(before, { status: 'playing', selectedGame: 'word_chain', gameSnapshot: { hp: {}, wordList: [] } });
    const ewb = sync(before, { status: 'playing', selectedGame: 'english_word_builder', gameSnapshot: { myLetter: 'k' } });
    expect(wc.wc.syncToken).not.toBe(before.wc.syncToken);
    expect(ewb.ewb.syncToken).not.toBe(before.ewb.syncToken);
    expect(ewb.ewb.myLetter).toBe('k');
  });

  it('ends the tank match on the page and shows the final score', () => {
    const after = gameReducer(createInitialState(), {
      type: 'TANK_OVER_MARK',
      payload: { scores: { a: 3 }, players: { a: { id: 'a' } } },
    });
    expect(after.tank).toMatchObject({ phase: 'game_over', scores: { a: 3 } });
  });
});
