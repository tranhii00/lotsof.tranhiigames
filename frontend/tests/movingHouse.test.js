import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, EVENTS, GAME_META, GAME_TYPES } from '../shared/protocol.js';
import { GOALS_PER_HOUSE, goalTexts } from '../shared/movingGoals.js';
import { HOUSES, HOUSE_COUNTS } from '../shared/movingHouses.js';
import {
  DONE,
  FLOOR,
  FLYING,
  HELD,
  MOVING,
  PAIR,
  aimThrow,
  createMovingWorld,
  fitsAt,
  flapAt,
  houseSeconds,
  isSolid,
  letGo,
  openMoving,
  packMoving,
  planOf,
  readMoving,
  removeMover,
  setHeave,
  slap,
  starsOf,
  stepMoving,
  takeThing,
  throwThing,
} from '../shared/movingWorld.js';
import { buildResultModal, createInitialState, gameReducer } from '../src/state/gameReducer.js';
import { MovingPredictor } from '../src/utils/movingPredictor.js';
import { sanitizeSettings, validateMovingAct, validateMovingInput } from '../worker/validators.js';
import { createRoom } from './roomHarness.js';

const TYPE = GAME_TYPES.MOVING_HOUSE;
const DT = 1 / 30;
const open = (house, ids = ['a', 'b'], seconds = 300) => createMovingWorld({ house, ids, seconds, fightAt: 0 });
const find = (world, id) => world.things.find((it) => world.plan.house.things[it.n].id === id);
const put = (world, id, x, y, face = 0) => Object.assign(world.players[id], { x, y, face, vx: 0, vy: 0, mx: 0, my: 0 });

/** Runs the house for some seconds; each(world) may steer. Returns everything that happened. */
function run(world, seconds, each = () => {}) {
  const events = [];
  let now = world.t * 1000;
  for (let i = 0; i < seconds * 30 && !world.done; i++) {
    each(world);
    now += 1000 / 30;
    events.push(...stepMoving(world, now, DT));
  }
  return events;
}

/** Whether a step into this cell goes against a one-way door. */
const against = (plan, c, r, dx, dy) => {
  const flap = flapAt(plan, c + 0.5, r + 0.5);
  return Boolean(flap) && dx * flap.dx + dy * flap.dy < 0;
};

/** Shortest way on foot from cell to cell, as cell centres. goal(c, r) says where it ends. */
function walkTo(world, from, goal) {
  const { plan } = world;
  const key = (c, r) => r * plan.w + c;
  const heavy = new Set();
  for (const it of world.things) {
    if (!it.heavy || it.state !== FLOOR) continue;
    for (const [x, y] of plan.shapes[it.n].parts) heavy.add(key(Math.floor(it.x + x), Math.floor(it.y + y)));
  }
  const start = [Math.floor(from.x), Math.floor(from.y)];
  const back = new Map([[key(...start), null]]);
  const queue = [start];
  while (queue.length) {
    const [c, r] = queue.shift();
    if (goal(c, r)) {
      const way = [];
      for (let at = [c, r]; at; at = back.get(key(...at))) way.unshift([at[0] + 0.5, at[1] + 0.5]);
      return way;
    }
    for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const next = [c + dc, r + dr];
      if (next[0] < 0 || next[1] < 0 || next[0] >= plan.w || next[1] >= plan.h) continue;
      if (back.has(key(...next)) || isSolid(world, ...next, 'walk') || heavy.has(key(...next)) || against(plan, ...next, dc, dr)) continue;
      back.set(key(...next), [c, r]);
      queue.push(next);
    }
  }
  return null;
}

/** Fetches small things one after another and walks them to the truck. */
function porter(world, id) {
  const p = world.players[id];
  const { truck } = world.plan;
  const steer = (x, y) => {
    const d = Math.hypot(x - p.x, y - p.y) || 1;
    let [mx, my] = [(x - p.x) / d, (y - p.y) / d];
    // Two robots meeting head on would push against each other for ever: each steps to its own side, as people do
    const inTheWay = Object.values(world.players).some((o) => o !== p && Math.hypot(o.x - p.x, o.y - p.y) < 0.75 && (o.x - p.x) * mx + (o.y - p.y) * my > 0);
    if (inTheWay) [mx, my] = [(mx - my) / Math.SQRT2, (mx + my) / Math.SQRT2];
    Object.assign(p, { mx, my });
  };
  const follow = (goal) => {
    const way = walkTo(world, p, goal);
    if (!way) return false;
    const next = way[1] || way[0];
    // Round the corners through the middle of the cells
    const here = way[0];
    const along = next[0] === here[0] ? 'x' : 'y';
    const off = along === 'x' ? here[0] - p.x : here[1] - p.y;
    if (Math.abs(off) > 0.16) steer(along === 'x' ? here[0] : p.x, along === 'x' ? p.y : here[1]);
    else steer(...next);
    return true;
  };
  if (p.hold >= 0) {
    const beside = (c, r) => c >= truck.x0 - 1 && c <= truck.x1 && r >= truck.y0 - 1 && r <= truck.y1;
    if (beside(Math.floor(p.x), Math.floor(p.y))) steer((truck.x0 + truck.x1) / 2, (truck.y0 + truck.y1) / 2);
    else follow(beside);
    return;
  }
  const mine = world.things.filter((it) => !it.heavy && it.state === FLOOR).sort((a, b) => a.n - b.n);
  const it = mine[Object.keys(world.players).indexOf(id) % Math.max(1, mine.length)];
  if (!it) {
    Object.assign(p, { mx: 0, my: 0 });
    return;
  }
  if (Math.hypot(it.x - p.x, it.y - p.y) < 1.1) { // Within reach (MOVING.REACH): from the next cell
    p.face = Math.atan2(it.y - p.y, it.x - p.x);
    takeThing(world, id);
  } else if (!follow((c, r) => Math.abs(c + 0.5 - it.x) + Math.abs(r + 0.5 - it.y) < 1.02)) steer(it.x, it.y);
}

