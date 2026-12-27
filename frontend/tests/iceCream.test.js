import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, EVENTS, GAME_META, GAME_TYPES, ICE_CONFIG as C } from '../shared/protocol.js';
import { DIRS, FLOOR, cellAt, cellIndex } from '../shared/bombRules.js';
import { HOUSE, ICE, ROCK, iceLine, spread } from '../shared/iceRules.js';
import { FFA_FIELDS, FIELD_NAMES, HUNT_FIELDS, LEVELS, buildField } from '../shared/iceLevels.js';
import { createIceWorld, packIce, stepIce, useIce } from '../shared/iceWorld.js';
import { runBots } from '../shared/iceBot.js';
import { IcePredictor } from '../src/utils/icePredictor.js';
import { buildResultModal } from '../src/state/gameReducer.js';
import { sanitizeSettings } from '../worker/validators.js';
import { huntWinner } from '../worker/games/iceCream.js';
import { createRoom } from './roomHarness.js';

const DT = C.TICK_MS / 1000;
const people = (n, teams) => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, team: teams?.[i] }));

/** An empty board that already runs: no monsters, one fruit far away. */
function plain(options = {}) {
  const now = 1_000_000;
  const world = createIceWorld({ roster: people(2), now, ...options });
  world.grid.fill(FLOOR);
  world.hot = new Set();
  world.mobs = [];
  world.fruits = [{ id: 99, kind: 'banana', c: 12, r: 0, hopAt: 0 }];
  world.refill = [];
  return { world, now: world.catchAt };
}
const put = (p, x, y, d = 0) => Object.assign(p, { x, y, d, d2: 0, face: d || p.face });

describe('Ice cream boards', () => {
  it('are 13×11 with room for everybody and one igloo', () => {
    for (const name of FIELD_NAMES) {
      const { grid, spots } = buildField(name);
      expect(grid.length, name).toBe(C.COLS * C.ROWS);
      expect(grid.filter((cell) => cell === HOUSE).length, name).toBe(6);
      expect(spots.p.length, name).toBe(2);
      expect(spots.q.length, name).toBe(2);
    }
    for (const level of LEVELS) expect(buildField(level.field).spots.m.length, level.name).toBeGreaterThan(0);
  });

  it('leave no cell that cannot be reached', () => {
    for (const name of FIELD_NAMES) {
      const { grid, spots } = buildField(name);
      const { dist } = spread(grid, [spots.p[0]], (_c, _r, cell) => (cell === FLOOR || cell === ICE ? 1 : Infinity));
      grid.forEach((cell, i) => {
        if (cell === FLOOR || cell === ICE) expect(Number.isFinite(dist[i]), `${name} ${i}`).toBe(true);
      });
    }
  });

  it('starts nobody next to a monster or a catcher', () => {
    for (let n = 1; n <= 4; n++) {
      for (let stage = 0; stage < LEVELS.length; stage++) {
        const world = createIceWorld({ stage, roster: people(n) });
        for (const p of Object.values(world.players)) {
          expect(world.grid[cellIndex(p.x, p.y)]).toBe(FLOOR);
          for (const m of world.mobs) expect(Math.hypot(m.x - p.x, m.y - p.y)).toBeGreaterThan(3);
        }
      }
      for (let stage = 0; stage < FFA_FIELDS.length; stage++) {
        const world = createIceWorld({ mode: 'ffa', stage, roster: people(n) });
        const spots = Object.values(world.players).map((p) => `${p.x},${p.y}`);
        expect(new Set(spots).size).toBe(n);
        for (const p of Object.values(world.players)) for (const m of world.mobs) expect(Math.hypot(m.x - p.x, m.y - p.y)).toBeGreaterThan(2);
      }
    }
    expect(HUNT_FIELDS.length).toBeGreaterThan(1);
  });
});

