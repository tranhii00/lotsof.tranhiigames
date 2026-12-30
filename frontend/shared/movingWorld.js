// Rules and movement of "Chuyển Nhà Náo Loạn". The server runs all of it; the page runs the same movement ahead of the server
// for as long as a message takes (stepAhead): there nothing is picked up, broken, delivered or decided.
import { checkGoals, countForGoals, newTally } from './movingGoals.js';
import { HOUSES } from './movingHouses.js';

export const MOVING = {
  TICK_MS: 33,
  READY_MS: 3_200,
  PAUSE_MS: 7_500, // Between two houses, to read the stars and the secret goals
  TRIES: 3, // Houses that may be lost before the evening is over
  BODY_R: 0.31,
  SPEED: 4.3,
  CARRY_SPEED: 3.9,
  PAIR_SPEED: 3.1,
  ALONE_SPEED: 1.5, // One of several people drags something heavy
  SOLO_SPEED: 2.9, // The same for somebody who plays alone
  WATER: 0.55,
  GRIP: 15, // How fast a body follows the stick, 1/s
  SLIP: 2.4, // The same on spilled coffee
  REACH: 1.22, // From the middle of my body to the middle of a cell of the thing
  STRIPE: 0.3, // The hazard stripes painted round the truck count as the truck, for small things
  PART_R: 0.4, // Heavy things are made of circles, one a cell, so they slide around door frames
  LIGHT_R: 0.27,
  THROW_NEAR: 1.6,
  THROW_FAR: 6.4,
  CHARGE_MS: 700,
  FLY_SPEED: 8.5,
  GRAVITY: 14,
  HAND_Z: 0.75,
  CATCH_R: 0.8,
  HEAVE_S: 0.6, // How long everybody on something heavy holds the button before it flies
  HEAVE_FAR: 3.4,
  HEAVE_ALONE: 2.7, // Somebody who plays alone
  BOUNCE: 0.32, // Of the speed downwards that comes back up
  SLIDE: 5, // How fast a small thing on the floor slows down, 1/s
  SLAP_S: 0.4, // From one slap to the next
  RAM_S: 0.25, // Of pushing furniture against a window
  FLAP: 3, // A one-way door shoves whatever is in it on, in cells per second
  FLAP_OUT: 0.36, // How far beyond its cells it still does
  STUN_S: 0.9,
  SAFE_S: 2.6,
  FAST_SHARE: 0.25, // Time left for the second star
};

export const FLOOR = 0;
export const HELD = 1;
export const PAIR = 2;
export const FLYING = 3;
export const DONE = 4;

const WAIT = 0;
const WARN = 1;
const RUN = 2;

export const PACES = { easy: 1.3, normal: 1, hard: 0.85 };
const BY_PEOPLE = { 1: 1.45, 2: 1, 3: 0.88, 4: 0.78 };

/** Seconds for a house. The numbers in movingHouses.js are for two people. */
export const houseSeconds = (house, people, pace = 'normal') =>
  Math.round((house.seconds * (BY_PEOPLE[Math.min(4, Math.max(1, people))] || 1) * (PACES[pace] || 1)) / 5) * 5;

const turn = (x, y, a) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];
const angleBetween = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const round = (v) => Math.round(v * 1000) / 1000;

// ── Houses and shapes, worked out once ──────────────────────────

const plans = new Map();

/** Where the circles of a thing lie, and where people can hold it, seen from its middle. */
export function shapeOf(thing) {
  const { cells } = thing;
  const cx = cells.reduce((s, c) => s + c[0] + 0.5, 0) / cells.length;
  const cy = cells.reduce((s, c) => s + c[1] + 0.5, 0) / cells.length;
  const parts = cells.map(([x, y]) => [(x + 0.5 - cx) * 0.94, (y + 0.5 - cy) * 0.94]);
  const taken = new Set(cells.map((c) => c.join()));
  const grips = [];
  for (const [x, y] of cells) {
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      if (!taken.has([x + dx, y + dy].join())) grips.push([x + 0.5 - cx + dx * 0.78, y + 0.5 - cy + dy * 0.78]);
    }
  }
  return { cx, cy, parts, grips, inertia: parts.reduce((s, [x, y]) => s + x * x + y * y, 0) / parts.length + 0.2 };
}

export function planOf(index) {
  if (!plans.has(index)) {
    const house = HOUSES[index];
    const { map } = house;
    const plan = { house, map, w: map[0].length, h: map.length, starts: [], truck: { x0: 99, y0: 99, x1: 0, y1: 0 }, doorAt: new Map(), glass: [], glassAt: new Map(), shapes: house.things.map(shapeOf) };
    map.forEach((row, r) => {
      [...row].forEach((ch, c) => {
        if (ch === 'P') plan.starts.push([c + 0.5, r + 0.5]);
        // Low walls are windows, side by side one big one. Only the railings with washing over them are not made of glass
        if (ch === 'W' && !(house.cloth || []).some(([row]) => row === r)) {
          const g = plan.glassAt.get(r * plan.w + c - 1) ?? plan.glassAt.get((r - 1) * plan.w + c) ?? plan.glass.push([]) - 1;
          plan.glass[g].push([c, r]);
          plan.glassAt.set(r * plan.w + c, g);
        }
        if (ch !== 'T') return;
        plan.truck = { x0: Math.min(plan.truck.x0, c), y0: Math.min(plan.truck.y0, r), x1: Math.max(plan.truck.x1, c + 1), y1: Math.max(plan.truck.y1, r + 1) };
      });
    });
    (house.doors || []).forEach((door, n) => door.cells.forEach(([c, r]) => plan.doorAt.set(r * plan.w + c, n)));
    // One-way doors: from the inner edge of the cells to a bit beyond the outer one
    plan.flaps = (house.oneWay || []).map(({ cells, dir: [dx, dy] }) => {
      const xs = cells.map(([c]) => c);
      const ys = cells.map(([, r]) => r);
      const over = MOVING.FLAP_OUT;
      return {
        dx,
        dy,
        x0: Math.min(...xs) - (dx < 0 ? over : 0),
        x1: Math.max(...xs) + 1 + (dx > 0 ? over : 0),
        y0: Math.min(...ys) - (dy < 0 ? over : 0),
        y1: Math.max(...ys) + 1 + (dy > 0 ? over : 0),
      };
    });
    // Paths of whatever runs around, with the way to every corner
    plan.paths = (house.hazards || []).map((hz) => {
      if (!hz.path) return null;
      const legs = [];
      let long = 0;
      for (let i = 1; i < hz.path.length; i++) {
        const [ax, ay] = hz.path[i - 1];
        const [bx, by] = hz.path[i];
        const len = Math.hypot(bx - ax, by - ay);
        legs.push({ ax, ay, dx: (bx - ax) / len, dy: (by - ay) / len, len, from: long });
        long += len;
      }
      return { legs, long };
    });
    plans.set(index, plan);
  }
  return plans.get(index);
}

function alongPath({ legs, long }, d, dir) {
  const at = clamp(d, 0, long);
  const leg = legs.find((l) => at <= l.from + l.len) || legs.at(-1);
  const k = at - leg.from;
  return { x: leg.ax + leg.dx * k, y: leg.ay + leg.dy * k, h: Math.atan2(leg.dy * dir, leg.dx * dir) };
}

export const cellAt = (plan, x, y) => plan.map[Math.floor(y)]?.[Math.floor(x)] ?? '#';