describe('The houses', () => {
  it.each(HOUSES.map((h, i) => [h.name, i]))('%s is drawn properly', (_, i) => {
    const plan = planOf(i);
    const { house } = plan;
    expect(new Set(house.map.map((row) => row.length)).size).toBe(1);
    expect(plan.starts).toHaveLength(4);
    expect([plan.truck.x1 - plan.truck.x0, plan.truck.y1 - plan.truck.y0]).toEqual([4, 3]);
    expect(new Set(house.things.map((t) => t.id)).size).toBe(house.things.length);
    const taken = new Set();
    for (const thing of house.things) {
      for (const [dx, dy] of thing.cells) {
        const cell = `${thing.x + dx},${thing.y + dy}`;
        expect(taken.has(cell), cell).toBe(false);
        taken.add(cell);
        expect('.,~').toContain(house.map[thing.y + dy][thing.x + dx]);
      }
    }
    for (const [x, y] of plan.starts) expect(taken.has(`${x - 0.5},${y - 0.5}`)).toBe(false);
  });

  // Every heavy thing, on its own, has a way out: x, y and turn in small steps, only the walls in between
  it.each(HOUSES.flatMap((h, i) => h.things.map((t, n) => [h.name, t.name, i, n]).filter(([, , , n]) => h.things[n].heavy)))('%s: %s fits through to the truck', (_h, _t, house, n) => {
    const world = open(house);
    const { truck, w, h } = world.plan;
    const from = world.things[n];
    const STEP = 0.25;
    const TURNS = 16;
    const pose = ([i, j, k]) => [from.x + i * STEP, from.y + j * STEP, (k / TURNS) * Math.PI * 2];
    const seen = new Set(['0,0,0']);
    const queue = [[0, 0, 0]];
    let out = false;
    for (let q = 0; q < queue.length && !out; q++) {
      const at = queue[q];
      const [x, y] = pose(at);
      out = x > truck.x0 - 1 && x < truck.x1 + 1 && y > truck.y0 - 1 && y < truck.y1 + 1;
      for (const [di, dj, dk] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
        const next = [at[0] + di, at[1] + dj, (at[2] + dk + TURNS) % TURNS];
        const key = next.join();
        const [nx, ny, na] = pose(next);
        if (seen.has(key) || nx < 0 || ny < 0 || nx > w || ny > h || !fitsAt(world, n, nx, ny, na)) continue;
        const [cos, sin] = [Math.cos(na), Math.sin(na)];
        if ((di || dj) && world.plan.shapes[n].parts.some(([px, py]) => against(world.plan, nx + px * cos - py * sin - 0.5, ny + px * sin + py * cos - 0.5, di, dj))) continue;
        seen.add(key);
        queue.push(next);
      }
    }
    expect(out).toBe(true);
  });

  it.each(HOUSES.map((h, i) => [h.name, i]))('%s: every small thing can be reached and carried out on foot', (_, i) => {
    const world = open(i);
    for (const it of world.things) if (it.heavy) it.state = DONE; // They leave first
    const { truck } = world.plan;
    const beside = (c, r) => c >= truck.x0 - 1 && c <= truck.x1 && r >= truck.y0 - 1 && r <= truck.y1;
    for (const it of world.things) {
      if (it.heavy) continue;
      expect(walkTo(world, world.players.a, (c, r) => Math.hypot(c + 0.5 - it.x, r + 0.5 - it.y) < 1.1), `to ${it.n}`).not.toBeNull();
      expect(walkTo(world, it, beside), `from ${it.n}`).not.toBeNull();
    }
  });

  it.each(HOUSES.map((h, i) => [h.name, i]).slice(6))('%s: two people carry out the small things, round by the one-way doors', (_, i) => {
    const ids = ['a', 'b'];
    const world = open(i, ids, houseSeconds(HOUSES[i], 2));
    for (const it of world.things) {
      if (!it.heavy) continue;
      it.state = DONE;
      world.loaded += 1;
    }
    run(world, 400, () => ids.forEach((id) => porter(world, id)));
    expect(world.done, `${world.loaded}/${world.things.length}`).toBe('clear');
  });

  it('has two secret goals for every house, about things that are there', () => {
    HOUSES.forEach((house, i) => {
      expect(house.goals).toHaveLength(GOALS_PER_HOUSE);
      expect(new Set(goalTexts(i)).size).toBe(GOALS_PER_HOUSE);
      for (const { kind, need } of house.goals) {
        if (['first', 'last', 'broken'].includes(kind)) expect(house.things.some((t) => t.id === need && (kind !== 'broken' || t.fragile)), need).toBe(true);
        if (kind === 'heaved') expect(house.things.filter((t) => t.heavy).length).toBeGreaterThanOrEqual(need);
        if (kind === 'shoo') expect(house.hazards.some((h) => h.path && h.look !== 'bike')).toBe(true);
        if (kind === 'allGlass') expect(planOf(i).glass.length).toBeGreaterThan(0);
      }
    });
  });

  it('gives one person more time and four people less', () => {
    const [house] = HOUSES;
    const times = [1, 2, 3, 4].map((n) => houseSeconds(house, n));
    expect([...times].sort((a, b) => b - a)).toEqual(times);
    expect(houseSeconds(house, 2, 'easy')).toBeGreaterThan(houseSeconds(house, 2, 'hard'));
  });
});

