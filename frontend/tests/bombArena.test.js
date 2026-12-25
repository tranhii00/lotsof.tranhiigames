import { describe, expect, it } from 'vitest';
import { BOMB_CONFIG, EVENTS, GAME_TYPES } from '../shared/protocol.js';
import {
  CRATE,
  DOWN,
  FLOOR,
  LEFT,
  PILLAR,
  RIGHT,
  STONE,
  UP,
  buildStonePlan,
  cellAt,
  cellIndex,
  computeBlast,
  walk,
} from '../shared/bombRules.js';
import {
  BOMB_LAYOUTS,
  buildBombMap,
  createBombRuntime,
  eliminateBombPlayer,
  handleBombAlarm,
  handleBombEvent,
  initBombArena,
  placeBomb,
  stepBombRuntime,
} from '../worker/games/bombArena.js';
import { validateBombInput, validateBombPlace } from '../worker/validators.js';
import { BombPredictor } from '../src/utils/bombPredictor.js';

const { COLS, ROWS } = BOMB_CONFIG;
const emptyGrid = () => Array(COLS * ROWS).fill(FLOOR);

function seededRng(seed) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

/** Runtime on an empty board with the fight already running at t = 0. */
function openArena(ids = ['a', 'b']) {
  const rt = createBombRuntime(ids, { now: -BOMB_CONFIG.READY_MS, rng: seededRng(1) });
  rt.grid = emptyGrid();
  rt.hidden.clear();
  return rt;
}

function run(rt, fromMs, toMs, onTick = () => {}) {
  const events = [];
  let last = null;
  for (let t = fromMs; t <= toMs; t += BOMB_CONFIG.TICK_MS) {
    onTick(t);
    last = stepBombRuntime(rt, t, BOMB_CONFIG.TICK_MS / 1000, seededRng(t + 1));
    events.push(...last.events);
    if (last.roundDone) break;
  }
  return { roundDone: last.roundDone, winnerId: last.winnerId, all: events };
}

describe('Bomb maps', () => {
  it.each(BOMB_LAYOUTS.map((_, i) => i))('layout %i is symmetric, connected and safe to start on', (layout) => {
    const { grid, hidden } = buildBombMap(layout, seededRng(layout + 5));
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        expect(cellAt(grid, c, r)).toBe(cellAt(grid, COLS - 1 - c, r));
        expect(cellAt(grid, c, r)).toBe(cellAt(grid, c, ROWS - 1 - r));
      }
    }
    for (const [c, r] of [[0, 0], [1, 0], [0, 1]]) expect(cellAt(grid, c, r)).toBe(FLOOR);

    // Every non-pillar cell can be reached once the crates are gone
    const seen = new Set([0]);
    const queue = [[0, 0]];
    while (queue.length > 0) {
      const [c, r] = queue.pop();
      for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const idx = cellIndex(c + dc, r + dr);
        if (cellAt(grid, c + dc, r + dr) === PILLAR || seen.has(idx)) continue;
        seen.add(idx);
        queue.push([c + dc, r + dr]);
      }
    }
    expect(seen.size).toBe(grid.filter((x) => x !== PILLAR).length);
    for (const idx of hidden.keys()) expect(grid[idx]).toBe(CRATE);
    expect(hidden.size).toBeGreaterThan(24);
  });

  it('gives every quarter the same loot', () => {
    const { hidden } = buildBombMap(0, seededRng(9));
    const loot = {};
    for (const [idx, kind] of hidden) {
      const c = idx % COLS;
      const r = Math.floor(idx / COLS);
      if (c === 6 || r === 5) continue;
      const key = `${c < 6}${r < 5}`;
      loot[key] = [...(loot[key] || []), kind].sort();
    }
    const [first, ...rest] = Object.values(loot);
    expect(rest).toHaveLength(3);
    for (const other of rest) expect(other).toEqual(first);
  });

  it('plans stones for every cell except pillars, two mirrored cells at a time', () => {
    const { grid } = buildBombMap(0, seededRng(2));
    const plan = buildStonePlan(grid);
    const cells = plan.flat().map(([c, r]) => cellIndex(c, r));
    expect(new Set(cells).size).toBe(cells.length);
    expect(cells.length).toBe(grid.filter((x) => x !== PILLAR).length);
    expect(plan[0]).toEqual([[0, 0], [COLS - 1, ROWS - 1]]);
  });
});