/** kind: 'walk' (people), 'thing' (carried or lying) or 'fly' (thrown). */
export function isSolid(world, c, r, kind) {
  const { plan } = world;
  const ch = plan.map[r]?.[c] ?? '#';
  if (ch === '#') return true;
  if (ch === 'W') return kind !== 'fly' && !world.glass[plan.glassAt.get(r * plan.w + c)]; // A smashed window is a way through
  if (ch === 'T') return kind === 'walk';
  if (ch !== '+') return false;
  const door = plan.doorAt.get(r * plan.w + c);
  return door !== undefined && world.doors[door].shut;
}

/** How far a circle must move to get out of the wall it is deepest in, or null. */
function pushOut(world, x, y, radius, kind) {
  let best = null;
  for (let r = Math.floor(y - radius); r <= Math.floor(y + radius); r++) {
    for (let c = Math.floor(x - radius); c <= Math.floor(x + radius); c++) {
      if (!isSolid(world, c, r, kind)) continue;
      const nx = clamp(x, c, c + 1);
      const ny = clamp(y, r, r + 1);
      const d = Math.hypot(x - nx, y - ny);
      let push;
      if (d > 1e-6) {
        if (d >= radius) continue;
        push = [((x - nx) / d) * (radius - d), ((y - ny) / d) * (radius - d)];
      } else {
        // The middle is inside, for instance of a door that has just shut: out by the nearest open side
        const sides = [
          [c - x - radius, 0, c - 1, r],
          [c + 1 - x + radius, 0, c + 1, r],
          [0, r - y - radius, c, r - 1],
          [0, r + 1 - y + radius, c, r + 1],
        ];
        const open = sides.filter((s) => !isSolid(world, s[2], s[3], kind));
        const way = (open.length ? open : sides).sort((a, b) => Math.abs(a[0] + a[1]) - Math.abs(b[0] + b[1]))[0];
        push = [way[0], way[1]];
      }
      const depth = Math.hypot(...push);
      if (!best || depth > best.depth) best = { x: push[0], y: push[1], depth };
    }
  }
  return best;
}

function settle(world, body, radius, kind) {
  for (let i = 0; i < 4; i++) {
    const push = pushOut(world, body.x, body.y, radius, kind);
    if (!push) return;
    body.x += push.x;
    body.y += push.y;
  }
}

const toTruck = ({ truck }, x, y) => Math.hypot(x - clamp(x, truck.x0, truck.x1), y - clamp(y, truck.y0, truck.y1));

// ── A house in progress ─────────────────────────────────────────

export function createMovingWorld({ house, ids, seconds, fightAt }) {
  const plan = planOf(house);
  return {
    index: house,
    plan,
    fightAt,
    endAt: fightAt + seconds * 1000,
    limitMs: seconds * 1000,
    t: 0, // Seconds since the start
    done: null, // 'clear' | 'timeout'
    alone: ids.length === 1,
    players: Object.fromEntries(
      ids.map((id, i) => {
        const [x, y] = plan.starts[i % plan.starts.length];
        return [id, { x, y, vx: 0, vy: 0, mx: 0, my: 0, face: -Math.PI / 2, hold: -1, grip: -1, stun: 0, safe: 0, cool: 0, numb: 0, heave: 0, seq: 0 }];
      })
    ),
    things: plan.house.things.map((thing, n) => ({
      n,
      heavy: thing.heavy,
      state: FLOOR,
      x: thing.x + plan.shapes[n].cx,
      y: thing.y + plan.shapes[n].cy,
      a: 0,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      spin: 0,
      broken: false,
      soft: false,
      last: null, // Who touched it last
      team: null, // Who heaved it, two people at most
      spot: -1, // Its place in the truck: how many were there before it
    })),
    doors: (plan.house.doors || []).map((d) => ({ shut: false, at: d.first, push: 0 })),
    hazards: (plan.house.hazards || []).map((hz, i) => {
      const at = plan.paths[i] ? alongPath(plan.paths[i], 0, 1) : { x: 0, y: 0, h: 0 };
      return { mode: hz.kind === 'patrol' ? RUN : WAIT, at: hz.first ?? 0, d: 0, dir: 1, rest: 0, ...at };
    }),
    glass: plan.glass.map(() => 0), // 1: smashed
    ram: plan.glass.map(() => 0), // How long furniture has been pushed against it
    tally: newTally(), // For the secret goals; only the server keeps it
    goals: plan.house.goals.map(() => 0),
    loaded: 0,
    broken: 0,
    score: Object.fromEntries(ids.map((id) => [id, 0])),
    events: [],
    sent: [], // What the pages know of every thing, see packMoving()
  };
}

const crewOf = (world, n) => Object.keys(world.players).filter((id) => world.players[id].hold === n);
const partsOf = (world, it) => world.plan.shapes[it.n].parts.map(([x, y]) => turn(x, y, it.a)).map(([x, y]) => [it.x + x, it.y + y]);
export function gripAt(world, it, grip) {
  const [x, y] = turn(...world.plan.shapes[it.n].grips[grip], it.a);
  return { x: it.x + x, y: it.y + y, face: Math.atan2(-y, -x) };
}

const thingOf = (world, n) => world.plan.house.things[n];
export const isFragile = (world, it) => thingOf(world, it.n).fragile && !it.broken;

/** The washing swings to and fro: how much of its railing it covers right now, 0 to 1 from the left. */
export const clothAt = (t) => 0.5 + 0.5 * Math.sin(t * 1.55);
export const CLOTH_HALF = 1.05;

export function flowAt(plan, x, y) {
  const c = Math.floor(x);
  const r = Math.floor(y);
  if (plan.map[r]?.[c] !== '~') return null;
  if (plan.map[r + 1]?.[c] === '~') return [0, 1];
  return plan.map[r]?.[c - 1] === '~' ? [-1, 0] : [0, 0];
}

/** What the hose or a wave does to whoever stands here, in cells per second. */
function pushAt(world, x, y) {
  let px = 0;
  let py = 0;
  (world.plan.house.hazards || []).forEach((hz, i) => {
    if (hz.kind !== 'push' || world.hazards[i].mode !== RUN) return;
    if (hz.water) {
      const way = flowAt(world.plan, x, y);
      if (way) {
        px += way[0] * hz.force[0];
        py += way[1] * hz.force[1];
      }
    } else if (x >= hz.rect[0] && x <= hz.rect[2] && y >= hz.rect[1] && y <= hz.rect[3]) {
      px += hz.force[0];
      py += hz.force[1];
    }
  });
  return [px, py];
}

/** The one-way door around this place and how hard it shoves: { dx, dy, force } or null. Softer towards its outer edge. */
export function flapAt(plan, x, y) {
  const f = plan.flaps.find((o) => x > o.x0 && x < o.x1 && y > o.y0 && y < o.y1);
  if (!f) return null;
  const deep = f.dx ? (f.dx > 0 ? f.x1 - x : x - f.x0) : f.dy > 0 ? f.y1 - y : y - f.y0;
  return { dx: f.dx, dy: f.dy, force: MOVING.FLAP * Math.min(1, deep / 0.4) };
}