describe('Making and breaking ice', () => {
  it('fills up to the next obstacle and breaks the whole row again', () => {
    const { world, now } = plain();
    put(world.players.p0, 2, 5, 2);
    put(world.players.p1, 9, 5);
    const made = useIce(world, 'p0', now);
    expect(made.make).toBe(true);
    expect(made.cells).toEqual([[3, 5], [4, 5], [5, 5], [6, 5], [7, 5], [8, 5]]);
    const broken = useIce(world, 'p0', now + 300);
    expect(broken).toMatchObject({ make: false, cells: made.cells });
    expect(world.grid.includes(ICE)).toBe(false);
  });

  it('never freezes a cell somebody is standing in, even partly', () => {
    const { world, now } = plain();
    for (let x = 2; x <= 5; x += 0.13) {
      for (const d of [1, 2, 3, 4]) {
        world.grid.fill(FLOOR);
        world.players.p0.iceAt = 0;
        put(world.players.p0, x, 5, d);
        put(world.players.p1, 8.4, 5);
        useIce(world, 'p0', now);
        world.grid.forEach((cell, i) => {
          if (cell !== ICE) return;
          for (const p of Object.values(world.players)) {
            const clear = Math.abs(p.x - (i % C.COLS)) >= 0.95 || Math.abs(p.y - Math.floor(i / C.COLS)) >= 0.95;
            expect(clear).toBe(true);
          }
        });
      }
    }
  });

  it('melts on hot plates and stops at rocks', () => {
    const grid = Array(C.COLS * C.ROWS).fill(FLOOR);
    grid[cellIndex(6, 5)] = ROCK;
    const line = (hot) => iceLine(grid, new Set(hot), () => false, { c: 2, r: 5, d: 2 }).cells.length;
    expect(line([])).toBe(3);
    expect(line([cellIndex(4, 5)])).toBe(1);
  });

  it('lets catchers break one block only and never make ice', () => {
    const { world, now } = plain({ mode: 'hunt', roster: people(2, 'AB'), collectTeam: 'A' });
    const hunter = world.players.p1;
    expect(hunter.role).toBe('catch');
    put(world.players.p0, 0, 0);
    put(hunter, 2, 5, 2);
    expect(useIce(world, 'p1', now)).toBeNull();
    for (const c of [3, 4, 5]) world.grid[cellIndex(c, 5)] = ICE;
    expect(useIce(world, 'p1', now).cells).toEqual([[3, 5]]);
  });
});

describe('Getting touched', () => {
  it('melts in co-op until a teammate comes, and costs the level when nobody is left', () => {
    const { world, now } = plain();
    const { p0, p1 } = world.players;
    put(p0, 3, 3);
    put(p1, 9, 9);
    world.mobs = [{ id: 1, kind: 'yeti', x: 3, y: 3, to: null, d: 2, state: 'walk', until: now + 1e9, restAt: Infinity }];
    expect(stepIce(world, now, DT)).toContainEqual({ type: 'down', id: 'p0', cause: 'yeti', lost: 0 });
    stepIce(world, now + 60_000, DT);
    expect(p0.down).toBe(true);
    world.mobs[0].x = 12;
    put(p1, 3.5, 3);
    expect(stepIce(world, now + 60_100, DT)).toContainEqual({ type: 'up', id: 'p0', by: 'p1' });
    expect(p0.safeUntil).toBeGreaterThan(now + 60_100);

    p0.safeUntil = 0;
    Object.assign(world.mobs[0], { x: 3.2 });
    stepIce(world, now + 60_200, DT);
    expect(world.done).toBe('melt');
  });

  it('thaws by itself in a hunt, sooner without a teammate', () => {
    const thaw = (teams) => {
      const { world, now } = plain({ mode: 'hunt', roster: people(teams.length, teams), collectTeam: 'A' });
      world.endAt = Infinity;
      Object.values(world.players).forEach((p, i) => put(p, i * 3, 10));
      const hunter = Object.values(world.players).find((p) => p.role === 'catch');
      put(world.players.p0, 5, 5);
      put(hunter, 5.3, 5);
      stepIce(world, now, DT);
      expect(world.catches).toBe(1);
      put(hunter, 12, 5);
      let t = now;
      while (world.players.p0.down) stepIce(world, (t += 33), DT);
      return t - now;
    };
    expect(thaw('AAB')).toBeGreaterThan(C.HUNT_THAW_MS - 50);
    expect(thaw('AB')).toBeLessThan(C.HUNT_SOLO_THAW_MS + 100);
  });

  it('does not catch anybody during the head start', () => {
    const { world } = plain({ mode: 'hunt', roster: people(2, 'AB'), collectTeam: 'A' });
    put(world.players.p0, 5, 5);
    put(world.players.p1, 5, 5);
    stepIce(world, world.catchAt - 50, DT);
    expect(world.catches).toBe(0);
  });

  it('takes two points in free for all, never below zero', () => {
    const { world, now } = plain({ mode: 'ffa' });
    world.scores = { p0: 1, p1: 5 };
    put(world.players.p0, 3, 3);
    put(world.players.p1, 9, 3);
    world.mobs = [3, 9].map((x, id) => ({ id, kind: 'yeti', x, y: 3, to: null, d: 2, state: 'walk', until: now + 1e9, restAt: Infinity }));
    stepIce(world, now, DT);
    expect(world.scores).toEqual({ p0: 0, p1: 3 });
  });
});