describe('Walking', () => {
  it('stops at walls and never leaves the grid lines', () => {
    const { grid } = buildBombMap(1, seededRng(3));
    const rng = seededRng(77);
    const p = { x: 0, y: 0 };
    for (let i = 0; i < 6000; i++) {
      walk(p, Math.floor(rng() * 5), Math.floor(rng() * 5), rng() * 0.3, grid, []);
      expect(Number.isInteger(p.x) || Number.isInteger(p.y)).toBe(true);
      for (const c of [Math.floor(p.x), Math.ceil(p.x)]) {
        for (const r of [Math.floor(p.y), Math.ceil(p.y)]) expect(cellAt(grid, c, r)).toBe(FLOOR);
      }
    }
  });

  it('gives the same path no matter how the time is sliced', () => {
    const { grid } = buildBombMap(0, () => 1); // No crates
    const coarse = { x: 0, y: 0 };
    const fine = { x: 0, y: 0 };
    walk(coarse, DOWN, RIGHT, 3.7, grid, []);
    for (let i = 0; i < 37; i++) walk(fine, DOWN, RIGHT, 0.1, grid, []);
    expect(fine.x).toBeCloseTo(coarse.x, 5);
    expect(fine.y).toBeCloseTo(coarse.y, 5);
  });

  it('slides into an opening the player just passed, and turns at the next one while two keys are held', () => {
    const { grid } = buildBombMap(0, () => 1);
    const late = { x: 2.4, y: 0 };
    walk(late, DOWN, 0, 1, grid, []);
    expect(late.x).toBe(2);
    expect(late.y).toBeCloseTo(0.6);

    const early = { x: 1, y: 0 }; // Below (1,0) is a pillar
    walk(early, DOWN, RIGHT, 1.5, grid, []);
    expect(early.x).toBe(2);
    expect(early.y).toBeCloseTo(0.5);
  });

  it('lets a player walk off their own bomb but not back onto it', () => {
    const grid = emptyGrid();
    const bombs = [{ x: 0, y: 0 }];
    const p = { x: 0, y: 0 };
    walk(p, RIGHT, 0, 0.5, grid, bombs);
    expect(p.x).toBe(0.5);
    walk(p, RIGHT, 0, 0.5, grid, bombs);
    expect(walk(p, LEFT, 0, 0.5, grid, bombs)).toBe(0);
    expect(p.x).toBe(1);
  });
});