/** Takes away the speed against a one-way door. Returns what it adds, in cells per second. */
function throughFlap(plan, body, spots) {
  let best = null;
  for (const [x, y] of spots) {
    const f = flapAt(plan, x, y);
    if (f && (!best || f.force > best.force)) best = f;
  }
  if (!best) return [0, 0];
  if (best.dx && body.vx * best.dx < 0) body.vx = 0;
  if (best.dy && body.vy * best.dy < 0) body.vy = 0;
  return [best.dx * best.force, best.dy * best.force];
}

function onPuddle({ house }, x, y) {
  return Boolean(house.puddle) && Math.hypot(x - house.puddle[0], y - house.puddle[1]) < house.puddle[2];
}

// ── Movement, the part the page runs too ────────────────────────

function walk(world, p, dt) {
  const { plan } = world;
  const wet = cellAt(plan, p.x, p.y) === '~';
  const speed = (p.hold >= 0 ? MOVING.CARRY_SPEED : MOVING.SPEED) * (wet ? MOVING.WATER : 1) * (p.stun > 0 ? 0 : 1);
  const k = 1 - Math.exp(-(onPuddle(plan, p.x, p.y) ? MOVING.SLIP : MOVING.GRIP) * dt);
  p.vx += (p.mx * speed - p.vx) * k;
  p.vy += (p.my * speed - p.vy) * k;
  const [px, py] = pushAt(world, p.x, p.y);
  const [fx, fy] = throughFlap(plan, p, [[p.x, p.y]]);
  p.x += (p.vx + px + fx) * dt;
  p.y += (p.vy + py + fy) * dt;
  if (p.stun <= 0 && Math.hypot(p.mx, p.my) > 0.15) p.face = Math.atan2(p.my, p.mx);
  for (const it of world.things) {
    if (!it.heavy || (it.state !== FLOOR && it.state !== PAIR)) continue;
    // Each circle and the stretch to its neighbour: between two circles alone a body sinks right into the fridge
    const parts = partsOf(world, it);
    parts.forEach(([ax, ay], i) => {
      for (const [bx, by] of parts.slice(i)) {
        const long = (bx - ax) ** 2 + (by - ay) ** 2;
        if (long > 1) continue; // Cells that are not side by side
        const along = long > 0 ? clamp(((p.x - ax) * (bx - ax) + (p.y - ay) * (by - ay)) / long, 0, 1) : 0;
        const x = ax + (bx - ax) * along;
        const y = ay + (by - ay) * along;
        const d = Math.hypot(p.x - x, p.y - y);
        const gap = MOVING.BODY_R + MOVING.PART_R - d;
        if (gap <= 0 || d < 1e-6) continue;
        p.x += ((p.x - x) / d) * gap;
        p.y += ((p.y - y) / d) * gap;
      }
    });
  }
  settle(world, p, MOVING.BODY_R, 'walk');
}

/** Two people never stand in each other. Whoever holds something heavy stays where it is. */
function part(world, ids) {
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      const a = world.players[ids[i]];
      const b = world.players[ids[j]];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const gap = MOVING.BODY_R * 2 - d;
      if (gap <= 0 || d < 1e-6) continue;
      const fixed = [a, b].map((p) => p.hold >= 0 && world.things[p.hold].heavy);
      if (fixed[0] && fixed[1]) continue;
      const share = fixed[0] ? 0 : fixed[1] ? 1 : 0.5;
      const nx = (a.x - b.x) / d;
      const ny = (a.y - b.y) / d;
      a.x += nx * gap * share;
      a.y += ny * gap * share;
      b.x -= nx * gap * (1 - share);
      b.y -= ny * gap * (1 - share);
      if (!fixed[0]) settle(world, a, MOVING.BODY_R, 'walk');
      if (!fixed[1]) settle(world, b, MOVING.BODY_R, 'walk');
    }
  }
}

/** The deepest a thing is stuck in a wall or in other furniture: { part, x, y, depth } or null. */
function deepest(world, it, others) {
  let best = null;
  for (const [x, y] of partsOf(world, it)) {
    const wall = pushOut(world, x, y, MOVING.PART_R, 'thing');
    if (wall && (!best || wall.depth > best.depth)) best = { rx: x - it.x, ry: y - it.y, ...wall };
    for (const [ox, oy] of others) {
      const d = Math.hypot(x - ox, y - oy);
      const depth = MOVING.PART_R * 2 - d;
      if (depth > 0 && d > 1e-6 && (!best || depth > best.depth)) best = { rx: x - it.x, ry: y - it.y, x: ((x - ox) / d) * depth, y: ((y - oy) / d) * depth, depth };
    }
  }
  return best;
}

/** Shoves and turns a thing until it is free: a corner that catches on a door frame turns it into the doorway. */
function free(world, it, others) {
  const { inertia } = world.plan.shapes[it.n];
  for (let i = 0; i < 7; i++) {
    const hit = deepest(world, it, others);
    if (!hit || hit.depth < 0.002) return;
    const nx = hit.x / hit.depth;
    const ny = hit.y / hit.depth;
    const arm = hit.rx * ny - hit.ry * nx;
    const j = hit.depth / (1 + (arm * arm) / inertia);
    it.x += nx * j;
    it.y += ny * j;
    it.a += (arm * j) / inertia;
  }
}

const furnitureBut = (world, it) => world.things.filter((o) => o.heavy && o !== it && (o.state === FLOOR || o.state === PAIR)).flatMap((o) => partsOf(world, o));

/** Something heavy follows everybody who holds it: equal pushes move it, different ones turn it. */
function haul(world, it, ids, dt) {
  const { plan } = world;
  const shape = plan.shapes[it.n];
  const wet = cellAt(plan, it.x, it.y) === '~' ? MOVING.WATER : 1;
  const brake = ids.some((id) => world.players[id].heave) ? 0.3 : 1; // The stick aims now
  const pull = brake * (ids.length > 1 ? MOVING.PAIR_SPEED : world.alone ? MOVING.SOLO_SPEED : MOVING.ALONE_SPEED) * wet;
  const LAZY = 0.08; // A little weight of its own, else one person alone could never turn it
  const sum = { rx: 0, ry: 0, rr: 0, ux: 0, uy: 0, cross: 0 };
  for (const id of ids) {
    const p = world.players[id];
    const [rx, ry] = turn(...shape.grips[p.grip], it.a);
    const still = p.stun > 0 ? 0 : pull;
    const ux = p.mx * still;
    const uy = p.my * still;
    sum.rx += rx;
    sum.ry += ry;
    sum.rr += rx * rx + ry * ry;
    sum.ux += ux;
    sum.uy += uy;
    sum.cross += rx * uy - ry * ux;
  }
  const m = ids.length + LAZY;
  const spin = clamp((sum.cross + (sum.ry * sum.ux - sum.rx * sum.uy) / m) / (sum.rr + LAZY * shape.inertia - (sum.rx ** 2 + sum.ry ** 2) / m), -2.4, 2.4);
  const k = 1 - Math.exp(-11 * dt);
  it.vx += ((sum.ux + sum.ry * spin) / m - it.vx) * k;
  it.vy += ((sum.uy - sum.rx * spin) / m - it.vy) * k;
  it.spin += (spin - it.spin) * k;

  const others = furnitureBut(world, it);
  const old = { x: it.x, y: it.y, a: it.a };
  const stuck = Math.max(0.04, deepest(world, it, others)?.depth ?? 0);
  const [px, py] = pushAt(world, it.x, it.y);
  const [fx, fy] = throughFlap(plan, it, partsOf(world, it));
  const dx = (it.vx + px * 0.5 + fx) * dt;
  const dy = (it.vy + py * 0.5 + fy) * dt;
  // Everything at once; if that does not fit, without turning; if that does not either, one direction at a time
  const ways = [[dx, dy, it.spin * dt], [dx, dy, 0], [dx, 0, 0], [0, dy, 0], [0, 0, it.spin * dt]];
  for (const [wx, wy, wa] of ways) {
    Object.assign(it, { x: old.x + wx, y: old.y + wy, a: old.a + wa });
    free(world, it, others);
    if ((deepest(world, it, others)?.depth ?? 0) <= stuck) break;
    Object.assign(it, old);
  }
  regrip(world, it, ids);
}

