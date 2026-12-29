import { describe, expect, it } from 'vitest';
import { EVENTS, GAME_CATEGORIES, GAME_META, GAME_TYPES, SUMO_CONFIG } from '../shared/protocol.js';
import {
  SUMO_TILES,
  TILE_GONE,
  TILE_SOLID,
  applyDash,
  clampInput,
  isSupported,
  stepSumoPlayers,
} from '../shared/sumoPhysics.js';
import {
  buildDropPlan,
  buildSumoClientSnapshot,
  createSumoRuntime,
  eliminateSumoPlayer,
  handleSumoAlarm,
  handleSumoEvent,
  initSumoArena,
  stepSumoRuntime,
} from '../worker/games/sumoArena.js';
import { sanitizeSettings, validateSumoDash, validateSumoInput } from '../worker/validators.js';
import { createInitialState, gameReducer } from '../src/state/gameReducer.js';
import { SumoPredictor } from '../src/utils/sumoPredictor.js';

const allTiles = (state) => SUMO_TILES.map(() => state);
const body = (id, over = {}) => ({
  id, x: 0, y: 0, vx: 0, vy: 0, mx: 0, my: 0, dashT: 0, cdT: 0, seq: 0, alive: true, ...over,
});

function mockCtx() {
  const ctx = {
    sumoRuntime: null,
    sent: [],
    alarm: null,
    loop: null,
    wins: [],
    saveRoom: (room) => { ctx.room = room; },
    loadRoom: () => ctx.room,
    broadcast: (event, payload) => ctx.sent.push({ event, payload }),
    sysMsg: (message) => ({ message }),
    clearAlarm: async () => { ctx.alarm = null; },
    scheduleAlarm: async (ms, meta) => { ctx.alarm = { ms, meta }; },
    startTankLoop: (fn) => { ctx.loop = fn; },
    stopTankLoop: () => { ctx.loop = null; },
    recordWin: (_room, id) => ctx.wins.push(id),
    of: (event) => ctx.sent.filter((m) => m.event === event).map((m) => m.payload),
  };
  return ctx;
}

function mockRoom(ids, targetScore = 3) {
  return {
    status: 'playing',
    selectedGame: GAME_TYPES.SUMO_ARENA,
    settings: { sumo_arena: { targetScore } },
    players: Object.fromEntries(ids.map((id, i) => [id, { id, name: id.toUpperCase(), slotIndex: i }])),
  };
}

/** Skip the frozen intro and drop every listed player off the arena on the next tick. */
function knockOut(ctx, ids) {
  ctx.sumoRuntime.fightAt = 0;
  for (const id of ids) ctx.sumoRuntime.players[id].x = 50;
  ctx.loop();
  if (ctx.sumoRuntime?.roundClosingAt) ctx.sumoRuntime.roundClosingAt = 1;
  ctx.loop?.();
}

describe('Sumo physics', () => {
  it('builds a 91-tile arena where the rim is supported and beyond it is not', () => {
    expect(SUMO_TILES).toHaveLength(91);
    const tiles = allTiles(TILE_SOLID);
    for (const t of SUMO_TILES) expect(isSupported(t.x, t.y, tiles)).toBe(true);
    expect(isSupported(10.5, 0, tiles)).toBe(false);
    expect(isSupported(0, -9.5, tiles)).toBe(false);
  });

  it('has no gaps between neighbouring tiles', () => {
    const tiles = allTiles(TILE_SOLID);
    for (let i = 0; i < 4000; i++) {
      const a = i * 2.399963;
      const r = 7 * Math.sqrt(i / 4000);
      expect(isSupported(Math.cos(a) * r, Math.sin(a) * r, tiles)).toBe(true);
    }
  });

  it('drops support when a tile is gone, for arrays and wire strings alike', () => {
    const tiles = allTiles(TILE_SOLID);
    tiles[0] = TILE_GONE;
    expect(isSupported(0, 0, tiles)).toBe(false);
    expect(isSupported(0, 0, tiles.join(''))).toBe(false);
    expect(isSupported(SUMO_TILES[1].x, SUMO_TILES[1].y, tiles)).toBe(true);
  });

  it('moves identically at 30 and 144 updates per second', () => {
    const a = body('a', { mx: 1, vy: 4 });
    const b = body('b', { mx: 1, vy: 4 });
    for (let i = 0; i < 30; i++) stepSumoPlayers([a], 1 / 30);
    for (let i = 0; i < 144; i++) stepSumoPlayers([b], 1 / 144);
    expect(a.x).toBeCloseTo(b.x, 6);
    expect(a.vy).toBeCloseTo(b.vy, 6);
  });

  it('dash hits shove much harder than a normal bump, and conserve no overlap', () => {
    const run = (dash) => {
      const a = body('a', { x: -2, vx: 5 });
      const b = body('b');
      if (dash) applyDash(a, 1, 0);
      let bumps = [];
      for (let i = 0; i < 30; i++) bumps = bumps.concat(stepSumoPlayers([a, b], 1 / 60));
      expect(Math.hypot(b.x - a.x, b.y - a.y)).toBeGreaterThanOrEqual(SUMO_CONFIG.PLAYER_RADIUS * 2 - 1e-6);
      return { b, power: Math.max(...bumps.map((x) => x.power)) };
    };
    const normal = run(false);
    const dashed = run(true);
    expect(dashed.power).toBeGreaterThan(normal.power * 2);
    expect(dashed.b.x).toBeGreaterThan(normal.b.x);
  });

  it('separates perfectly stacked players without producing NaN', () => {
    const a = body('a');
    const b = body('b');
    stepSumoPlayers([a, b], 1 / 60);
    expect(Number.isFinite(a.x + b.x + a.y + b.y)).toBe(true);
    expect(b.x - a.x).toBeCloseTo(SUMO_CONFIG.PLAYER_RADIUS * 2, 5);
  });

  it('refuses a dash while cooling down or without direction', () => {
    const p = body('a');
    expect(applyDash(p, 0, 0)).toBe(false);
    expect(applyDash(p, 1, 0)).toBe(true);
    expect(applyDash(p, 0, 1)).toBe(false);
    stepSumoPlayers([p], SUMO_CONFIG.DASH_COOLDOWN_S + 0.01);
    expect(applyDash(p, 0, 1)).toBe(true);
  });
});