describe('Carrying', () => {
  it('takes a small thing, puts it down and takes it to the truck', () => {
    const world = open(0);
    const books = find(world, 'chong-sach');
    put(world, 'a', books.x - 0.7, books.y + 0.2, 0);
    expect(takeThing(world, 'a')).toBe(true);
    expect(books.state).toBe(HELD);
    expect(takeThing(world, 'b')).toBe(false); // Too far away
    expect(letGo(world, 'a')).toBe(books);
    expect(books.state).toBe(FLOOR);
    takeThing(world, 'a');
    const { truck } = world.plan;
    put(world, 'a', truck.x0 - 0.4, truck.y0 + 1, 0);
    const events = run(world, 0.2);
    expect(events.find((e) => e.k === 'load')).toMatchObject({ n: books.n, ids: ['a'], left: world.things.length - 1 });
    expect(world.score.a).toBe(1);
    expect(world.players.a.hold).toBe(-1);
  });

  it.each(HOUSES.map((h, i) => [h.name, i]))('%s: a thing held or lying on the stripes round the truck is on it', (_name, house) => {
    const world = open(house);
    const { truck } = world.plan;
    const [first, second] = world.things.filter((it) => !it.heavy);
    // Standing half a cell and a bit away: the thing in my hands already reaches over the stripes
    Object.assign(world.players.a, { hold: first.n });
    Object.assign(first, { state: HELD, last: 'a' });
    put(world, 'a', truck.x0 - 0.6, truck.y0 + 1.5, 0);
    Object.assign(second, { state: FLOOR, x: truck.x0 - 0.2, y: truck.y0 + 0.5 });
    run(world, 0.2);
    expect([first.state, second.state]).toEqual([DONE, DONE]);
  });

  it('a thing held away from the truck, or lying past the stripes, is not on it', () => {
    const world = open(0);
    const { truck } = world.plan;
    const [first, second] = world.things.filter((it) => !it.heavy);
    Object.assign(world.players.a, { hold: first.n });
    Object.assign(first, { state: HELD, last: 'a' });
    put(world, 'a', truck.x0 - 0.6, truck.y0 + 1.5, Math.PI); // Back turned to the truck
    Object.assign(second, { state: FLOOR, x: truck.x0 - 0.5, y: truck.y0 + 0.5 });
    run(world, 0.2);
    expect([first.state, second.state]).toEqual([HELD, FLOOR]);
  });

  it('walls stop people, and nobody stands in the furniture', () => {
    const world = open(1);
    put(world, 'a', 9.5, 7.5);
    Object.assign(world.players.a, { mx: 1, my: 0 });
    run(world, 2);
    expect(world.players.a.x).toBeLessThan(11 - MOVING.BODY_R + 0.01);
    const fridge = find(world, 'tu-lanh');
    put(world, 'a', fridge.x, fridge.y + 1.4);
    Object.assign(world.players.a, { mx: 0, my: -1 });
    run(world, 1);
    expect(world.players.a.y).toBeGreaterThan(fridge.y + MOVING.PART_R + MOVING.BODY_R - 0.03);
  });

  it('two people carry a fridge much faster than one of them alone', () => {
    const way = (hands) => {
      const world = open(1);
      const fridge = Object.assign(find(world, 'tu-lanh'), { x: 14, y: 9.2 }); // Out in the yard
      put(world, 'a', fridge.x - 1.6, fridge.y);
      put(world, 'b', fridge.x + 1.6, fridge.y);
      for (const it of world.things) if (it !== fridge) it.state = DONE; // A pot in the yard would be the nearer thing to take
      for (const id of hands) expect(takeThing(world, id)).toBe(true);
      expect(fridge.state).toBe(PAIR);
      for (const id of hands) expect(world.players[id].hold).toBe(fridge.n);
      const from = [fridge.x, fridge.y];
      run(world, 0.6, () => hands.forEach((id) => Object.assign(world.players[id], { mx: 0, my: -1 })));
      return Math.hypot(fridge.x - from[0], fridge.y - from[1]);
    };
    expect(way(['a', 'b'])).toBeGreaterThan(way(['a']) * 1.5);
  });

  it('a third pair of hands finds no room on the same thing', () => {
    const world = open(1, ['a', 'b', 'c']);
    const fridge = Object.assign(find(world, 'tu-lanh'), { x: 14.5, y: 9 });
    put(world, 'a', fridge.x - 1.6, fridge.y);
    put(world, 'b', fridge.x + 1.6, fridge.y);
    put(world, 'c', fridge.x, fridge.y + 0.9);
    expect(['a', 'b', 'c'].map((id) => takeThing(world, id))).toEqual([true, true, false]);
  });

  it('heavy things never end up inside a wall, whatever people do', () => {
    let seed = 7;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (const house of [1, 2, 5]) {
      const world = open(house, ['a', 'b'], 3000);
      for (const it of world.things.filter((t) => t.heavy)) {
        if (it.state === DONE) continue;
        const [gx, gy] = [it.x, it.y];
        world.plan.shapes[it.n].grips.some(([x, y]) => {
          put(world, 'a', gx + x, gy + y);
          return takeThing(world, 'a');
        });
        run(world, 12, () => {
          if (rand() < 0.08) Object.assign(world.players.a, { mx: rand() * 2 - 1, my: rand() * 2 - 1 });
          if (it.state === PAIR) expect(fitsAt(world, it.n, it.x, it.y, it.a, 0.14), `${it.n} at ${it.x},${it.y},${it.a}`).toBe(true);
        });
        letGo(world, 'a');
      }
    }
  });

  it.each([[['a'], 'one'], [['a', 'b'], 'two']])('a student room can be emptied on foot by %s', (ids) => {
    const world = open(0, ids, houseSeconds(HOUSES[0], ids.length));
    run(world, 400, () => ids.forEach((id) => porter(world, id)));
    expect(world.done, `${world.loaded}/${world.things.length}`).toBe('clear');
    expect(Object.values(world.score).reduce((a, b) => a + b, 0)).toBe(world.things.length);
  });
});