const gripFits = (world, it, grip) => {
  const { x, y } = gripAt(world, it, grip);
  return !pushOut(world, x, y, 0.2, 'walk');
};

/** Whoever would be squeezed into a wall moves along the thing to the next free place. That is what gets a bed through a door. */
function regrip(world, it, ids) {
  for (const id of ids) {
    const p = world.players[id];
    if (!gripFits(world, it, p.grip)) {
      const now = gripAt(world, it, p.grip);
      const taken = ids.map((o) => world.players[o].grip);
      let best = null;
      world.plan.shapes[it.n].grips.forEach((_, g) => {
        if (taken.includes(g) || !gripFits(world, it, g)) return;
        const at = gripAt(world, it, g);
        const d = Math.hypot(at.x - now.x, at.y - now.y);
        if (!best || d < best.d) best = { g, d };
      });
      if (best) p.grip = best.g;
    }
    Object.assign(p, gripAt(world, it, p.grip), { vx: 0, vy: 0 });
  }
}

/** Small things on the floor make way for feet and furniture. */
function nudge(world, it, dt) {
  if (it.vx || it.vy) {
    it.x += it.vx * dt;
    it.y += it.vy * dt;
    const k = Math.exp(-MOVING.SLIDE * dt) * (pushOut(world, it.x, it.y, MOVING.LIGHT_R, 'thing') ? -0.3 : 1);
    it.vx *= k;
    it.vy *= k;
    if (Math.hypot(it.vx, it.vy) < 0.08) Object.assign(it, { vx: 0, vy: 0 });
  }
  const [fx, fy] = throughFlap(world.plan, it, [[it.x, it.y]]);
  it.x += fx * dt;
  it.y += fy * dt;
  const way = flowAt(world.plan, it.x, it.y);
  if (way && world.plan.house.flow) {
    const [px, py] = pushAt(world, it.x, it.y);
    it.x += (way[0] * world.plan.house.flow + px) * dt;
    it.y += (way[1] * world.plan.house.flow + py) * dt;
  }
  const shove = (x, y, reach) => {
    const d = Math.hypot(it.x - x, it.y - y);
    if (d >= reach || d < 1e-6) return;
    it.x += ((it.x - x) / d) * (reach - d);
    it.y += ((it.y - y) / d) * (reach - d);
  };
  for (const p of Object.values(world.players)) shove(p.x, p.y, MOVING.BODY_R + 0.15);
  for (const o of world.things) {
    if (o.heavy && (o.state === FLOOR || o.state === PAIR)) for (const [x, y] of partsOf(world, o)) shove(x, y, MOVING.PART_R + MOVING.LIGHT_R);
  }
  settle(world, it, MOVING.LIGHT_R, 'thing');
}

/** Whether a thing could be here, turned like this, with nothing but the walls around. */
export function fitsAt(world, n, x, y, a, slack = 0.05) {
  return (deepest(world, { ...world.things[n], x, y, a }, [])?.depth ?? 0) <= slack;
}

const inTruck = ({ truck }, x, y) => x > truck.x0 && x < truck.x1 && y > truck.y0 && y < truck.y1;

function fly(world, it, dt) {
  const { plan } = world;
  const old = [it.x, it.y];
  it.x += it.vx * dt;
  it.y += it.vy * dt;
  it.z += it.vz * dt;
  it.vz -= MOVING.GRAVITY * dt;
  const at = it.heavy ? partsOf(world, it) : [[it.x, it.y]];
  if (it.z < 1.5 && at.some(([x, y]) => inTruck(plan, x, y))) return 'truck';
  if (at.some(([x, y]) => isSolid(world, Math.floor(x), Math.floor(y), 'fly'))) {
    [it.x, it.y] = old;
    it.vx *= -0.22;
    it.vy *= -0.22;
    it.vz = Math.min(0, it.vz);
    return 'wall';
  }
  for (const [row, from, to] of (!it.heavy && plan.house.cloth) || []) {
    if (Math.floor(it.y) !== row || Math.floor(old[1]) === row) continue; // Only on the way in
    const middle = from + CLOTH_HALF + clothAt(world.t) * (to + 1 - from - 2 * CLOTH_HALF);
    if (Math.abs(it.x - middle) > CLOTH_HALF) continue;
    [it.x, it.y] = old;
    Object.assign(it, { vx: 0, vy: 0, vz: Math.min(0, it.vz), soft: true });
    return 'cloth';
  }
  return it.z <= 0 ? 'floor' : null;
}

/** Something heavy comes down: free of walls and furniture, or as far back on its way as it takes. */
function setDown(world, it) {
  const others = furnitureBut(world, it);
  const fits = () => (deepest(world, it, others)?.depth ?? 0) <= 0.05;
  const { x, y, from } = it;
  free(world, it, others);
  for (let i = 1; from && i <= 24 && !fits(); i++) Object.assign(it, { x: x + ((from.x - x) * i) / 24, y: y + ((from.y - y) * i) / 24, a: from.a });
}

/** What was thrown meets the floor. Small things jump up again while they are fast, then slide on. */
function touchDown(world, it) {
  it.z = 0;
  if (it.heavy) {
    Object.assign(it, { state: FLOOR, vx: 0, vy: 0, vz: 0 });
    setDown(world, it);
    return;
  }
  const wet = cellAt(world.plan, it.x, it.y) === '~';
  const up = wet ? 0 : -it.vz * MOVING.BOUNCE;
  const keep = wet ? 0.1 : 0.35;
  Object.assign(it, { vx: it.vx * keep, vy: it.vy * keep, vz: up > 1.4 ? up : 0 });
  if (it.vz > 0) return;
  it.state = FLOOR;
  settle(world, it, MOVING.LIGHT_R, 'thing');
}

/** Runners, patrols and the dog move along their paths; the hose and the wave only wait and run. */
function moveHazard(world, i, dt) {
  const hz = world.plan.house.hazards[i];
  const st = world.hazards[i];
  const path = world.plan.paths[i];
  if (st.mode !== RUN || !path) return false;
  if (st.rest > 0) {
    st.rest -= dt;
    return false;
  }
  st.d += hz.speed * st.dir * dt;
  let ended = false;
  if (st.d <= 0 && st.dir < 0) ended = true;
  if (st.d >= path.long && st.dir > 0) ended = true;
  if (ended && hz.kind === 'patrol') {
    st.dir *= -1;
    ended = false;
  }
  Object.assign(st, alongPath(path, st.d, st.dir));
  return ended;
}