describe('Bombs', () => {
  it('blasts in a cross that crates and pillars stop', () => {
    const grid = emptyGrid();
    grid[cellIndex(6, 5)] = CRATE;
    grid[cellIndex(4, 3)] = PILLAR;
    const { arms, broken } = computeBlast(grid, 4, 5, 3);
    expect(arms).toEqual([1, 2, 3, 3]);
    expect(broken).toEqual([[6, 5]]);
  });

  it('kills whoever stands in the flames and credits the owner', () => {
    const rt = openArena(['a', 'b', 'c']);
    Object.assign(rt.players.a, { x: 5, y: 5 });
    Object.assign(rt.players.b, { x: 7, y: 5 });
    expect(placeBomb(rt, 'a', 0)).toBeTruthy();
    rt.players.a.d = UP;
    const { all } = run(rt, 0, 3000, (t) => {
      if (t > 600) rt.players.a.d = LEFT;
    });
    const deaths = all.filter((e) => e.type === 'death');
    expect(deaths).toMatchObject([{ playerId: 'b', by: 'a', cause: 'bomb' }]);
    expect(rt.players.a.alive).toBe(true);
  });

  it('chains explosions, limits bombs per player and refuses a cell that is taken', () => {
    const rt = openArena();
    Object.assign(rt.players.a, { x: 3, y: 3, bombs: 2 });
    placeBomb(rt, 'a', 0);
    expect(placeBomb(rt, 'a', 10)).toBeNull();
    Object.assign(rt.players.a, { x: 5, y: 3 });
    placeBomb(rt, 'a', 1500);
    Object.assign(rt.players.a, { x: 8, y: 8 });
    expect(placeBomb(rt, 'a', 1510)).toBeNull();
    const { all } = run(rt, 1520, 3000);
    expect(all.filter((e) => e.type === 'explode')).toHaveLength(2);
    expect(rt.bombs).toHaveLength(0);
  });

  it('reveals the item inside a crate and keeps it through the same explosion', () => {
    const rt = openArena();
    const idx = cellIndex(4, 5);
    rt.grid[idx] = CRATE;
    rt.hidden.set(idx, 'fire');
    Object.assign(rt.players.a, { x: 5, y: 5 });
    placeBomb(rt, 'a', 0);
    Object.assign(rt.players.a, { x: 9, y: 9 });
    run(rt, 0, 3100);
    expect(rt.grid[idx]).toBe(FLOOR);
    expect(rt.items.get(idx).kind).toBe('fire');

    Object.assign(rt.players.a, { x: 4, y: 5 });
    run(rt, 3200, 3240);
    expect(rt.players.a.range).toBe(BOMB_CONFIG.START_RANGE + 1);
    expect(rt.items.size).toBe(0);
  });

  it('shield absorbs exactly one explosion', () => {
    const rt = openArena();
    Object.assign(rt.players.a, { x: 5, y: 5, shield: true });
    placeBomb(rt, 'a', 0);
    const { all } = run(rt, 0, 3200);
    expect(all.filter((e) => e.type === 'shield')).toHaveLength(1);
    expect(rt.players.a).toMatchObject({ alive: true, shield: false });
  });

  it('kicks a bomb until something stops it', () => {
    const rt = openArena();
    Object.assign(rt.players.a, { x: 2, y: 4, kick: true, d: RIGHT });
    rt.players.b.x = 0;
    rt.bombs.push({ id: 1, owner: 'b', x: 3, y: 4, range: 2, slide: 0, explodeAt: 1e9 });
    rt.grid[cellIndex(9, 4)] = CRATE;
    const { all } = run(rt, 0, 1500);
    expect(all.some((e) => e.type === 'kick')).toBe(true);
    expect(rt.bombs[0]).toMatchObject({ x: 8, y: 4 });
  });

  it.each([
    ['the bomb key first and an open way second', { x: 2, y: 4, d: RIGHT, d2: UP }],
    ['a wall first and the bomb second', { x: 2, y: 0, d: UP, d2: RIGHT }],
    ['arriving with speed to spare', { x: 1.95, y: 4, d: RIGHT, d2: DOWN }],
    ['standing a little off the line', { x: 2, y: 4.3, d: RIGHT, d2: 0 }],
  ])('kicks while holding two keys or standing off-center: %s', (_, pose) => {
    const rt = openArena();
    Object.assign(rt.players.a, { ...pose, kick: true });
    Object.assign(rt.players.b, { x: 12, y: 10 });
    rt.bombs.push({ id: 1, owner: 'b', x: 3, y: Math.round(pose.y), range: 2, slide: 0, explodeAt: 1e9 });
    const { all } = run(rt, 0, 99);
    expect(all.filter((e) => e.type === 'kick')).toHaveLength(1);
    expect(rt.bombs[0].x).toBeGreaterThan(3);
  });

  it('cannot kick without the item or when something stands behind the bomb', () => {
    for (const [kick, wall] of [[false, FLOOR], [true, CRATE]]) {
      const rt = openArena();
      Object.assign(rt.players.a, { x: 2, y: 4, d: RIGHT, kick });
      rt.grid[cellIndex(4, 4)] = wall;
      rt.bombs.push({ id: 1, owner: 'b', x: 3, y: 4, range: 2, slide: 0, explodeAt: 1e9 });
      expect(run(rt, 0, 99).all).toEqual([]);
      expect(rt.players.a.x).toBe(2);
    }
  });

  it('places the bomb in the cell the player saw, but only next to where they really are', () => {
    const rt = openArena();
    Object.assign(rt.players.a, { x: 4.4, y: 4 });
    expect(placeBomb(rt, 'a', 0, { c: 5, r: 4 })).toMatchObject({ x: 5, y: 4 });
    rt.bombs = [];
    expect(placeBomb(rt, 'a', 0, { c: 9, r: 4 })).toMatchObject({ x: 4, y: 4 });
  });
});