describe('Throwing', () => {
  const holding = (world, id, thing, x, y, face = 0) => {
    const it = find(world, thing);
    Object.assign(it, { x, y });
    put(world, id, x, y, face);
    Object.assign(world.players[id], { hold: it.n });
    Object.assign(it, { state: HELD, last: id });
    return it;
  };

  it('onto the truck', () => {
    const world = open(0);
    const { truck } = world.plan;
    const it = holding(world, 'a', 'chong-sach', truck.x0 - 3, truck.y0 + 1.5);
    expect(throwThing(world, 'a', 1, 0, 0.6)).toBe(true);
    expect(it.state).toBe(FLYING);
    run(world, 2);
    expect(it.state).toBe(DONE);
    expect(world.score.a).toBe(1);
  });

  it('through a window, but not through a wall', () => {
    const world = open(0);
    const over = holding(world, 'a', 'chong-sach', 8, 5.5);
    throwThing(world, 'a', 1, 0, 0.3);
    run(world, 2);
    expect(over.x).toBeGreaterThan(10);
    const back = holding(world, 'a', 'chan-goi', 8, 7.5);
    throwThing(world, 'a', 1, 0, 0.5);
    run(world, 2);
    expect(back.x).toBeLessThan(9);
  });

  it('to a friend, who catches it unbroken', () => {
    const world = open(0);
    const it = holding(world, 'a', 'noi-com', 11.5, 7);
    put(world, 'b', 15.5, 7.2, Math.PI);
    expect(aimThrow(world, 'a', 1, 0, 0.5).mate).toBe('b');
    throwThing(world, 'a', 1, 0, 0.5);
    const events = run(world, 2);
    expect(events.find((e) => e.k === 'catch')).toMatchObject({ id: 'b', from: 'a' });
    expect(world.players.b.hold).toBe(it.n);
    expect(world.broken).toBe(0);
  });

  it('something fragile onto the floor breaks once and costs no time', () => {
    const world = open(0);
    const before = world.endAt;
    const it = holding(world, 'a', 'noi-com', 11.5, 7);
    throwThing(world, 'a', 1, 0, 0.4);
    run(world, 2);
    expect(it.broken).toBe(true);
    expect(world.broken).toBe(1);
    holding(world, 'a', 'noi-com', 11.5, 7);
    throwThing(world, 'a', 1, 0, 0.4);
    run(world, 2);
    expect(world.broken).toBe(1);
    expect(world.endAt).toBe(before);
    expect(it.state).toBe(FLOOR); // Still has to go onto the truck
  });
});

describe('Smashing, slapping, heaving', () => {
  const windows = HOUSES.map((h, i) => [h.name, i]).filter(([, i]) => planOf(i).glass.length > 0);

  it('all houses but one have windows of glass, the balcony has railings', () => {
    expect(windows.map(([, i]) => i)).toEqual([0, 1, 2, 3, 4, 6, 7, 8]);
    expect(planOf(0).glass).toEqual([[[9, 5], [9, 6]]]);
  });

  it.each(windows)('%s: a slap opens the window for people and for furniture', (_name, house) => {
    const world = open(house);
    const [[c, r]] = world.plan.glass[0];
    for (const it of world.things) it.state = DONE;
    world.loaded = -99;
    // From inside, or from the left where the wall runs away from the camera
    const [dx, dy] = world.plan.map[r][c - 1] === '#' ? [0, -1] : [1, 0];
    put(world, 'a', c + 0.5 - dx * 0.9, r + 0.5 - dy * 0.9, 0);
    for (const kind of ['walk', 'thing']) expect(isSolid(world, c, r, kind)).toBe(true);
    expect(slap(world, 'a', -dx, -dy)).toBe(true); // The other way
    expect(world.glass[0]).toBe(0);
    world.players.a.cool = 0;
    expect(slap(world, 'a', dx, dy)).toBe(true);
    expect(slap(world, 'a', dx, dy)).toBe(false); // Not that fast
    for (const kind of ['walk', 'thing']) expect(isSolid(world, c, r, kind)).toBe(false);
    world.hazards = []; // The dog may not get in the way here
    world.plan = { ...world.plan, house: { ...world.plan.house, hazards: [] } };
    run(world, 1, () => Object.assign(world.players.a, { mx: dx, my: dy }));
    const { a } = world.players;
    expect((a.x - c - 0.5) * dx + (a.y - r - 0.5) * dy).toBeGreaterThan(0.5);
    expect(world.glass[0]).toBe(1);
  });

  it('a throw goes through the glass and smashes it', () => {
    const world = open(0);
    const it = find(world, 'chong-sach');
    put(world, 'a', 8, 5.5);
    world.players.a.hold = it.n;
    Object.assign(it, { state: HELD, last: 'a', x: 8, y: 5.5 });
    throwThing(world, 'a', 1, 0, 0.3);
    expect(run(world, 2).some((e) => e.k === 'glass')).toBe(true);
    expect(it.x).toBeGreaterThan(10);
  });

  const lift = (ids, x = 14, y = 9.2) => {
    const world = open(1, ids);
    const fridge = Object.assign(find(world, 'tu-lanh'), { x, y });
    for (const it of world.things) if (it !== fridge) it.state = DONE;
    world.loaded = -99;
    ids.slice(0, 2).forEach((id, i) => {
      put(world, id, x + (i ? 1.6 : -1.6), y);
      expect(takeThing(world, id)).toBe(true);
    });
    return { world, fridge };
  };

  it('furniture pushed against a window breaks it', () => {
    const world = open(1);
    const fridge = Object.assign(find(world, 'tu-lanh'), { x: 9.5, y: 7 });
    for (const it of world.things) if (it !== fridge) it.state = DONE;
    world.loaded = -99;
    put(world, 'a', 8, 7);
    expect(takeThing(world, 'a')).toBe(true);
    run(world, 3, () => Object.assign(world.players.a, { mx: 1, my: 0 }));
    expect(world.glass[0]).toBe(1);
    expect(fridge.x).toBeGreaterThan(10.7);
  });

  it('a heave needs both, then it flies and both get the point', () => {
    const { world, fridge } = lift(['a', 'b'], 14, 8.6);
    setHeave(world, 'a', true);
    run(world, 1.5);
    expect(fridge.state).toBe(PAIR);
    setHeave(world, 'b', true);
    const events = run(world, 2); // No stick: towards the truck
    expect(events.find((e) => e.k === 'heave')).toMatchObject({ n: fridge.n, ids: ['a', 'b'] });
    expect(fridge.state).toBe(DONE);
    expect(world.score).toEqual({ a: 1, b: 1 });
  });

  it('somebody who plays alone heaves alone, one of two does not', () => {
    const { world, fridge } = lift(['a']);
    setHeave(world, 'a', true);
    expect(run(world, 2).some((e) => e.k === 'heave')).toBe(true);
    expect(fridge.state).not.toBe(PAIR);
  });

  it('heavy things land clear of walls and furniture wherever they are thrown', () => {
    let seed = 11;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    let flights = 0;
    for (let house = 1; house < HOUSES.length; house++) {
      for (let round = 0; round < 12; round++) {
        const world = open(house, ['a'], 3000);
        for (const it of world.things.filter((t) => t.heavy)) {
          const at = [it.x, it.y];
          world.plan.shapes[it.n].grips.some(([x, y]) => {
            put(world, 'a', at[0] + x, at[1] + y);
            return takeThing(world, 'a') && world.players.a.hold === it.n;
          });
          if (it.state !== PAIR) continue;
          const angle = rand() * Math.PI * 2;
          Object.assign(world.players.a, { mx: Math.cos(angle), my: Math.sin(angle) });
          setHeave(world, 'a', true);
          run(world, 2.5);
          if (it.state === DONE) continue;
          letGo(world, 'a');
          flights += 1;
          expect(it.state).toBe(FLOOR);
          expect(fitsAt(world, it.n, it.x, it.y, it.a, 0.15), `house ${house}, ${it.n} at ${it.x},${it.y},${it.a}`).toBe(true);
          const { a } = world.players;
          expect(isSolid(world, Math.floor(a.x), Math.floor(a.y), 'walk')).toBe(false);
        }
      }
    }
    expect(flights).toBeGreaterThan(80);
  });

  it('whoever stands where the fridge comes down is dizzy beside it', () => {
    const { world, fridge } = lift(['a', 'b', 'c'], 14, 9.4);
    const { a, b } = world.players;
    Object.assign(a, { mx: 1, heave: 1 });
    Object.assign(b, { mx: 1, heave: 1 });
    put(world, 'c', 17.4, 9.4);
    const events = run(world, 1.4);
    expect(events.filter((e) => e.k === 'flat')).toEqual([{ k: 'flat', id: 'c', n: fridge.n }]); // Not the two who threw it
    for (const [x, y] of world.plan.shapes[fridge.n].parts) expect(Math.hypot(fridge.x + x - world.players.c.x, fridge.y + y - world.players.c.y)).toBeGreaterThan(0.5);
  });

  it('a slap pushes a friend away, sends the cat home and kicks a small thing without breaking it', () => {
    const world = open(0);
    put(world, 'a', 14, 8.5);
    put(world, 'b', 14.8, 8.5);
    slap(world, 'a', 1, 0);
    const events = run(world, 0.5);
    expect(events.find((e) => e.k === 'slapped')).toMatchObject({ id: 'a', to: 'b' });
    expect(world.players.b.x).toBeGreaterThan(15);

    Object.assign(world.hazards[0], { mode: 2, d: 3, dir: 1, x: 14.5, y: 6.6 });
    put(world, 'a', 13.6, 6.9);
    world.players.a.cool = 0;
    slap(world, 'a', 1, 0);
    expect(world.hazards[0].dir).toBe(-1);
    run(world, 2);
    expect(world.hazards[0]).toMatchObject({ mode: 0, dir: 1 });

    const pot = Object.assign(find(world, 'noi-com'), { x: 12, y: 8 });
    put(world, 'a', 11.4, 8);
    world.players.a.cool = 0;
    slap(world, 'a', 1, 0);
    run(world, 1);
    expect(pot.x).toBeGreaterThan(12.6);
    expect(pot).toMatchObject({ state: FLOOR, broken: false, vx: 0 });
  });
});