/** One step of everything that moves. Returns what became of the things in the air: [[thing, 'truck' | 'wall' | 'cloth' | 'floor'], ...]. */
function stepBodies(world, dt) {
  const ids = Object.keys(world.players);
  for (const id of ids) {
    const p = world.players[id];
    p.stun = Math.max(0, p.stun - dt);
    p.safe = Math.max(0, p.safe - dt);
    p.cool = Math.max(0, p.cool - dt);
    p.numb = Math.max(0, p.numb - dt);
    if (p.hold < 0 || !world.things[p.hold].heavy) walk(world, p, dt);
  }
  const landed = [];
  for (const it of world.things) {
    if (it.state === PAIR) haul(world, it, crewOf(world, it.n), dt);
    else if (it.state === FLYING) {
      const end = fly(world, it, dt);
      if (end) landed.push([it, end]);
    }
  }
  part(world, ids);
  for (const id of ids) {
    const p = world.players[id];
    if (p.hold < 0 || world.things[p.hold].heavy) continue;
    const it = world.things[p.hold];
    Object.assign(it, { x: p.x + Math.cos(p.face) * 0.42, y: p.y + Math.sin(p.face) * 0.42, z: MOVING.HAND_Z, a: p.face - Math.PI / 2 });
  }
  for (const it of world.things) if (!it.heavy && it.state === FLOOR) nudge(world, it, dt);
  return landed;
}

/** For the page: runs everything ahead without deciding anything. */
export function stepAhead(world, dt) {
  world.t += dt;
  if (world.t < 0) return; // Nobody moves before the start, whatever stick is held already
  world.hazards.forEach((st, i) => moveHazard(world, i, dt));
  for (const [it, end] of stepBodies(world, dt)) {
    if (end === 'floor') touchDown(world, it);
    else if (end === 'truck') Object.assign(it, { z: Math.max(0, it.z), vx: 0, vy: 0, vz: 0 }); // The server says what happens next
  }
}

// ── Taking, dropping, throwing ──────────────────────────────────

/** What somebody would take with the button: { n, grip } or null. */
export function pickTarget(world, id) {
  const p = world.players[id];
  if (!p || p.hold >= 0 || p.stun > 0) return null;
  let best = null;
  for (const it of world.things) {
    const open = it.state === FLOOR || (it.state === PAIR && crewOf(world, it.n).length < 2);
    if (!open) continue;
    let near = 1e9;
    let look = 0;
    for (const [x, y] of it.heavy ? partsOf(world, it) : [[it.x, it.y]]) {
      const d = Math.hypot(x - p.x, y - p.y);
      if (d < near) {
        near = d;
        look = d > 1e-6 ? ((x - p.x) * Math.cos(p.face) + (y - p.y) * Math.sin(p.face)) / d : 1;
      }
    }
    if (near > MOVING.REACH) continue;
    const score = near - look * 0.45;
    if (best && score >= best.score) continue;
    let grip = -1;
    if (it.heavy) {
      grip = nearestGrip(world, it, p);
      if (grip < 0) continue;
    }
    best = { n: it.n, grip, score };
  }
  return best && { n: best.n, grip: best.grip };
}

function nearestGrip(world, it, p) {
  const taken = crewOf(world, it.n).map((id) => world.players[id].grip);
  let best = null;
  world.plan.shapes[it.n].grips.forEach((_, g) => {
    if (taken.includes(g) || !gripFits(world, it, g)) return;
    const at = gripAt(world, it, g);
    const d = Math.hypot(at.x - p.x, at.y - p.y);
    if (!best || d < best.d) best = { g, d };
  });
  return best ? best.g : -1;
}

export function takeThing(world, id) {
  const target = pickTarget(world, id);
  if (!target) return false;
  const p = world.players[id];
  const it = world.things[target.n];
  p.hold = it.n;
  p.grip = target.grip;
  p.heave = 0;
  Object.assign(it, { last: id, team: null });
  if (it.heavy) {
    if (it.state !== PAIR) Object.assign(it, { state: PAIR, vx: 0, vy: 0, spin: 0 });
    Object.assign(p, gripAt(world, it, p.grip), { vx: 0, vy: 0 });
  } else {
    Object.assign(it, { state: HELD, vx: 0, vy: 0 });
  }
  world.events.push({ k: 'take', id, n: it.n });
  return true;
}

/** Hands off. Something heavy stays where it is, something small goes down in front of me. */
export function letGo(world, id, quiet = false) {
  const p = world.players[id];
  if (!p || p.hold < 0) return null;
  const it = world.things[p.hold];
  Object.assign(p, { hold: -1, grip: -1, heave: 0 });
  if (it.heavy) {
    if (crewOf(world, it.n).length === 0 && it.state === PAIR) Object.assign(it, { state: FLOOR, vx: 0, vy: 0, spin: 0 });
    settle(world, p, MOVING.BODY_R, 'walk');
  } else if (it.state === HELD) {
    const spot = { x: p.x + Math.cos(p.face) * 0.5, y: p.y + Math.sin(p.face) * 0.5 };
    const blocked = Boolean(pushOut(world, spot.x, spot.y, MOVING.LIGHT_R * 0.6, 'thing'));
    Object.assign(it, { state: FLOOR, z: 0, vx: 0, vy: 0, vz: 0, x: blocked ? p.x : spot.x, y: blocked ? p.y : spot.y });
    settle(world, it, MOVING.LIGHT_R, 'thing');
  }
  if (!quiet) world.events.push({ k: 'drop', id, n: it.n });
  return it;
}

/** Where a throw goes. A little help towards the truck and towards somebody with free hands. power: 0 to 1. */
export function aimThrow(world, id, dx, dy, power) {
  const p = world.players[id];
  const { plan } = world;
  const angle = Math.atan2(dy, dx);
  const far = MOVING.THROW_NEAR + (MOVING.THROW_FAR - MOVING.THROW_NEAR) * clamp(power, 0, 1);
  let x = p.x + Math.cos(angle) * far;
  let y = p.y + Math.sin(angle) * far;
  let mate = null;
  const help = 0.27; // 15 degrees
  const { truck } = plan;
  const tx = clamp(x, truck.x0 + 0.5, truck.x1 - 0.5);
  const ty = clamp(y, truck.y0 + 0.5, truck.y1 - 0.5);
  if (Math.hypot(tx - x, ty - y) < 1.5 && Math.abs(angleBetween(Math.atan2(ty - p.y, tx - p.x), angle)) < help) {
    x = tx;
    y = ty;
  } else {
    let best = help;
    for (const [other, o] of Object.entries(world.players)) {
      if (other === id || o.hold >= 0 || o.stun > 0) continue;
      const d = Math.hypot(o.x - p.x, o.y - p.y);
      const off = Math.abs(angleBetween(Math.atan2(o.y - p.y, o.x - p.x), angle));
      if (off > best || Math.abs(d - far) > 1.8 || d > MOVING.THROW_FAR + 0.6) continue;
      best = off;
      mate = other;
      ({ x, y } = o);
    }
  }
  return { x: clamp(x, 0.35, plan.w - 0.35), y: clamp(y, 0.35, plan.h - 0.35), mate };
}

/** The flight as drawn while aiming: points of the arc up to the first wall. */
export function throwArc(world, id, aim) {
  const p = world.players[id];
  return arcOf(world, p, aim, MOVING.HAND_Z, 0);
}