describe('Sumo input validation', () => {
  it('clamps speed hacks to the unit circle and rejects junk', () => {
    expect(clampInput(NaN, Infinity)).toEqual({ mx: 0, my: 0 });
    const v = validateSumoInput({ mx: 900, my: 900, seq: 4 });
    expect(Math.hypot(v.mx, v.my)).toBeCloseTo(1);
    expect(validateSumoInput(null).ok).toBe(false);
    expect(validateSumoInput({ mx: 1, my: 0, seq: 'x' }).ok).toBe(false);
    expect(validateSumoDash({ dx: 1, dy: 0, seq: -1 }).ok).toBe(false);
    expect(validateSumoDash({ dx: '1', dy: {}, seq: 1 })).toMatchObject({ ok: true, dx: 0, dy: 0 });
  });

  it('only accepts known target scores', () => {
    expect(sanitizeSettings(GAME_TYPES.SUMO_ARENA, { targetScore: 5 })).toMatchObject({ targetScore: 5, teamMode: 'ffa' });
    expect(sanitizeSettings(GAME_TYPES.SUMO_ARENA, { targetScore: 1 })).toMatchObject({ targetScore: 3 });
  });

  it('is listed in the lobby for 2-10 players', () => {
    expect(GAME_META[GAME_TYPES.SUMO_ARENA]).toMatchObject({ minPlayers: 2, maxPlayers: 10 });
    expect(GAME_CATEGORIES.find((c) => c.id === 'action').games).toContain(GAME_TYPES.SUMO_ARENA);
  });
});