describe('One-way doors', () => {
  const flaps = HOUSES.flatMap((h, i) => (h.oneWay || []).map((_, n) => [h.name, n, i]));

  it.each(flaps)('%s, door %i: out is easy, in is not, on foot and with furniture', (_name, n, house) => {
    const { cells, dir: [dx, dy] } = HOUSES[house].oneWay[n];
    const mid = [(cells[0][0] + cells.at(-1)[0] + 1) / 2, (cells[0][1] + cells.at(-1)[1] + 1) / 2];
    const depth = ({ x, y }) => (x - mid[0]) * dx + (y - mid[1]) * dy; // Behind the door above 0
    const fresh = () => {
      const world = open(house, ['a']);
      // The truck of the grocery stands so close that whatever is put before the door is on it at once
      world.plan = { ...world.plan, truck: { x0: 50, y0: 50, x1: 54, y1: 53 }, house: { ...world.plan.house, hazards: [] } };
      world.hazards = [];
      for (const it of world.things) Object.assign(it, { state: DONE });
      world.loaded = -99;
      return world;
    };
    for (const way of [1, -1]) {
      const world = fresh();
      put(world, 'a', mid[0] - dx * way * 1.6, mid[1] - dy * way * 1.6);
      run(world, 1.5, () => Object.assign(world.players.a, { mx: dx * way, my: dy * way }));
      expect(depth(world.players.a)).toBeGreaterThan(way > 0 ? 1 : 0.7);

      const other = fresh();
      const it = other.things.find((t) => t.heavy && other.plan.shapes[t.n].parts.length === 2) || other.things.find((t) => t.heavy);
      Object.assign(it, { state: FLOOR, x: mid[0] - dx * way * 2, y: mid[1] - dy * way * 2, a: dx ? 0 : Math.PI / 2 });
      const { grips } = other.plan.shapes[it.n];
      expect(grips.some(([x, y]) => {
        put(other, 'a', it.x + (dx ? x : -y), it.y + (dx ? y : x));
        return takeThing(other, 'a');
      })).toBe(true);
      run(other, 3, () => Object.assign(other.players.a, { mx: dx * way, my: dy * way }));
      expect(depth(it)).toBeGreaterThan(0.8);
    }
  });

  it('nobody can stand still in one, and leaning against it is no trembling', () => {
    const world = open(6, ['a']);
    put(world, 'a', 8.5, 4);
    run(world, 2);
    expect(world.players.a.x).toBeLessThan(7.75);
    const seen = [];
    run(world, 2, () => {
      Object.assign(world.players.a, { mx: 1, my: 0 });
      seen.push(world.players.a.x);
    });
    const rest = seen.slice(30);
    expect(Math.max(...rest) - Math.min(...rest)).toBeLessThan(0.05);
  });

  it('a throw flies through against the arrow', () => {
    const world = open(6, ['a']);
    const it = find(world, 'thung-mi');
    for (const o of world.things) if (o !== it) o.state = DONE;
    world.loaded = -99;
    put(world, 'a', 7, 4);
    world.players.a.hold = it.n;
    Object.assign(it, { state: HELD, last: 'a', x: 7, y: 4 });
    throwThing(world, 'a', 1, 0, 0.8);
    world.players.a.x = 1; // Not in the way of the truck's help
    run(world, 2);
    expect(it.x).toBeGreaterThan(9);
  });
});