function arcOf(world, p, aim, z0, high) {
  const long = Math.hypot(aim.x - p.x, aim.y - p.y);
  const time = Math.max(0.32, long / MOVING.FLY_SPEED) + high;
  const up = (0.5 * MOVING.GRAVITY * time * time - z0) / time;
  const points = [];
  for (let i = 1; i <= 14; i++) {
    const s = (i / 14) * time;
    const x = p.x + ((aim.x - p.x) * i) / 14;
    const y = p.y + ((aim.y - p.y) * i) / 14;
    if (isSolid(world, Math.floor(x), Math.floor(y), 'fly')) return { points, blocked: true };
    points.push([x, z0 + up * s - 0.5 * MOVING.GRAVITY * s * s, y]);
  }
  return { points, blocked: false };
}

function launch(world, it, from, to, high = 0, z0 = MOVING.HAND_Z) {
  const long = Math.hypot(to.x - from.x, to.y - from.y);
  const time = Math.max(0.32, long / MOVING.FLY_SPEED) + high;
  Object.assign(it, {
    state: FLYING,
    x: from.x,
    y: from.y,
    z: z0,
    vx: (to.x - from.x) / time,
    vy: (to.y - from.y) / time,
    vz: (0.5 * MOVING.GRAVITY * time * time - z0) / time,
    from: { x: from.x, y: from.y, a: it.a },
    touched: false, // The floor
    team: null,
    soft: false,
    age: 0,
  });
}

export function throwThing(world, id, dx, dy, power) {
  const p = world.players[id];
  if (!p || p.hold < 0 || p.stun > 0 || world.things[p.hold].heavy) return false;
  if (Math.hypot(dx, dy) < 0.05) {
    dx = Math.cos(p.face);
    dy = Math.sin(p.face);
  }
  const it = world.things[p.hold];
  const aim = aimThrow(world, id, dx, dy, power);
  p.face = Math.atan2(aim.y - p.y, aim.x - p.x);
  p.hold = -1;
  it.last = id;
  launch(world, it, p, aim);
  world.events.push({ k: 'throw', id, n: it.n });
  return true;
}

// ── Heaving something heavy ─────────────────────────────────────

const HEAVE_Z = 0.3;
const HEAVE_HIGH = 0.16;

/** The button is held (or let go) by somebody with hands on something heavy. */
export function setHeave(world, id, on) {
  const p = world.players[id];
  if (!p || p.hold < 0 || !world.things[p.hold].heavy) return false;
  p.heave = on ? 1 : 0;
  return true;
}

/** Everybody who is needed holds the button: from here on it is only a moment. */
export function heaveReady(world, it) {
  const crew = it.state === PAIR ? crewOf(world, it.n) : [];
  return crew.length >= (world.alone ? 1 : 2) && crew.every((id) => world.players[id].heave && world.players[id].stun <= 0);
}

/** Where it will go: the way the sticks point together, without any towards the truck. */
export function heaveAim(world, it) {
  const { plan } = world;
  const { truck } = plan;
  const crew = crewOf(world, it.n);
  let mx = crew.reduce((s, id) => s + world.players[id].mx, 0);
  let my = crew.reduce((s, id) => s + world.players[id].my, 0);
  if (Math.hypot(mx, my) < 0.25) {
    mx = (truck.x0 + truck.x1) / 2 - it.x;
    my = (truck.y0 + truck.y1) / 2 - it.y;
  }
  const angle = Math.atan2(my, mx);
  const far = crew.length > 1 ? MOVING.HEAVE_FAR : MOVING.HEAVE_ALONE;
  let x = it.x + Math.cos(angle) * far;
  let y = it.y + Math.sin(angle) * far;
  const tx = clamp(x, truck.x0 + 0.5, truck.x1 - 0.5);
  const ty = clamp(y, truck.y0 + 0.5, truck.y1 - 0.5);
  const good = Math.hypot(tx - x, ty - y) < 1.3 && Math.abs(angleBetween(Math.atan2(ty - it.y, tx - it.x), angle)) < 0.4;
  if (good) [x, y] = [tx, ty];
  return { x: clamp(x, 0.6, plan.w - 0.6), y: clamp(y, 0.6, plan.h - 0.6), good };
}

export const heaveArc = (world, it, aim) => arcOf(world, it, aim, HEAVE_Z, HEAVE_HIGH);

// ── What only the server decides ────────────────────────────────

function runHeaves(world, dt) {
  for (const it of world.things) {
    if (!it.heavy) continue;
    it.charge = heaveReady(world, it) ? (it.charge || 0) + dt : 0;
    if (it.charge < MOVING.HEAVE_S) continue;
    const ids = crewOf(world, it.n);
    const aim = heaveAim(world, it);
    for (const id of ids) letGo(world, id, true);
    launch(world, it, { x: it.x, y: it.y }, aim, HEAVE_HIGH, HEAVE_Z);
    Object.assign(it, { team: ids, last: ids[0], charge: 0 });
    world.events.push({ k: 'heave', n: it.n, ids });
  }
}

/** Whoever stood where something heavy came down is squeezed out beside it. */
function flatten(world, it) {
  const { grips } = world.plan.shapes[it.n];
  for (const [id, p] of Object.entries(world.players)) {
    if (!partsOf(world, it).some(([x, y]) => Math.hypot(x - p.x, y - p.y) < MOVING.PART_R + MOVING.BODY_R - 0.05)) continue;
    if (p.hold >= 0 && world.things[p.hold].heavy) continue; // Held in place by its own load
    const spots = grips.map((_, g) => g).filter((g) => gripFits(world, it, g)).map((g) => gripAt(world, it, g));
    const [spot] = spots.sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y));
    if (spot) Object.assign(p, { x: spot.x, y: spot.y });
    if (it.team?.includes(id)) continue; // Their sticks still point after it: they run along and only step aside
    Object.assign(p, { vx: 0, vy: 0, stun: MOVING.STUN_S, safe: MOVING.SAFE_S });
    world.events.push({ k: 'flat', id, n: it.n });
  }
}

function smashGlass(world, g, id) {
  if (world.glass[g]) return;
  world.glass[g] = 1;
  world.events.push({ k: 'glass', g, id });
}

/** Windows give way to whatever is thrown at them and to furniture that is pushed against them. */
function runGlass(world, dt) {
  const { plan } = world;
  for (const it of world.things) {
    if (it.state !== FLYING) continue;
    for (const [x, y] of it.heavy ? partsOf(world, it) : [[it.x, it.y]]) {
      const g = plan.glassAt.get(Math.floor(y) * plan.w + Math.floor(x));
      if (g !== undefined) smashGlass(world, g, it.last);
    }
  }
  plan.glass.forEach((cells, g) => {
    if (world.glass[g]) return;
    const it = world.things.find((o) => {
      if (o.state !== PAIR) return false;
      const crew = crewOf(world, o.n).map((id) => world.players[id]);
      const mx = crew.reduce((s, p) => s + p.mx, 0);
      const my = crew.reduce((s, p) => s + p.my, 0);
      return cells.some(([c, r]) => partsOf(world, o).some(([x, y]) => {
        const dx = clamp(x, c, c + 1) - x;
        const dy = clamp(y, r, r + 1) - y;
        const d = Math.hypot(dx, dy);
        return d < MOVING.PART_R + 0.12 && dx * mx + dy * my > d * 0.4;
      }));
    });
    world.ram[g] = it ? world.ram[g] + dt : 0;
    if (world.ram[g] >= MOVING.RAM_S) smashGlass(world, g, crewOf(world, it.n)[0]);
  });
}

