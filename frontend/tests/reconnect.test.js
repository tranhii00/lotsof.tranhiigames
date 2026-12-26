import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AVATARS, EVENTS, GAME_TYPES, RECONNECT_GRACE_MS } from '../shared/protocol.js';
import { buildResultModal, createInitialState, gameReducer } from '../src/state/gameReducer.js';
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

describe('Characters in one room', () => {
  const looks = (room) => Object.values(room.loadRoom().players).map((p) => p.avatar.id);
  const [fox, cat] = AVATARS;

  it('gives everyone a different one and tells only the player who was changed', async () => {
    const { room, connect } = createRoom();
    const host = await connect('host', EVENTS.CREATE_ROOM, { playerName: 'Host', avatar: fox });
    const b = await connect('b', EVENTS.JOIN_ROOM, { playerName: 'B', avatar: fox });
    const c = await connect('c', EVENTS.JOIN_ROOM, { playerName: 'C', avatar: cat });
    const d = await connect('d', EVENTS.JOIN_ROOM, { playerName: 'D', avatar: { id: 'alien' } });
    expect(looks(room)).toEqual(['fox', 'cat', 'panda', 'alien']);
    const told = (ws) => ws.log.some((m) => m.event === EVENTS.SYSTEM_MSG && /đã có người chọn/.test(m.payload.message));
    expect([host, b, c, d].map(told)).toEqual([false, true, true, false]);
  });

  it('frees the character when its player leaves', async () => {
    const { room, connect } = createRoom();
    await connect('host', EVENTS.CREATE_ROOM, { playerName: 'Host', avatar: fox });
    const b = await connect('b', EVENTS.JOIN_ROOM, { playerName: 'B', avatar: cat });
    await connect('c', EVENTS.JOIN_ROOM, { playerName: 'C', avatar: { id: 'frog' } });
    await b.emit(EVENTS.LEAVE_ROOM);
    await connect('d', EVENTS.JOIN_ROOM, { playerName: 'D', avatar: cat });
    expect(looks(room)).toEqual(['fox', 'frog', 'cat']);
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

describe('Pool on the server', () => {
  const STRAIGHT = { a: 1_000_000, b: 0, s: 0, t: 0 };
  async function startPool(settings) {
    const env = createRoom();
    const a = await env.connect('a', EVENTS.CREATE_ROOM, { playerName: 'A' });
    const b = await env.connect('b', EVENTS.JOIN_ROOM, { playerName: 'B' });
    await a.emit(EVENTS.SELECT_GAME, { gameType: GAME_TYPES.POOL });
    await a.emit(EVENTS.UPDATE_SETTINGS, { gameType: GAME_TYPES.POOL, settings });
    await a.emit(EVENTS.PLAYER_READY);
    await b.emit(EVENTS.PLAYER_READY);
    await env.advance(2_500);
    const gs = () => env.room.loadRoom().gameState;
    const shoot = (ws, p, more) => ws.emit(EVENTS.POOL_SHOOT, { ...STRAIGHT, p, n: gs().match.shotNo, ...more });
    return { ...env, a, b, gs, shoot, tokenOf: (ws) => (ws.last(EVENTS.ROOM_CREATED) || ws.last(EVENTS.ROOM_READY)).sessionToken };
  }

  it('plays a shot, sends everybody the same one and then starts the next clock', async () => {
    const { a, b, gs, shoot, advance } = await startPool({ mode: 'eight', turnMs: 20_000 });
    expect(b.last(EVENTS.POOL_MATCH)).toMatchObject({ phase: 'aiming', view: { turn: 'a', ballInHand: 'kitchen' } });
    await shoot(b, 1000); // Not B's turn
    expect(gs().phase).toBe('aiming');

    await shoot(a, 1000, { x: -80_000, y: 5_000 });
    const shot = b.last(EVENTS.POOL_SHOT).shot;
    expect(shot).toMatchObject({ by: 'a', input: { p: 1000 }, n: 0 });
    expect(shot.before[0]).toMatchObject({ id: 0, x: -0.8, y: 0.05 });
    expect(a.last(EVENTS.POOL_SHOT)).toEqual(b.last(EVENTS.POOL_SHOT));

    await shoot(a, 500); // Balls still rolling
    expect(gs().match.shotNo).toBe(1);
    await advance(shot.durationMs + 700);
    expect(a.last(EVENTS.POOL_TURN)).toMatchObject({ phase: 'aiming', shot: null, view: { shotNo: 1 } });
  });

  it('refuses a cue ball placed outside the kitchen or on top of another ball', async () => {
    const { a, gs, shoot } = await startPool({ mode: 'eight' });
    await shoot(a, 800, { x: 20_000, y: 0 });
    expect(gs()).toMatchObject({ phase: 'aiming', match: { shotNo: 0 } });
    expect(a.last(EVENTS.POOL_TURN)).toBeDefined(); // The page puts its own animation back
  });

  it('relays the aim to the others only, and never someone else\'s cards', async () => {
    const { a, b, gs } = await startPool({ mode: 'cards' });
    await a.emit(EVENTS.POOL_AIM, { ...STRAIGHT, p: 300, x: -80_000, y: 0 });
    expect(b.last(EVENTS.POOL_AIMING)).toMatchObject({ id: 'a', p: 300, x: -80_000 });
    expect(a.last(EVENTS.POOL_AIMING)).toBeUndefined();
    const seen = b.last(EVENTS.POOL_MATCH).view;
    expect(seen).toMatchObject({ hand: gs().match.hands.b, hands: null, counts: { a: 4, b: 4 } });
  });

  it('gives the turn away on a timeout and the match after three in a row', async () => {
    const { a, b, gs, advance } = await startPool({ mode: 'nine', turnMs: 20_000 });
    await advance(20_700);
    expect(b.last(EVENTS.POOL_TURN)).toMatchObject({ last: { type: 'timeout', by: 'a', count: 1 }, view: { turn: 'b' } });
    for (let i = 0; i < 4; i++) await advance(20_700); // b, a, b, a
    expect(gs().match.quit).toEqual({ a: 'idle' });
    const over = a.last(EVENTS.POOL_GAME_OVER);
    expect(buildResultModal({ ...over, gameType: GAME_TYPES.POOL, myId: 'a' })).toMatchObject({ title: 'Hết giờ!', type: 'lose' });
    expect(buildResultModal({ ...over, gameType: GAME_TYPES.POOL, myId: 'b' })).toMatchObject({ type: 'win' });
  });

  it('sends a returning player the running shot, also after the server was restarted', async () => {
    const { room, a, b, shoot, connect, tokenOf } = await startPool({ mode: 'carom' });
    await shoot(a, 700);
    room.room = null; // Nothing but the stored copy may be needed
    const back = await connect('b', EVENTS.RESUME_ROOM, { sessionToken: tokenOf(b) });
    const sync = back.last(EVENTS.ROOM_STATE_SYNC);
    expect(sync.gameSnapshot).toMatchObject({ phase: 'rolling', shot: { by: 'a', input: { p: 700 } } });
    const state = gameReducer(createInitialState(), { type: 'ROOM_STATE_SYNC', payload: sync, myId: 'b' });
    expect(state).toMatchObject({ screen: 'pool', pool: { packet: { phase: 'rolling' } } });
  });

  it('credits the other player on a forfeit and starts a rematch from zero', async () => {
    const { room, a, b, advance } = await startPool({ mode: 'eight', racks: 2 });
    await a.emit(EVENTS.FORFEIT_GAME);
    const over = a.last(EVENTS.POOL_GAME_OVER);
    expect(over).toMatchObject({ winnerTeam: 'B', winnerName: 'B', reason: 'forfeit' });
    expect(buildResultModal({ ...over, gameType: GAME_TYPES.POOL, myId: 'a' }).title).toBe('Đã đầu hàng');
    expect(room.loadRoom().players.b.score).toBe(1);
    await a.emit(EVENTS.REQUEST_REMATCH);
    await b.emit(EVENTS.REQUEST_REMATCH);
    await advance(2_500);
    expect(b.last(EVENTS.POOL_MATCH)).toMatchObject({ view: { turn: 'b', scores: { A: 0, B: 0 }, shotNo: 0 } });
  });
});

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

  it('stops the bomber who lost connection and restores the arena after F5', async () => {
    const { room, connect, b, tokenOf } = await startGame(GAME_TYPES.BOMB_ARENA);
    room.bombRuntime.fightAt = 0;
    await b.emit(EVENTS.BOMB_PLACE, { c: 12, r: 10, seq: 1 });
    await b.emit(EVENTS.BOMB_INPUT, { d: 4, d2: 0, seq: 2 });
    expect(room.bombRuntime.players.b.d).toBe(4);
    expect(room.bombRuntime.bombs).toHaveLength(1);

    const back = await connect('b', EVENTS.RESUME_ROOM, { sessionToken: tokenOf(b) });
    expect(room.bombRuntime.players.b.d).toBe(0);
    const sync = back.last(EVENTS.ROOM_STATE_SYNC);
    const { bomb, screen } = gameReducer(createInitialState(), { type: 'ROOM_STATE_SYNC', myId: 'b', payload: sync });
    expect(screen).toBe(GAME_TYPES.BOMB_ARENA);
    expect(bomb.initialBombs).toHaveLength(1);
    expect(bomb.grid).toBe(room.bombRuntime.grid.join(''));
    expect(bomb.initialPlayers.b.seq).toBe(2);
  });

  it('shows the result box when I come back after the bomb match is over', async () => {
    const { a, b, connect, tokenOf } = await startGame(GAME_TYPES.BOMB_ARENA);
    await b.drop();
    await a.emit(EVENTS.FORFEIT_GAME);
    const back = await connect('b', EVENTS.RESUME_ROOM, { sessionToken: tokenOf(b) });
    const after = gameReducer(createInitialState(), {
      type: 'ROOM_STATE_SYNC',
      myId: 'b',
      payload: back.last(EVENTS.ROOM_STATE_SYNC),
    });
    expect(after.modal).toMatchObject({ type: 'win' });
    expect(after.bomb.phase).toBe('game_over');
  });

  it('restores the football match after F5 with released keys, score and clock', async () => {
    const { room, connect, b, tokenOf } = await startGame(GAME_TYPES.HEAD_SOCCER);
    room.soccerRuntime.state.scores.A = 1;
    room.loadRoom().gameState.scores = { A: 1, B: 0 };
    await b.emit(EVENTS.SOCCER_INPUT, { k: 1 });
    expect(room.soccerRuntime.state.players.b.held).toBe(1);
    const back = await connect('b', EVENTS.RESUME_ROOM, { sessionToken: tokenOf(b) });
    expect(room.soccerRuntime.state.players.b.held).toBe(0);
    const after = gameReducer(createInitialState(), {
      type: 'ROOM_STATE_SYNC',
      myId: 'b',
      payload: back.last(EVENTS.ROOM_STATE_SYNC),
    });
    expect(after.screen).toBe(GAME_TYPES.HEAD_SOCCER);
    expect(after.soccer.roster.map((r) => r.id)).toEqual(['a', 'b']);
    expect(after.soccer.scores).toEqual({ A: 1, B: 0 });
    expect(after.soccer.packed).toBeTruthy();
  });

  it('shows the result box when I come back after the football match is over', async () => {
    const { a, b, connect, tokenOf } = await startGame(GAME_TYPES.HEAD_SOCCER);
    await a.emit(EVENTS.FORFEIT_GAME);
    for (const [ws, id, type] of [[b, 'b', 'win'], [a, 'a', 'lose']]) {
      const back = await connect(id, EVENTS.RESUME_ROOM, { sessionToken: tokenOf(ws) });
      const after = gameReducer(createInitialState(), {
        type: 'ROOM_STATE_SYNC',
        myId: id,
        payload: back.last(EVENTS.ROOM_STATE_SYNC),
      });
      expect(after.modal).toMatchObject({ type });
      expect(after.soccer.phase).toBe('game_over');
    }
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

  it.each(['bomb_arena', 'sumo_arena'])('tells the player who gave up that they gave up (%s)', (gameType) => {
    const box = (myId, reason) => buildResultModal({ gameType, reason, winnerId: 'a', winnerName: 'An', myId });
    expect(box('b', 'forfeit').msg).toBe('Bạn đã đầu hàng trận này.');
    expect(box('b', 'win').msg).toContain('An');
    expect(box('a', 'forfeit').type).toBe('win');
  });

  it('gives every football player the right result text', () => {
    const over = {
      gameType: 'head_soccer', teamMap: { a: 'A', b: 'B', c: 'A' }, scores: { A: 5, B: 2 },
      winnerTeam: 'A', winnerName: 'An & Chi', reason: 'win',
    };
    const box = (myId, more) => buildResultModal({ ...over, myId, ...more });
    expect(box('a')).toMatchObject({ type: 'win', title: 'Đội bạn thắng!', detail: 'Đội Xanh 5 – 2 Đội Đỏ' });
    expect(box('b')).toMatchObject({ type: 'lose' });
    expect(box('b').msg).toContain('An & Chi');
    expect(box('c', { stats: { quit: { c: true } } })).toMatchObject({ type: 'lose', msg: 'Bạn đã đầu hàng trận này.' });
    expect(box('b', { winnerTeam: null })).toMatchObject({ type: 'draw' });
  });

  it('ends the tank match on the page and shows the final score', () => {
    const after = gameReducer(createInitialState(), {
      type: 'TANK_OVER_MARK',
      payload: { scores: { a: 3 }, players: { a: { id: 'a' } } },
    });
    expect(after.tank).toMatchObject({ phase: 'game_over', scores: { a: 3 } });
  });
});