describe('Ending a stage', () => {
  it('goes through all waves of a level', () => {
    const { world, now } = plain();
    const waves = world.waves.length;
    for (let i = world.wave; i <= waves; i++) {
      world.fruits = [];
      stepIce(world, now + i * 40, DT);
      if (i < waves) expect(world.fruits.length).toBe(world.waves[i][1]);
    }
    expect(world.done).toBe('clear');
  });

  it('plays a short overtime when the last board is tied', () => {
    const { world } = plain({ mode: 'ffa', last: true });
    world.fruits = [];
    put(world.players.p0, 1, 1);
    put(world.players.p1, 9, 9);
    world.scores = { p0: 4, p1: 4 };
    expect(stepIce(world, world.endAt, DT)).toContainEqual({ type: 'overtime' });
    expect(world.done).toBeNull();
    world.scores.p1 = 5;
    stepIce(world, world.endAt - 5_000, DT);
    expect(world.done).toBe('time');
  });

  it('always comes to an end, whoever plays', () => {
    for (const [mode, n, teams] of [['coop', 1], ['coop', 4], ['hunt', 2, 'AB'], ['hunt', 4, 'AABB'], ['ffa', 3]]) {
      let now = 1_000_000;
      const world = createIceWorld({ mode, stage: 1, roster: people(n, teams), last: true, now });
      const memos = {};
      const ids = Object.keys(world.players);
      let ticks = 0;
      while (!world.done && ticks++ < 8_000) {
        now += 33;
        runBots(world, ids, memos, now);
        stepIce(world, now, DT);
        for (const body of [...Object.values(world.players), ...world.mobs.filter((m) => m.kind !== 'bat')]) {
          const cell = cellAt(world.grid, Math.round(body.x), Math.round(body.y));
          if (cell !== FLOOR) throw new Error(`${mode} ${n}: somebody stands in "${cell}"`); // expect() is slow 100,000 times
        }
      }
      expect(world.done, `${mode} ${n}`).toBeTruthy();
    }
  });
});

describe('Prediction on the player\'s own page', () => {
  it('walks and freezes exactly like the server', () => {
    const { world, now } = plain();
    put(world.players.p0, 4, 5);
    put(world.players.p1, 11, 9);
    const mine = new IcePredictor('p0');
    mine.reset(packIce(world, now, true), world.hot);
    const moves = [[2, 0, 9], [3, 0, 14], [4, 1, 20], [1, 0, 12]];
    let t = now;
    for (const [d, d2, ticks] of moves) {
      Object.assign(world.players.p0, { d, d2 });
      for (let i = 0; i < ticks; i++) {
        t += 33;
        stepIce(world, t, DT);
        mine.step(t, DT, d, d2);
      }
      const line = mine.useIce(t, 1, d);
      const evt = useIce(world, 'p0', t, line);
      expect(line.cells).toEqual(evt.cells);
      expect(mine.grid).toBe(world.grid.join(''));
      expect(mine.me.x).toBeCloseTo(world.players.p0.x, 6);
      expect(mine.me.y).toBeCloseTo(world.players.p0.y, 6);
      world.players.p0.seq = 1;
      mine.onServerState(packIce(world, t), t, 0);
      Object.assign(mine.me, { x: world.players.p0.x, y: world.players.p0.y }); // Packets are rounded
      t += 300;
    }
  });

  it('moves smoothly on a slow, uneven connection', () => {
    const { world, now } = plain();
    world.endAt = Infinity;
    put(world.players.p0, 4, 5);
    put(world.players.p1, 12, 10);
    const mine = new IcePredictor('p0');
    mine.reset(packIce(world, now, true), world.hot);
    let seed = 7;
    const rng = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const RTT = 160;
    const up = [];
    const down = [];
    const delay = (queue, at, job) => queue.push({ at: Math.max(queue.at(-1)?.at ?? 0, at + RTT / 2 + rng() * 40), job });
    const run = (queue, t) => { while (queue[0]?.at <= t) queue.shift().job(); };
    let [d, seq, worst, made, refused, nextTurn] = [2, 0, 0, 0, 0, 0];
    for (let t = 0; t < 40_000; t += 11) {
      run(up, t);
      run(down, t);
      if (t >= nextTurn) {
        nextTurn = t + 150 + rng() * 600;
        d = 1 + Math.floor(rng() * 4);
        const input = { d, d2: 0, seq: ++seq };
        delay(up, t, () => Object.assign(world.players.p0, input));
        if (rng() < 0.5) {
          const line = mine.useIce(t, seq + 1, d);
          if (line) {
            const mySeq = ++seq;
            made++;
            delay(up, t, () => {
              const evt = useIce(world, 'p0', now + t + RTT, line);
              world.players.p0.seq = mySeq;
              if (evt?.make !== line.make || evt.cells.length !== line.cells.length) refused++;
            });
          }
        }
      }
      const before = mine.getMyPosition();
      mine.step(t, 0.011, d, 0);
      const after = mine.getMyPosition();
      worst = Math.max(worst, Math.hypot(after.x - before.x, after.y - before.y));
      if (t % 33 === 0) {
        stepIce(world, now + t, DT);
        const state = packIce(world, now + t);
        state.grid = world.grid.join('');
        delay(down, t, () => mine.onServerState(state, t, RTT));
      }
    }
    expect(made).toBeGreaterThan(15);
    expect(refused / made).toBeLessThan(0.25);
    expect(worst).toBeLessThan(0.3); // Normal walking is 0.05 a frame
  });

  it('takes its ice back when the server did not make it', () => {
    const { world, now } = plain();
    put(world.players.p0, 4, 5);
    const mine = new IcePredictor('p0');
    mine.reset(packIce(world, now, true), world.hot);
    expect(mine.useIce(100, 7, DIRS.length > 2 ? 2 : 0)).toBeTruthy();
    expect(mine.grid).toContain(ICE);
    mine.onServerState(packIce(world, now + 33), 120, 30);
    expect(mine.grid).toContain(ICE); // Not answered yet
    world.players.p0.seq = 7;
    mine.onServerState(packIce(world, now + 66), 150, 30);
    expect(mine.grid).not.toContain(ICE);
  });
});