/** With empty hands: smashes windows, bangs doors open, chases animals, kicks small things, annoys friends. */
export function slap(world, id, dx, dy) {
  const p = world.players[id];
  if (!p || p.hold >= 0 || p.stun > 0 || p.cool > 0) return false;
  if (Math.hypot(dx, dy) > 0.05) p.face = Math.atan2(dy, dx);
  p.cool = MOVING.SLAP_S;
  if (world.ahead) return true; // The page only shows the arm
  const fx = Math.cos(p.face);
  const fy = Math.sin(p.face);
  const front = (x, y, reach) => {
    const d = Math.hypot(x - p.x, y - p.y);
    return d < reach && (d < 0.2 || ((x - p.x) * fx + (y - p.y) * fy) / d > 0.35);
  };
  const cell = ([c, r], reach) => front(clamp(p.x, c, c + 1), clamp(p.y, r, r + 1), reach);
  world.events.push({ k: 'slap', id });
  world.plan.glass.forEach((cells, g) => {
    if (cells.some((at) => cell(at, 0.8))) smashGlass(world, g, id);
  });
  (world.plan.house.doors || []).forEach((door, i) => {
    if (world.doors[i].shut && door.cells.some((at) => cell(at, 0.9))) openDoor(world, i);
  });
  (world.plan.house.hazards || []).forEach((hz, i) => {
    const st = world.hazards[i];
    if (!hz.path || hz.look === 'bike' || st.mode !== RUN || !front(st.x, st.y, 1.5)) return;
    if (hz.kind === 'patrol') st.rest = 2.5;
    else if (st.dir > 0) st.dir = -1; // Back where it came from
    p.safe = Math.max(p.safe, 0.8);
    world.events.push({ k: 'shoo', id, h: i });
  });
  for (const [other, o] of Object.entries(world.players)) {
    if (other === id || o.numb > 0 || !front(o.x, o.y, 1.15)) continue;
    Object.assign(o, { vx: o.vx + fx * 7, vy: o.vy + fy * 7, stun: Math.max(o.stun, 0.35), numb: 1.4 });
    world.events.push({ k: 'slapped', id, to: other });
  }
  for (const it of world.things) {
    if (it.heavy || it.state !== FLOOR || !front(it.x, it.y, 1)) continue;
    Object.assign(it, { vx: fx * 5.5, vy: fy * 5.5, last: id });
  }
  return true;
}

function smash(world, it) {
  if (!isFragile(world, it)) return;
  it.broken = true;
  world.broken += 1; // Costs the third star, never time: chaos is allowed
  world.events.push({ k: 'break', n: it.n, id: it.last });
}

function load(world, it, ids) {
  const fly = it.state === FLYING;
  for (const id of ids) {
    const p = world.players[id];
    if (world.score[id] !== undefined) world.score[id] += 1;
    if (p?.hold !== it.n) continue;
    Object.assign(p, { hold: -1, grip: -1, heave: 0 });
    settle(world, p, MOVING.BODY_R, 'walk');
  }
  Object.assign(it, { state: DONE, z: 0, vx: 0, vy: 0, vz: 0, spot: world.loaded });
  world.loaded += 1;
  world.events.push({ k: 'load', n: it.n, ids, left: world.things.length - world.loaded, ...(fly && { fly: 1 }) });
}

function land(world, it) {
  const first = !it.touched;
  it.touched = true;
  touchDown(world, it);
  if (it.heavy) flatten(world, it);
  if (!first) return;
  world.events.push({ k: 'land', n: it.n });
  if (!it.soft) smash(world, it);
}

/** Who gets the point for what has reached the truck without hands on it. */
const bringers = (it) => it.team || (it.last ? [it.last] : []);

/** Something ran into somebody. */
function knock(world, id, hz, i) {
  const p = world.players[id];
  if (p.safe > 0) return false;
  Object.assign(p, { stun: hz.hit === 'stun' ? 1 : MOVING.STUN_S, safe: MOVING.SAFE_S });
  world.events.push({ k: 'hit', id, h: i });
  if (hz.hit === 'stun' || p.hold < 0) return true;
  const it = letGo(world, id, true);
  if (it.heavy) {
    if (hz.hard) smash(world, it);
    return true;
  }
  const a = Math.random() * Math.PI * 2;
  let to = { x: p.x + Math.cos(a) * 0.9, y: p.y + Math.sin(a) * 0.9 };
  if (isSolid(world, Math.floor(to.x), Math.floor(to.y), 'thing')) to = { x: p.x, y: p.y };
  launch(world, it, p, to, 0.15);
  it.age = -1; // Nobody catches it out of the air at once
  return true;
}

function runHazards(world, dt) {
  const { house } = world.plan;
  (house.hazards || []).forEach((hz, i) => {
    const st = world.hazards[i];
    const people = Object.entries(world.players);
    if (hz.kind === 'dog' && st.mode === WAIT) {
      if (world.t >= st.at && people.some(([, p]) => Math.hypot(p.x - st.x, p.y - st.y) < hz.near)) {
        Object.assign(st, { mode: WARN, at: world.t + hz.warn });
        world.events.push({ k: 'warn', h: i });
      }
    } else if (st.mode === WAIT && world.t >= st.at - (hz.warn || 0)) {
      st.mode = WARN;
      world.events.push({ k: 'warn', h: i });
    }
    if (st.mode === WARN && world.t >= st.at) {
      st.mode = RUN;
      if (hz.path) st.d = st.dir > 0 ? 0 : world.plan.paths[i].long;
      else st.until = world.t + hz.on;
      world.events.push({ k: 'run', h: i });
    }
    if (st.mode !== RUN) return;
    if (!hz.path) {
      if (world.t >= st.until) Object.assign(st, { mode: WAIT, at: st.at + hz.every });
      return;
    }
    const ended = moveHazard(world, i, dt);
    const reach = MOVING.BODY_R + (hz.look === 'bike' ? 0.45 : 0.28);
    for (const [id, p] of people) {
      if (Math.hypot(p.x - st.x, p.y - st.y) < reach && knock(world, id, hz, i) && hz.kind === 'patrol') st.rest = 1;
    }
    if (!ended) return;
    if (hz.kind === 'dog') Object.assign(st, { mode: WAIT, at: world.t + hz.rest, d: 0, dir: 1, ...alongPath(world.plan.paths[i], 0, 1) });
    else Object.assign(st, { mode: WAIT, at: st.at + hz.every, dir: -st.dir }); // Next time from the other end
  });
}

const DOOR_OPEN_S = 0.4; // Of leaning on it
const DOOR_STAY_S = 9;

function openDoor(world, i) {
  Object.assign(world.doors[i], { shut: false, push: 0, at: world.t + world.plan.house.doors[i].every });
  world.events.push({ k: 'door', d: i, shut: false });
}