describe('Sumo rounds', () => {
  it('drops every tile exactly once, outer rings generally first, within the time limit', () => {
    const plan = buildDropPlan(1000);
    expect(new Set(plan.map((d) => d.id)).size).toBe(91);
    const early = plan.slice(0, 30).reduce((s, d) => s + SUMO_TILES[d.id].ring, 0) / 30;
    const late = plan.slice(-30).reduce((s, d) => s + SUMO_TILES[d.id].ring, 0) / 30;
    expect(early).toBeGreaterThan(late + 1.5);
    const end = Math.max(...plan.map((d) => d.dropAt));
    expect(end).toBeLessThanOrEqual(
      1000 + SUMO_CONFIG.COLLAPSE_DELAY_MS + SUMO_CONFIG.COLLAPSE_SPAN_MS + SUMO_CONFIG.TILE_WARN_MS
    );
  });

  it.each([2, 3, 4])('spawns %i players apart on solid ice', (n) => {
    const ids = Array.from({ length: n }, (_, i) => `p${i}`);
    for (let round = 1; round <= 6; round++) {
      const list = Object.values(createSumoRuntime(ids, { round }).players);
      for (const p of list) expect(isSupported(p.x, p.y, allTiles(TILE_SOLID))).toBe(true);
      expect(Math.hypot(list[0].x - list[1].x, list[0].y - list[1].y)).toBeGreaterThan(4);
    }
  });

  it('holds everyone still until the fight starts', () => {
    const rt = createSumoRuntime(['a', 'b'], { now: 0 });
    const x0 = rt.players.a.x;
    rt.players.a.mx = 1;
    stepSumoRuntime(rt, SUMO_CONFIG.READY_MS - 1, 0.033);
    expect(rt.players.a.x).toBe(x0);
    stepSumoRuntime(rt, SUMO_CONFIG.READY_MS + 33, 0.033);
    expect(rt.players.a.x).toBeGreaterThan(x0);
  });

  it('always ends, even when nobody moves', () => {
    const rt = createSumoRuntime(['a', 'b', 'c', 'd'], { now: 0 });
    let done = false;
    let t = 0;
    while (!done && t < 90_000) {
      t += 33;
      done = stepSumoRuntime(rt, t, 0.033).roundDone;
    }
    expect(done).toBe(true);
  });

  it('credits the last player who hit the one that fell', () => {
    const rt = createSumoRuntime(['a', 'b'], { now: 0 });
    Object.assign(rt.players.a, { x: 7.2, y: 0, vx: 14 });
    Object.assign(rt.players.b, { x: 8.5, y: 0 });
    const falls = [];
    for (let t = SUMO_CONFIG.READY_MS; t < SUMO_CONFIG.READY_MS + 1500; t += 33) {
      falls.push(...stepSumoRuntime(rt, t, 0.033).events.filter((e) => e.type === 'fall'));
    }
    expect(falls).toEqual([{ type: 'fall', playerId: 'b', by: 'a' }]);
  });

  it('is a draw when both fall together', () => {
    const rt = createSumoRuntime(['a', 'b'], { now: 0 });
    rt.players.a.x = 50;
    rt.players.b.x = -50;
    expect(stepSumoRuntime(rt, 5000, 0.033)).toMatchObject({ roundDone: true, winnerId: null });
  });
});

describe('Sumo match lifecycle in the room', () => {
  it('plays rounds up to the target score and records the win', async () => {
    const ctx = mockCtx();
    const room = mockRoom(['a', 'b'], 3);
    await initSumoArena(ctx, room);
    expect(ctx.of(EVENTS.SUMO_ROUND_STARTED)).toHaveLength(1);

    for (let r = 1; r <= 2; r++) {
      knockOut(ctx, ['b']);
      expect(room.gameState).toMatchObject({ phase: 'round_end', scores: { a: r, b: 0 } });
      expect(ctx.alarm.meta).toEqual({ type: 'sumo_next_round' });
      await handleSumoAlarm(ctx, room, ctx.alarm.meta);
      expect(room.gameState.round).toBe(r + 1);
    }
    knockOut(ctx, ['b']);
    expect(room.status).toBe('finished');
    expect(ctx.wins).toEqual(['a']);
    expect(ctx.loop).toBeNull();
    expect(ctx.of(EVENTS.SUMO_GAME_OVER)[0]).toMatchObject({ winnerId: 'a', reason: 'win' });
  });

  it('keeps going when one of three players leaves, and ends when only one is left', async () => {
    const ctx = mockCtx();
    const room = mockRoom(['a', 'b', 'c']);
    await initSumoArena(ctx, room);

    delete room.players.c;
    await eliminateSumoPlayer(ctx, room, 'c', 'left');
    expect(room.status).toBe('playing');
    expect(ctx.sumoRuntime.players.c.alive).toBe(false);

    knockOut(ctx, ['b']);
    await handleSumoAlarm(ctx, room, ctx.alarm.meta);
    expect(Object.keys(ctx.sumoRuntime.players)).toEqual(['a', 'b']);

    await eliminateSumoPlayer(ctx, room, 'b', 'forfeit');
    expect(room.status).toBe('finished');
    expect(ctx.wins).toEqual(['a']);
  });

  it('stops steering for a disconnected player', async () => {
    const ctx = mockCtx();
    const room = mockRoom(['a', 'b']);
    await initSumoArena(ctx, room);
    await handleSumoEvent(ctx, room, 'a', EVENTS.SUMO_INPUT, { mx: 1, my: 0, seq: 1 });
    expect(ctx.sumoRuntime.players.a.mx).toBe(1);
    room.disconnectedPlayers = { a: Date.now() + 1000 };
    ctx.loop();
    expect(ctx.sumoRuntime.players.a.mx).toBe(0);
  });

  it('rebuilds the round if the Durable Object lost its memory mid-fight', async () => {
    const ctx = mockCtx();
    const room = mockRoom(['a', 'b']);
    await initSumoArena(ctx, room);
    ctx.sumoRuntime = null;
    await handleSumoEvent(ctx, room, 'a', EVENTS.SUMO_INPUT, { mx: 1, my: 0, seq: 1 });
    expect(ctx.sumoRuntime).not.toBeNull();
    expect(ctx.of(EVENTS.SUMO_ROUND_STARTED)).toHaveLength(2);
  });

  it('restores a running round on the client after F5', async () => {
    const ctx = mockCtx();
    const room = mockRoom(['a', 'b']);
    await initSumoArena(ctx, room);
    const next = gameReducer(createInitialState(), {
      type: 'ROOM_STATE_SYNC',
      myId: 'a',
      payload: {
        status: 'playing',
        selectedGame: GAME_TYPES.SUMO_ARENA,
        players: room.players,
        gameSnapshot: buildSumoClientSnapshot(ctx, room),
      },
    });
    expect(next.screen).toBe('sumo_arena');
    expect(next.sumo.initialTiles).toHaveLength(91);
    expect(Object.keys(next.sumo.initialPlayers)).toEqual(['a', 'b']);
  });
});