describe('Rounds', () => {
  it('ends in a draw when the last two die together', () => {
    const rt = openArena();
    Object.assign(rt.players.a, { x: 5, y: 5 });
    Object.assign(rt.players.b, { x: 6, y: 5 });
    placeBomb(rt, 'a', 0);
    const res = run(rt, 0, 6000);
    expect(res).toMatchObject({ roundDone: true, winnerId: null });
  });

  it('sudden death always finishes a round with idle players', () => {
    const rt = createBombRuntime(['a', 'b', 'c', 'd'], { now: 0, rng: seededRng(4) });
    const res = run(rt, 0, 200_000);
    expect(res.roundDone).toBe(true);
    expect(res.all.filter((e) => e.type === 'death').every((e) => e.cause === 'stone')).toBe(true);
    expect(rt.grid.includes(STONE)).toBe(true);
  });

  it('gives the round to whoever the stones hit last', () => {
    const rt = openArena();
    // Cells of two consecutive stones: b is hit first, a would be hit by the very next one
    const [bx, by] = rt.stonePlan[3][0];
    const [ax, ay] = rt.stonePlan[4][0];
    Object.assign(rt.players.b, { x: bx, y: by });
    Object.assign(rt.players.a, { x: ax, y: ay });
    const res = run(rt, rt.suddenAt, rt.suddenAt + 10_000);
    expect(res).toMatchObject({ roundDone: true, winnerId: 'a' });
  });

  it('scatters part of the loot when a player dies', () => {
    const rt = openArena(['a', 'b', 'c']);
    Object.assign(rt.players.a, { x: 5, y: 5, loot: ['bomb', 'fire', 'speed', 'kick', 'fire'] });
    placeBomb(rt, 'a', 0);
    const { all } = run(rt, 0, 3000);
    expect(all.find((e) => e.type === 'death').drops).toHaveLength(BOMB_CONFIG.DEATH_DROPS);
    expect(rt.items.size).toBe(BOMB_CONFIG.DEATH_DROPS);
  });

  function mockRoom(ids) {
    const room = {
      status: 'playing',
      selectedGame: GAME_TYPES.BOMB_ARENA,
      players: Object.fromEntries(ids.map((id, i) => [id, { id, name: id, slotIndex: i }])),
      settings: {},
    };
    const ctx = {
      sent: [],
      wins: [],
      alarms: [],
      bombRuntime: null,
      tick: null,
      loadRoom: () => room,
      saveRoom() {},
      clearAlarm: async () => {},
      scheduleAlarm: async (ms, meta) => ctx.alarms.push(meta),
      startTankLoop(fn) { ctx.tick = fn; },
      stopTankLoop() { ctx.tick = null; },
      broadcast: (event, payload) => ctx.sent.push({ event, payload: structuredClone(payload) }),
      sysMsg: (m) => m,
      recordWin: (_, id) => ctx.wins.push(id),
      last: (event) => ctx.sent.filter((m) => m.event === event).at(-1)?.payload,
    };
    return { room, ctx };
  }

  it('scores rounds, moves on, and finishes the match at the target', async () => {
    const { room, ctx } = mockRoom(['a', 'b']);
    await initBombArena(ctx, room);
    for (let round = 1; round <= 3; round++) {
      expect(ctx.last(EVENTS.BOMB_ROUND_STARTED).round).toBe(round);
      const rt = ctx.bombRuntime;
      rt.fightAt = 0;
      rt.players.b.alive = false;
      rt.roundClosingAt = 1;
      ctx.tick();
      if (round < 3) {
        expect(ctx.last(EVENTS.BOMB_ROUND_END)).toMatchObject({ winnerId: 'a', scores: { a: round, b: 0 } });
        await handleBombAlarm(ctx, room, { type: 'bomb_next_round' });
      }
    }
    expect(room.status).toBe('finished');
    expect(ctx.wins).toEqual(['a']);
    expect(ctx.last(EVENTS.BOMB_GAME_OVER)).toMatchObject({ winnerId: 'a', reason: 'win' });
  });

  it('keeps going with three players after one quits, and hides unopened items from everyone', async () => {
    const { room, ctx } = mockRoom(['a', 'b', 'c']);
    await initBombArena(ctx, room);
    expect(ctx.last(EVENTS.BOMB_ROUND_STARTED).items).toEqual([]);
    await eliminateBombPlayer(ctx, room, 'c');
    expect(room.status).toBe('playing');
    await eliminateBombPlayer(ctx, room, 'b');
    expect(ctx.wins).toEqual(['a']);
  });

  it('replays the round if the server lost its memory, and stops players who are offline', async () => {
    const { room, ctx } = mockRoom(['a', 'b']);
    await initBombArena(ctx, room);
    ctx.bombRuntime = null;
    await handleBombEvent(ctx, room, 'a', EVENTS.BOMB_INPUT, { d: 2, d2: 0, seq: 1 });
    expect(ctx.bombRuntime).toBeTruthy();
    await handleBombEvent(ctx, room, 'a', EVENTS.BOMB_INPUT, { d: 2, d2: 0, seq: 2 });
    expect(ctx.bombRuntime.players.a.d).toBe(2);
    room.disconnectedPlayers = { a: 1 };
    ctx.tick();
    expect(ctx.bombRuntime.players.a.d).toBe(0);
  });
});