function runDoors(world, dt) {
  (world.plan.house.doors || []).forEach((door, i) => {
    const st = world.doors[i];
    const bodies = [...Object.values(world.players).map((p) => [p.x, p.y]), ...world.things.filter((it) => it.state === PAIR || (it.heavy && it.state === FLOOR)).flatMap((it) => partsOf(world, it))];
    const near = (reach) => bodies.some(([x, y]) => door.cells.some(([c, r]) => Math.hypot(x - c - 0.5, y - r - 0.5) < reach));
    if (!st.shut) {
      if (world.t < st.at || near(1.1)) return; // Never onto somebody
      Object.assign(st, { shut: true, push: 0, at: world.t + DOOR_STAY_S });
      world.events.push({ k: 'door', d: i, shut: true });
      return;
    }
    // Leaning: somebody whose stick points at the door
    const lean = Object.values(world.players).some((p) => {
      if (Math.hypot(p.mx, p.my) < 0.3) return false;
      const body = p.hold >= 0 && world.things[p.hold].heavy ? world.things[p.hold] : p;
      const reach = body === p ? 1.05 : 2.1;
      return door.cells.some(([c, r]) => {
        const dx = c + 0.5 - body.x;
        const dy = r + 0.5 - body.y;
        return Math.hypot(dx, dy) < reach && dx * p.mx + dy * p.my > 0;
      });
    });
    st.push = lean ? st.push + dt : Math.max(0, st.push - dt);
    if (st.push >= DOOR_OPEN_S || world.t >= st.at) openDoor(world, i);
  });
}

/** One tick on the server. Returns what happened. */
export function stepMoving(world, now, dt) {
  world.t = (now - world.fightAt) / 1000;
  if (world.t < 0 || world.done) return world.events.splice(0);
  runDoors(world, dt);
  runHazards(world, dt);
  runHeaves(world, dt);
  for (const it of world.things) if (it.state === FLYING) it.age += dt;
  const landed = stepBodies(world, dt);
  runGlass(world, dt);

  // Catch before it touches the floor, so a throw to a friend is never lost by a hair
  for (const it of world.things) {
    if (it.state !== FLYING || it.heavy || it.touched || it.age < 0 || it.z > 1.7) continue;
    if (landed.some(([o, end]) => o === it && end === 'truck')) continue;
    for (const [id, p] of Object.entries(world.players)) {
      if (p.hold >= 0 || p.stun > 0 || (id === it.last && it.age < 0.45) || Math.hypot(p.x - it.x, p.y - it.y) > MOVING.CATCH_R) continue;
      const from = it.last;
      Object.assign(it, { state: HELD, vx: 0, vy: 0, vz: 0, last: id });
      p.hold = it.n;
      world.events.push({ k: 'catch', id, from, n: it.n });
      break;
    }
  }
  for (const [it, end] of landed) {
    if (it.state !== FLYING) continue;
    if (end === 'truck') load(world, it, bringers(it));
    else if (end === 'floor') land(world, it);
    else {
      world.events.push({ k: end, n: it.n });
      if (end === 'wall') smash(world, it);
    }
  }

  // Whatever touches the truck is on it
  const { plan } = world;
  for (const it of world.things) {
    if (it.state === HELD) {
      // Me touching the truck counts, and so does the thing in my hands reaching over the stripes
      const id = crewOf(world, it.n)[0];
      if (toTruck(plan, world.players[id].x, world.players[id].y) < MOVING.BODY_R + 0.22 || toTruck(plan, it.x, it.y) < MOVING.STRIPE) load(world, it, [id]);
    } else if (it.state === PAIR || (it.heavy && it.state === FLOOR)) {
      if (partsOf(world, it).some(([x, y]) => toTruck(plan, x, y) < MOVING.PART_R + 0.12)) load(world, it, it.state === PAIR ? crewOf(world, it.n) : bringers(it));
    } else if (it.state === FLOOR && toTruck(plan, it.x, it.y) < MOVING.STRIPE) {
      load(world, it, bringers(it));
    }
  }

  if (world.loaded === world.things.length) world.done = 'clear';
  else if (now >= world.endAt) world.done = 'timeout';
  for (const evt of world.events) countForGoals(world.tally, evt, world);
  for (const g of checkGoals(world)) world.events.push({ k: 'goal', g });
  return world.events.splice(0);
}

/** Somebody is gone for good. Fewer hands get a little more time. */
export function removeMover(world, id, now) {
  if (!world.players[id]) return;
  letGo(world, id);
  delete world.players[id];
  world.alone = Object.keys(world.players).length === 1;
  if (now < world.endAt) world.endAt += Math.round((world.endAt - Math.max(now, world.fightAt)) * 0.25);
}

export function starsOf(world, now) {
  if (world.done !== 'clear') return 0;
  return 1 + (world.endAt - now >= world.limitMs * MOVING.FAST_SHARE ? 1 : 0) + (world.broken === 0 ? 1 : 0);
}

// ── On the wire ─────────────────────────────────────────────────

const packThing = (it) => [it.n, it.state, round(it.x), round(it.y), round(it.a), round(it.z), round(it.vx), round(it.vy), round(it.vz), it.broken ? 1 : 0, it.spot];

/**
 * Everybody and everything that runs around every time, things only when they changed.
 * full: all things, for whoever has just come (back); what the others know stays as it is.
 */
export function packMoving(world, full = false) {
  const things = [];
  for (const it of world.things) {
    if (full) {
      things.push(packThing(it));
      continue;
    }
    // In somebody's hands it goes wherever they go
    const text = it.state === HELD ? `held${it.broken}` : packThing(it).join();
    if (world.sent[it.n] === text) continue;
    world.sent[it.n] = text;
    things.push(packThing(it));
  }
  return {
    t: round(world.t),
    endAt: world.endAt,
    alone: world.alone,
    p: Object.fromEntries(Object.entries(world.players).map(([id, p]) => [id, [round(p.x), round(p.y), round(p.vx), round(p.vy), p.mx, p.my, round(p.face), p.hold, p.grip, round(p.stun), p.seq, p.heave]])),
    i: things,
    h: world.hazards.map((st) => [st.mode, round(st.x), round(st.y), round(st.h), round(st.d), st.dir, round(Math.max(0, st.rest))]),
    d: world.doors.map((st) => (st.shut ? 1 : 0)),
    g: [...world.glass],
    n: world.loaded,
    b: world.broken,
    s: world.score,
  };
}

/** The page's own copy of the house, from a full packet. */
export function openMoving(house, packet) {
  const world = createMovingWorld({ house, ids: Object.keys(packet.p), seconds: 0, fightAt: 0 });
  world.ahead = true;
  readMoving(world, packet);
  return world;
}

export function readMoving(world, packet) {
  world.t = packet.t;
  world.endAt = packet.endAt;
  world.alone = packet.alone;
  world.loaded = packet.n;
  world.broken = packet.b;
  world.score = packet.s;
  for (const id of Object.keys(world.players)) if (!packet.p[id]) delete world.players[id];
  for (const [id, [x, y, vx, vy, mx, my, face, hold, grip, stun, seq, heave = 0]] of Object.entries(packet.p)) {
    world.players[id] = { x, y, vx, vy, mx, my, face, hold, grip, stun, safe: 0, cool: 0, numb: 0, heave, seq };
  }
  for (const [n, state, x, y, a, z, vx, vy, vz, broken, spot] of packet.i) Object.assign(world.things[n], { state, x, y, a, z, vx, vy, vz, broken: broken === 1, spot });
  packet.h.forEach(([mode, x, y, h, d, dir, rest], i) => Object.assign(world.hazards[i], { mode, x, y, h, d, dir, rest }));
  (packet.g || []).forEach((smashed, i) => (world.glass[i] = smashed));
  packet.d.forEach((shut, i) => (world.doors[i].shut = shut === 1));
}