describe('Settings and texts', () => {
  it('accepts only offered settings', () => {
    const base = DEFAULT_SETTINGS.ice_cream;
    expect(sanitizeSettings(GAME_TYPES.ICE_CREAM, { mode: 'hunt', turns: 4, bots: 'on' })).toMatchObject({ mode: 'hunt', turns: 4, bots: 'on' });
    expect(sanitizeSettings(GAME_TYPES.ICE_CREAM, { mode: 'x', levels: 99, hearts: 1e9, turns: 3, bots: 'off', from: 7 })).toEqual(base);
    for (const mode of ['coop', 'hunt', 'ffa']) expect(GAME_META.ice_cream.getRules({ mode }).length).toBeLessThanOrEqual(2);
  });

  it('decides a tied hunt by catches', () => {
    expect(huntWinner({ scores: { A: 9, B: 9 }, catches: { A: 2, B: 3 } })).toBe('B');
    expect(huntWinner({ scores: { A: 9, B: 9 }, catches: { A: 3, B: 3 } })).toBeNull();
  });

  it('tells everyone their own result', () => {
    const say = (myId, more) => buildResultModal({ gameType: GAME_TYPES.ICE_CREAM, myId, reason: 'win', scores: { A: 9, B: 9 }, ...more });
    const hunt = { winnerTeam: 'A', winnerName: 'An & Bi', teamMap: { a: 'A', b: 'A', c: 'B' }, stats: { mode: 'hunt', quit: {} } };
    expect(say('a', hunt)).toMatchObject({ type: 'win', title: 'Đội bạn thắng!' });
    expect(say('c', hunt)).toMatchObject({ type: 'lose' });
    expect(say('c', hunt).msg).toContain('bắt được nhiều lần hơn');
    expect(say('b', { ...hunt, stats: { mode: 'hunt', quit: { b: true } } }).title).toBe('Đã bỏ cuộc');
    const coop = { scores: { a: 5, b: 3 }, stats: { mode: 'coop', won: true, stage: 4, stages: 4, quit: {} } };
    expect(say('a', coop)).toMatchObject({ type: 'win', detail: 'Bạn hái được 5 trái' });
    expect(say('b', { ...coop, stats: { ...coop.stats, won: false, stage: 2 } }).msg).toContain('2/4');
  });
});