describe('Secret goals', () => {
  /** Everything goes onto the truck by itself, in this order. */
  const loadAll = (world, order, how = {}) => {
    const { truck } = world.plan;
    const events = [];
    world.t = 1;
    for (const id of order) {
      const it = find(world, id);
      if (how[id] === 'fly') Object.assign(it, { state: FLYING, x: truck.x0 + 1, y: truck.y0 + 1, z: 1, vx: 0, vy: 0, vz: 0, age: 1, touched: true, last: 'a' });
      else Object.assign(it, { state: FLOOR, x: truck.x0 + 1, y: truck.y0 + 1, last: 'a' });
      events.push(...run(world, 0.05));
    }
    return events;
  };
  const ids = (house) => HOUSES[house].things.map((t) => t.id);

  it('the last thing onto the truck counts only when the house is empty', () => {
    const world = open(0);
    const rest = ids(0).filter((id) => id !== 'chan-goi');
    expect(loadAll(world, rest).some((e) => e.k === 'goal')).toBe(false);
    expect(loadAll(world, ['chan-goi']).filter((e) => e.k === 'goal')).toEqual([{ k: 'goal', g: 0 }]);
    expect(world.goals).toEqual([1, 0]);
  });

  it('the first one, windows, throws and whom nobody ran into', () => {
    const water = open(4);
    expect(loadAll(water, ['tivi']).filter((e) => e.k === 'goal')).toEqual([{ k: 'goal', g: 0 }]);
    water.glass[0] = 1;
    expect(run(water, 0.1).filter((e) => e.k === 'goal')).toEqual([{ k: 'goal', g: 1 }]);
    expect(run(water, 0.1).some((e) => e.k === 'goal')).toBe(false); // Told once

    const cafe = open(3);
    const light = HOUSES[3].things.filter((t) => !t.heavy).map((t) => t.id);
    const thrown = Object.fromEntries(light.slice(0, 5).map((id) => [id, 'fly']));
    loadAll(cafe, light.slice(0, 4), thrown);
    expect(cafe.goals).toEqual([0, 0]);
    loadAll(cafe, light.slice(4, 5), thrown);
    expect(cafe.goals).toEqual([1, 0]);
    cafe.tally.hits = 1;
    loadAll(cafe, ids(3).filter((id) => !light.slice(0, 5).includes(id)));
    expect(cafe.done).toBe('clear');
    expect(cafe.goals).toEqual([1, 0]);
  });

  it('two heavy things thrown, and the glass left alone', () => {
    const world = open(1);
    loadAll(world, ids(1), { giuong: 'fly', 'tu-lanh': 'fly' });
    expect(world.goals).toEqual([1, 1]);
    const other = open(1);
    other.glass[0] = 1;
    loadAll(other, ids(1), { giuong: 'fly' });
    expect(other.goals).toEqual([0, 0]);
  });

  it('chasing the guard and dropping the statue of the boss', () => {
    const flat = open(5);
    for (let i = 0; i < 2; i++) {
      put(flat, 'a', flat.hazards[0].x + 0.6, flat.hazards[0].y, Math.PI);
      Object.assign(flat.players.a, { cool: 0, safe: 9 });
      slap(flat, 'a', -1, 0);
      run(flat, 0.1);
    }
    expect(flat.goals[1]).toBe(1);
    const villa = open(8);
    const statue = find(villa, 'tuong-sep');
    put(villa, 'a', 12, 7);
    villa.players.a.hold = statue.n;
    Object.assign(statue, { state: HELD, last: 'a', x: 12, y: 7 });
    throwThing(villa, 'a', 0, 1, 0);
    expect(run(villa, 2).filter((e) => e.k === 'goal')).toEqual([{ k: 'goal', g: 0 }]);
  });
});

describe('What gets in the way', () => {
  it('the cat knocks a thing out of the hands and gives a moment of peace afterwards', () => {
    const world = open(0);
    const it = find(world, 'chong-sach');
    put(world, 'a', 14, 6.6);
    Object.assign(world.players.a, { hold: it.n });
    Object.assign(it, { state: HELD, last: 'a' });
    const events = run(world, 25);
    expect(events.filter((e) => e.k === 'hit').map((e) => e.id)).toEqual(['a']);
    expect(world.players.a.hold).toBe(-1);
    expect([FLOOR, DONE]).toContain(it.state);
  });

  it('a door the wind has shut opens when somebody leans on it', () => {
    const world = open(2);
    Object.assign(world.players.b, { x: 14, y: 6 });
    put(world, 'a', 7.5, 6.5);
    run(world, 19);
    expect(world.doors[0].shut).toBe(true);
    put(world, 'a', 6.6, 3);
    for (const it of world.things) if (it.heavy) it.state = DONE; // The sofa stands there
    run(world, 1, () => Object.assign(world.players.a, { mx: -1, my: 0 }));
    expect(world.doors[0].shut).toBe(false);
    expect(world.players.a.x).toBeLessThan(6);
  });

  it.each(HOUSES.map((h, i) => [h.name, i]))('%s runs to the end of its time without a hitch', (_, i) => {
    const world = open(i, ['a', 'b', 'c', 'd'], 90);
    const seen = run(world, 120, () => {
      for (const p of Object.values(world.players)) {
        for (const v of [p.x, p.y, p.vx, p.vy]) expect(Number.isFinite(v)).toBe(true);
        expect(p.x > 0 && p.x < world.plan.w && p.y > 0 && p.y < world.plan.h).toBe(true);
      }
    });
    expect(world.done).toBe('timeout');
    if (world.plan.house.hazards.some((h) => h.kind === 'runner' || h.kind === 'push')) expect(seen.some((e) => e.k === 'run')).toBe(true);
  });

  it('whoever leaves lets go, and the others get more time', () => {
    const world = open(1);
    const fridge = find(world, 'tu-lanh');
    put(world, 'a', fridge.x, fridge.y + 1);
    expect(takeThing(world, 'a')).toBe(true);
    const { endAt } = world;
    removeMover(world, 'a', 10_000);
    expect(fridge.state).toBe(FLOOR);
    expect(world.alone).toBe(true);
    expect(world.endAt).toBeGreaterThan(endAt);
  });

  it('stars: done, fast, nothing broken', () => {
    const world = open(0, ['a'], 100);
    expect(starsOf(world, 0)).toBe(0);
    world.done = 'clear';
    expect(starsOf(world, 70_000)).toBe(3);
    expect(starsOf(world, 90_000)).toBe(2);
    world.broken = 1;
    expect(starsOf(world, 90_000)).toBe(1);
  });
});