describe('Input validation', () => {
  it('rejects malformed input', () => {
    expect(validateBombInput({ d: 1, d2: 0, seq: 1 }).ok).toBe(true);
    for (const bad of [null, {}, { d: 5, d2: 0, seq: 1 }, { d: 1.5, d2: 0, seq: 1 }, { d: 1, d2: 0, seq: -1 }]) {
      expect(validateBombInput(bad).ok).toBe(false);
    }
    expect(validateBombPlace({ c: 0, r: 0, seq: 1 }).ok).toBe(true);
    for (const bad of [null, { c: 13, r: 0, seq: 1 }, { c: 0, r: '1', seq: 1 }]) {
      expect(validateBombPlace(bad).ok).toBe(false);
    }
  });
});

describe('Client prediction', () => {
  // A 120 ms round trip: the client must walk ahead of the server without rubber-banding
  it('stays smooth and lands on the server position', () => {
    const LAG = 60;
    const rt = openArena();
    const { grid } = buildBombMap(0, () => 1);
    rt.grid = grid;
    rt.suddenAt = 1e9;
    const snap = (t) => ({
      t,
      grid: grid.join(''),
      players: structuredClone(rt.players),
      bombs: rt.bombs.map((b) => ({ ...b, left: b.explodeAt - t })),
    });
    const predictor = new BombPredictor('a');
    predictor.reset(snap(0));

    const toServer = [];
    const toClient = [];
    const plan = (t) => (t < 700 ? [RIGHT, 0] : t < 1500 ? [DOWN, RIGHT] : t < 2300 ? [LEFT, UP] : [0, 0]);
    let held = [0, 0];
    let last = null;
    let maxJump = 0;
    for (let t = 1; t <= 3200; t++) {
      while (toServer[0]?.at <= t) Object.assign(rt.players.a, toServer.shift().input);
      if (t % 33 === 0) {
        stepBombRuntime(rt, t, 0.033);
        toClient.push({ at: t + LAG, state: snap(t) });
      }
      if (t % 16 !== 0) continue;
      while (toClient[0]?.at <= t) predictor.onServerState(toClient.shift().state, t, LAG * 2);
      const [d, d2] = plan(t);
      if (d !== held[0] || d2 !== held[1]) {
        held = [d, d2];
        toServer.push({ at: t + LAG, input: { d, d2 } });
      }
      predictor.step(t, 0.016, d, d2);
      const pos = predictor.getView(t).players.a;
      if (last) maxJump = Math.max(maxJump, Math.hypot(pos.x - last.x, pos.y - last.y));
      last = { x: pos.x, y: pos.y };
    }
    expect(maxJump).toBeLessThan(0.2);
    expect(last.x).toBeCloseTo(rt.players.a.x, 1);
    expect(last.y).toBeCloseTo(rt.players.a.y, 1);
    expect(Math.hypot(last.x, last.y)).toBeGreaterThan(1);
  });

  it('waits at a bomb I am kicking instead of slipping past it', () => {
    const rt = openArena();
    Object.assign(rt.players.a, { x: 2, y: 4, kick: true });
    const predictor = new BombPredictor('a');
    const bombs = [{ id: 1, owner: 'b', x: 3, y: 4, range: 2, slide: 0, left: 2000 }];
    predictor.reset({ players: structuredClone(rt.players), bombs, grid: rt.grid.join('') });
    predictor.step(16, 0.016, RIGHT, UP);
    expect(predictor.getMyPosition()).toEqual({ x: 2, y: 4 });
  });

  it('shows my bomb at once and hands over to the server bomb', () => {
    const rt = openArena();
    const predictor = new BombPredictor('a');
    predictor.reset({ players: structuredClone(rt.players), bombs: [], grid: rt.grid.join('') });
    expect(predictor.placeBomb(100)).toEqual({ c: rt.players.a.x, r: rt.players.a.y });
    expect(predictor.placeBomb(110)).toBeNull(); // Only one bomb at the start
    expect(predictor.getView(120).bombs).toHaveLength(1);
    const { x, y } = rt.players.a;
    const bombs = [{ id: 1, owner: 'a', x, y, range: 2, slide: 0, left: 2300 }];
    predictor.onServerState({ t: 200, players: structuredClone(rt.players), bombs }, 250, 50);
    expect(predictor.getView(260).bombs).toMatchObject([{ id: 1 }]);
  });
});