describe('A match in a room', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['Date'] }));
  afterEach(() => vi.useRealTimers());

  async function start(n, settings) {
    const h = createRoom();
    const ws = [await h.connect('p0', EVENTS.CREATE_ROOM, { playerName: 'P0' })];
    for (let i = 1; i < n; i++) ws.push(await h.connect(`p${i}`, EVENTS.JOIN_ROOM, { playerName: `P${i}` }));
    await ws[0].emit(EVENTS.SELECT_GAME, { gameType: GAME_TYPES.ICE_CREAM });
    await ws[0].emit(EVENTS.UPDATE_SETTINGS, { gameType: GAME_TYPES.ICE_CREAM, settings });
    for (const w of ws) await w.emit(EVENTS.PLAYER_READY, { ready: true });
    await h.advance(5_000);
    const run = async (ms) => {
      for (let t = 0; t < ms; t += 33) {
        await h.advance(33);
        if (h.room.iceRuntime) await h.room.tick();
      }
    };
    return { ...h, ws, run, gs: () => h.room.loadRoom().gameState };
  }

  it('loses a heart, replays the level, and ends after the last one without a session win', async () => {
    const { room, ws, run, gs } = await start(2, { mode: 'coop', hearts: 3 });
    expect(ws[1].last(EVENTS.ICE_STAGE_STARTED)).toMatchObject({ stage: 0, hearts: 3, stages: 4 });
    for (let left = 2; left >= 1; left--) {
      room.iceRuntime.world.done = null;
      for (const p of Object.values(room.iceRuntime.world.players)) Object.assign(p, { down: true, thawAt: Infinity });
      await run(C.READY_MS + 200);
      expect(gs()).toMatchObject({ hearts: left, stage: 0, phase: 'stage_end' });
      await run(C.STAGE_PAUSE_MS + 100);
      expect(gs().phase).toBe('fighting');
    }
    for (const p of Object.values(room.iceRuntime.world.players)) Object.assign(p, { down: true, thawAt: Infinity });
    await run(C.READY_MS + 200);
    expect(room.loadRoom().status).toBe('finished');
    expect(ws[0].last(EVENTS.ICE_GAME_OVER).stats).toMatchObject({ mode: 'coop', won: false, stage: 1 });
    expect(Object.values(room.loadRoom().players).map((p) => p.score || 0)).toEqual([0, 0]);
  });

  it('swaps roles, fills three people up with one computer, and records wins for people only', async () => {
    const { room, ws, run, gs } = await start(3, { mode: 'hunt', turns: 2 });
    expect(gs().roster.filter((r) => r.bot).length).toBe(1);
    const first = gs().firstTeam;
    const other = first === 'A' ? 'B' : 'A';
    await run(C.READY_MS + 1_000);
    room.iceRuntime.world.points = 12;
    room.iceRuntime.world.endAt = Date.now();
    await run(100);
    expect(gs().scores[first]).toBeGreaterThanOrEqual(12);
    await run(C.STAGE_PAUSE_MS + 200);
    expect(ws[0].last(EVENTS.ICE_STAGE_STARTED).collectTeam).toBe(other);
    await run(C.READY_MS + 500);
    room.iceRuntime.world.points = 500; // Passing the other team ends it at once
    await run(100);
    const over = ws[0].last(EVENTS.ICE_GAME_OVER);
    expect(over.winnerTeam).toBe(other);
    const winners = Object.values(room.loadRoom().players).filter((p) => p.score === 1).map((p) => p.id);
    expect(winners.sort()).toEqual(Object.keys(gs().teamMap).filter((id) => gs().teamMap[id] === other).sort());
  });

  it('stops after the first half when the team that collects last is already ahead', async () => {
    const { room, run, gs } = await start(2, { mode: 'hunt', turns: 4 });
    const second = gs().firstTeam === 'A' ? 'B' : 'A';
    for (const points of [1, 60, 1]) {
      await run(C.READY_MS + 300);
      Object.assign(room.iceRuntime.world, { points, endAt: Date.now() });
      await run(100);
      if (points !== 1 || gs().stage < 2) await run(C.STAGE_PAUSE_MS + 100);
    }
    expect(gs().lastWinnerTeam).toBe(second);
  });

  it('goes on with the others when somebody gives up or leaves, also into the next stage', async () => {
    const { room, ws, run, gs } = await start(3, { mode: 'coop' });
    await run(C.READY_MS + 200);
    await ws[1].emit(EVENTS.FORFEIT_GAME);
    expect(Object.keys(room.iceRuntime.world.players)).toEqual(['p0', 'p2']);
    await ws[2].emit(EVENTS.LEAVE_ROOM);
    expect(room.loadRoom().status).toBe('playing');
    room.iceRuntime.world.done = null;
    room.iceRuntime.world.fruits = [];
    room.iceRuntime.world.wave = 99;
    await run(100);
    expect(gs()).toMatchObject({ stage: 1, phase: 'stage_end' });
    await run(C.STAGE_PAUSE_MS + 200);
    expect(Object.keys(room.iceRuntime.world.players)).toEqual(['p0']);
    await run(1_000);
    expect(ws[0].last(EVENTS.ICE_STATE)).toBeTruthy();
  });

  it('gives a hunt to the other team when a team has nobody left, and never to the person who left', async () => {
    const { room, ws, run, gs } = await start(2, { mode: 'hunt', bots: 'on' });
    expect(gs().roster.length).toBe(4);
    await run(C.READY_MS + 200);
    await ws[1].emit(EVENTS.FORFEIT_GAME);
    const over = ws[0].last(EVENTS.ICE_GAME_OVER);
    expect(over).toMatchObject({ winnerTeam: gs().teamMap.p0, reason: 'forfeit' });
    const { players } = room.loadRoom();
    expect([players.p0.score || 0, players.p1.score || 0]).toEqual([1, 0]);
  });

  it('shows the same break between two stages to somebody who reloads, and goes on when a player gives up then', async () => {
    const { room, connect, ws, run, gs } = await start(3, { mode: 'coop' });
    const token = ws[1].last(EVENTS.ROOM_READY)?.sessionToken ?? ws[1].last(EVENTS.PLAYER_JOINED)?.sessionToken;
    await run(C.READY_MS + 200);
    Object.assign(room.iceRuntime.world, { fruits: [], wave: 99 });
    await run(70);
    expect(gs().phase).toBe('stage_end');
    await ws[1].drop();
    const back = await connect('p1', EVENTS.RESUME_ROOM, { sessionToken: token });
    // Everybody else still looks at stage 0 with "next: 2/4"
    expect(back.last(EVENTS.ROOM_STATE_SYNC).gameSnapshot).toMatchObject({ phase: 'stage_end', stage: 0, name: LEVELS[0].name });
    await ws[2].emit(EVENTS.FORFEIT_GAME);
    await run(C.STAGE_PAUSE_MS + 200);
    expect(gs()).toMatchObject({ stage: 1, phase: 'fighting' });
    expect(Object.keys(room.iceRuntime.world.players)).toEqual(['p0', 'p1']);
  });

  it('keeps the roles of the finished turn on screen after a reload in the break', async () => {
    const { room, connect, ws, run, gs } = await start(2, { mode: 'hunt' });
    const token = ws[0].last(EVENTS.ROOM_CREATED).sessionToken;
    await run(C.READY_MS + 200);
    room.iceRuntime.world.endAt = Date.now();
    await run(70);
    await ws[0].drop();
    const back = await connect('p0', EVENTS.RESUME_ROOM, { sessionToken: token });
    expect(back.last(EVENTS.ROOM_STATE_SYNC).gameSnapshot).toMatchObject({ phase: 'stage_end', stage: 0, collectTeam: gs().firstTeam });
  });

  it('comes back after F5 and after the server forgot the running board', async () => {
    const { room, connect, ws, run } = await start(2, { mode: 'ffa' });
    await run(C.READY_MS + 500);
    await ws[0].emit(EVENTS.ICE_INPUT, { d: 2, d2: 0, seq: 5 });
    expect(room.iceRuntime.world.players.p0.d).toBe(2);
    const token = ws[0].last(EVENTS.ROOM_CREATED).sessionToken;
    await ws[0].drop();
    let back = await connect('p0', EVENTS.RESUME_ROOM, { sessionToken: token });
    let snap = back.last(EVENTS.ROOM_STATE_SYNC);
    expect(snap.gameSnapshot).toMatchObject({ mode: 'ffa', phase: 'fighting' });
    expect(snap.gameSnapshot.world.grid.length).toBe(C.COLS * C.ROWS);
    expect(room.iceRuntime.world.players.p0.d).toBe(0);

    room.iceRuntime = null;
    await back.drop();
    back = await connect('p0', EVENTS.RESUME_ROOM, { sessionToken: snap.sessionToken || token });
    snap = back.last(EVENTS.ROOM_STATE_SYNC);
    expect(room.iceRuntime).toBeTruthy();
    expect((back.last(EVENTS.ICE_STAGE_STARTED) || snap.gameSnapshot).world.players.p1).toBeTruthy();
  });
});