describe('On the wire', () => {
  it('a page that only gets the changes knows the same house', () => {
    const world = open(1);
    packMoving(world); // What everybody has seen
    const page = openMoving(1, JSON.parse(JSON.stringify(packMoving(world, true))));
    let now = 0;
    for (let i = 0; i < 900; i++) {
      now += 1000 / 30;
      ['a', 'b'].forEach((id) => porter(world, id));
      stepMoving(world, now, DT);
      readMoving(page, JSON.parse(JSON.stringify(packMoving(world))));
    }
    expect(world.loaded).toBeGreaterThan(0);
    for (const it of world.things) {
      expect(page.things[it.n].state, `thing ${it.n}`).toBe(it.state);
      if (it.state === HELD) continue; // It is wherever its carrier is
      expect(page.things[it.n].x).toBeCloseTo(it.x, 2);
      expect(page.things[it.n].y).toBeCloseTo(it.y, 2);
    }
  });

  it('my own steps show at once and need no correction while the line is steady', () => {
    const world = open(0, ['me']);
    put(world, 'me', 12, 7);
    packMoving(world);
    const page = new MovingPredictor('me');
    page.reset(0, packMoving(world, true));
    const LAG = 4; // Ticks for one way
    const up = [];
    const down = [];
    let worst = 0;
    for (let i = 0; i < 150; i++) {
      const now = i * (1000 / 30);
      const mx = i < 60 ? 0.8 : i < 100 ? 0 : -0.6;
      up.push({ at: i + LAG, mx });
      const input = up.filter((u) => u.at <= i).at(-1);
      if (input) Object.assign(world.players.me, { mx: input.mx, my: 0 });
      stepMoving(world, now, DT);
      down.push({ at: i + LAG, packet: packMoving(world) });
      page.step(now, DT, mx, 0);
      const before = page.view().players.me;
      for (const d of down.filter((o) => o.at === i)) page.onServerState(d.packet, now, LAG * 2 * (1000 / 30));
      const p = page.me;
      if (i > 20) worst = Math.max(worst, Math.hypot(before.x - p.x, before.y - p.y));
    }
    expect(worst).toBeLessThan(0.35);
  });

  it('checks what comes from a page', () => {
    expect(validateMovingInput({ mx: 5, my: 0, seq: 3 })).toMatchObject({ ok: true, seq: 3 });
    expect(Math.hypot(validateMovingInput({ mx: 5, my: 5, seq: 3 }).mx, validateMovingInput({ mx: 5, my: 5, seq: 3 }).my)).toBeLessThanOrEqual(1.0001);
    expect(validateMovingInput({ mx: 1, my: 0 }).ok).toBe(false);
    expect(validateMovingAct({ a: 'take' }).ok).toBe(true);
    expect(validateMovingAct({ a: 'heave', on: 'yes' })).toEqual({ ok: true, a: 'heave', on: false });
    const blow = validateMovingAct({ a: 'slap', dx: NaN, dy: 'x' });
    expect(blow.ok && Number.isFinite(blow.dx) && Number.isFinite(blow.dy)).toBe(true);
    expect(validateMovingAct({ a: 'throw', dx: 1, dy: 0, p: 9 })).toMatchObject({ ok: true, p: 1 });
    for (const bad of [null, {}, { a: 'fly' }, { a: 'throw', dx: 1, dy: 0 }, { a: 'throw', dx: 1, dy: 0, p: NaN }]) expect(validateMovingAct(bad).ok).toBe(false);
    const clean = sanitizeSettings(TYPE, { start: 99, houses: 4, pace: 'constructor', tries: 50 });
    expect(clean).toEqual(DEFAULT_SETTINGS.moving_house);
    expect(sanitizeSettings(TYPE, { start: 4, houses: HOUSE_COUNTS.at(-1), pace: 'easy' })).toEqual({ start: 4, houses: HOUSES.length, pace: 'easy' });
  });

  it('has two lines of rules', () => {
    expect(GAME_META[TYPE].getRules({ houses: 1 })).toHaveLength(2);
    expect(GAME_META[TYPE].getRules()).toHaveLength(2);
  });
});