describe('Sumo client prediction', () => {
  /** Run client + server side by side with a simulated one-way delay; returns the worst on-screen jump. */
  function simulate({ rttMs, jitterMs }) {
    const FRAME = 1000 / 60;
    const CLOCK_SKEW = 5_000;
    const server = { a: body('a', { x: -5 }), b: body('b', { x: 3 }) };
    const predictor = new SumoPredictor('a');
    predictor.reset(server);
    const up = [];
    const down = [];
    let seq = 0;
    let input = { mx: 0, my: 0 };
    let nextTick = 0;
    let maxStep = 0;
    let maxError = 0;
    let noise = 1;
    const delay = () => {
      noise = (noise * 16807) % 2147483647;
      return rttMs / 2 + (noise / 2147483647) * jitterMs;
    };
    let prev = predictor.getPosition('a');

    for (let now = 0; now < 6000; now += FRAME) {
      while (up.length && up[0].at <= now) {
        const m = up.shift();
        server.a.seq = m.seq;
        if (m.dash) applyDash(server.a, ...m.dash, 0.1);
        else Object.assign(server.a, m.input);
      }
      if (now >= nextTick) {
        nextTick += 33;
        stepSumoPlayers([server.a, server.b], 0.033);
        const last = down[down.length - 1]?.at ?? 0;
        down.push({
          at: Math.max(last, now + delay()),
          t: now + CLOCK_SKEW,
          players: structuredClone(server),
        });
      }
      while (down.length && down[0].at <= now) predictor.onServerState(down.shift(), now, rttMs);

      const phase = Math.floor(now / 700) % 4;
      const want = [{ mx: 1, my: 0 }, { mx: 0, my: 1 }, { mx: -1, my: 0 }, { mx: 0, my: -1 }][phase];
      const lastUp = up[up.length - 1]?.at ?? 0;
      if (want.mx !== input.mx || want.my !== input.my) {
        input = want;
        up.push({ at: Math.max(lastUp, now + rttMs / 2), seq: ++seq, input });
        if (predictor.canDash() && predictor.dash(now, input.mx, input.my, seq + 1)) {
          up.push({ at: Math.max(lastUp, now + rttMs / 2), seq: ++seq, dash: [input.mx, input.my] });
        }
      }
      predictor.step(now, FRAME / 1000, input.mx, input.my);
      const pos = predictor.getPosition('a');
      maxStep = Math.max(maxStep, Math.hypot(pos.x - prev.x, pos.y - prev.y));
      const off = predictor.offsets.a;
      if (off) maxError = Math.max(maxError, Math.hypot(off.x, off.y));
      prev = pos;
    }
    return { maxStep, maxError };
  }

  it('replays exactly the inputs the server had not received yet', () => {
    // Constant 100 ms each way: the state for server time t arrives at t + 100 and contains inputs sent before t - 100
    const predictor = new SumoPredictor('a');
    predictor.reset({ a: body('a') });
    for (let now = 0; now <= 1000; now += 10) predictor.step(now, 0.01, 1, 0);
    predictor.onServerState({ t: 900, players: { a: body('a') } }, 1000, 200);
    expect(predictor.pending[0].at).toBe(810);
  });

  // The fastest legitimate motion (dash on top of full speed) covers ~0.23 per 60 Hz frame
  it.each([
    { rttMs: 20, jitterMs: 4 },
    { rttMs: 80, jitterMs: 15 },
    { rttMs: 180, jitterMs: 40 },
  ])('stays smooth at $rttMs ms ping', (net) => {
    const { maxStep, maxError } = simulate(net);
    expect(maxStep).toBeLessThan(0.4);
    expect(maxError).toBeLessThan(2.5);
  });
});