describe('In a room', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['Date'] }));
  afterEach(() => vi.useRealTimers());

  async function start(names = ['a', 'b'], settings = { houses: 3 }) {
    const env = createRoom();
    const people = {};
    for (const [i, name] of names.entries()) people[name] = await env.connect(name, i ? EVENTS.JOIN_ROOM : EVENTS.CREATE_ROOM, { playerName: name.toUpperCase() });
    const [host, ...rest] = Object.values(people);
    await host.emit(EVENTS.SELECT_GAME, { gameType: TYPE });
    await host.emit(EVENTS.UPDATE_SETTINGS, { gameType: TYPE, settings });
    for (const p of rest) await p.emit(EVENTS.PLAYER_READY);
    await host.emit(EVENTS.PLAYER_READY);
    await env.advance(2_500);
    const tick = async (ms = 33) => {
      vi.setSystemTime(Date.now() + ms);
      await env.room.tick?.();
    };
    return { ...env, ...people, people, tick };
  }
  const empty = async (env) => {
    const { world } = env.room.movingRuntime;
    vi.setSystemTime(Math.max(Date.now(), world.fightAt + 1000));
    for (const it of world.things.slice(1)) {
      it.state = DONE;
      world.loaded += 1;
    }
    Object.assign(world.things[0], { x: world.plan.truck.x0 + 1, y: world.plan.truck.y0 + 1, last: 'a' });
    await env.tick();
  };

  it('goes from house to house and ends with all stars', async () => {
    const env = await start();
    expect(env.a.last(EVENTS.MOVING_STAGE_STARTED)).toMatchObject({ house: 0, stage: 0, stages: 3, tries: 3 });
    for (let i = 0; i < 3; i++) {
      await empty(env);
      if (i === 2) break;
      expect(env.b.last(EVENTS.MOVING_STAGE_END)).toMatchObject({ clear: true, stars: 3 });
      expect(env.b.last(EVENTS.MOVING_STAGE_END).goals).toHaveLength(GOALS_PER_HOUSE);
      await env.advance(MOVING.PAUSE_MS + 50);
      expect(env.b.last(EVENTS.MOVING_STAGE_STARTED)).toMatchObject({ house: i + 1, stage: i + 1 });
    }
    const over = env.b.last(EVENTS.MOVING_GAME_OVER);
    expect(over).toMatchObject({ winnerId: null, scores: { a: 3, b: 0 }, stats: { won: true, coop: true, stars: [3, 3, 3] } });
    expect(env.room.loadRoom().status).toBe('finished');
    // Cleared at once by hand: no glass smashed in house 2, nobody hit in house 3
    expect(over.stats.goals).toBeGreaterThanOrEqual(2);
    expect(over.stats.lastGoals).toHaveLength(GOALS_PER_HOUSE);
    expect(buildResultModal({ ...over, gameType: TYPE, myId: 'b' }).coop).toBe(true); // No row of zeros under "Tỉ số phiên"
    expect(buildResultModal({ ...over, gameType: TYPE, myId: 'b' }).detail).toContain(`${over.stats.goals}/6 nhiệm vụ mật`);
    expect(buildResultModal({ ...over, gameType: TYPE, myId: 'b' })).toMatchObject({ type: 'win' });
  });

  it('a lost house costs a try and comes again; without tries it is over', async () => {
    const env = await start();
    for (let left = 2; left >= 0; left--) {
      vi.setSystemTime(env.room.movingRuntime.world.endAt + 10);
      await env.tick();
      if (left === 0) break;
      expect(env.a.last(EVENTS.MOVING_STAGE_END)).toMatchObject({ clear: false, tries: left });
      await env.advance(MOVING.PAUSE_MS + 50);
      expect(env.a.last(EVENTS.MOVING_STAGE_STARTED)).toMatchObject({ house: 0, tries: left });
    }
    const over = env.a.last(EVENTS.MOVING_GAME_OVER);
    expect(over.stats).toMatchObject({ won: false, stage: 1 });
    expect(buildResultModal({ ...over, gameType: TYPE, myId: 'a' })).toMatchObject({ type: 'lose' });
  });

  const loadOne = async (env) => {
    const { world } = env.room.movingRuntime;
    vi.setSystemTime(Math.max(Date.now(), world.fightAt + 1000));
    Object.assign(world.things[0], { x: world.plan.truck.x0 + 1, y: world.plan.truck.y0 + 1, last: 'a' });
    await env.tick();
  };

  it('the things of a house that ends the evening count, those of a house started again do not', async () => {
    const env = await start();
    for (let left = 2; left >= 0; left--) {
      await loadOne(env);
      vi.setSystemTime(env.room.movingRuntime.world.endAt + 10);
      await env.tick();
      if (left === 0) break;
      expect(env.a.last(EVENTS.MOVING_STAGE_END).scores).toEqual({ a: 0, b: 0 });
      await env.advance(MOVING.PAUSE_MS + 50);
    }
    expect(env.a.last(EVENTS.MOVING_GAME_OVER).scores).toEqual({ a: 1, b: 0 });
  });

  it('when everybody gives up, what is on the truck counts', async () => {
    const env = await start();
    await loadOne(env);
    await env.b.emit(EVENTS.FORFEIT_GAME);
    await env.a.emit(EVENTS.FORFEIT_GAME);
    expect(env.a.last(EVENTS.MOVING_GAME_OVER).scores).toEqual({ a: 1, b: 0 });
  });

  it('coming back shows the house as it is, also between two houses', async () => {
    const env = await start();
    await env.b.drop();
    await empty(env);
    const { sessionToken } = env.b.last(EVENTS.ROOM_READY);
    const back = await env.connect('b', EVENTS.RESUME_ROOM, { sessionToken });
    const snap = back.last(EVENTS.ROOM_STATE_SYNC);
    const state = gameReducer(createInitialState(), { type: 'ROOM_STATE_SYNC', payload: snap, myId: 'b' });
    expect(state.moving).toMatchObject({ house: 0, stage: 0, phase: 'stage_end' });
    await env.advance(MOVING.PAUSE_MS + 50);
    expect(back.last(EVENTS.MOVING_STAGE_STARTED).world.p.b).toBeDefined();
  });

  it('starts the house again when the server lost its memory', async () => {
    const env = await start();
    env.room.movingRuntime = null;
    await env.a.emit(EVENTS.MOVING_INPUT, { mx: 1, my: 0, seq: 1 });
    expect(env.room.movingRuntime).not.toBeNull();
    expect(env.a.log.filter((m) => m.event === EVENTS.MOVING_STAGE_STARTED)).toHaveLength(2);
  });

  it('one of three gives up and the others go on; the last two end it', async () => {
    const env = await start(['a', 'b', 'c']);
    await env.c.emit(EVENTS.FORFEIT_GAME);
    expect(env.a.last(EVENTS.MOVING_QUIT)).toMatchObject({ quit: { c: true } });
    expect(env.room.loadRoom().status).toBe('playing');
    expect(Object.keys(env.room.movingRuntime.world.players)).toEqual(['a', 'b']);
    await env.b.emit(EVENTS.FORFEIT_GAME);
    await env.a.emit(EVENTS.FORFEIT_GAME);
    expect(env.a.last(EVENTS.MOVING_GAME_OVER).stats.won).toBe(false);
  });
});
