// One board of the ice cream game: players, monsters, fruit and ice. Pure, so the server, the tests, the
// balance runs and solo play (without any server) all use exactly the same rules.
import { ICE_CONFIG as C, PLAYER_COLORS } from './protocol.js';
import { DIRS, FLOOR, cellAt, cellIndex, walk } from './bombRules.js';
import {
  ICE,
  MOVING_FRUITS,
  STILL_FRUITS,
  allCells,
  firstStep,
  footCell,
  fruitPoints,
  iceLine,
  spread,
  touchesCell,
} from './iceRules.js';
import { FFA_FIELDS, HUNT_FIELDS, LEVELS, around, buildField } from './iceLevels.js';

const { COLS, ROWS } = C;
const MOB_SPEED = { yeti: 2, ram: 2.3, drill: 1.9, bat: 1.35, roller: 1.5 };
const ROLL_SPEED = 6.4;
const HOP_MS = { kiwi: 850, pine: 400, cherry: 5_000 };
const PINE_SIGHT = 3.5;

const near = (a, b, dist) => Math.hypot(a.x - b.x, a.y - b.y) < dist;
const inBoard = (c, r) => c >= 0 && r >= 0 && c < COLS && r < ROWS;
const pick = (list, rng) => list[Math.floor(rng() * list.length)];

function shuffled(list, rng) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Which board a stage is played on. */
export function stageInfo(mode, stage, first = 0) {
  if (mode === 'hunt') return HUNT_FIELDS[(first + Math.floor(stage / 2)) % HUNT_FIELDS.length];
  if (mode === 'ffa') return FFA_FIELDS[(first + stage) % FFA_FIELDS.length];
  return LEVELS[stage % LEVELS.length];
}

function startSpots(mode, spots) {
  const { p, q } = spots;
  return mode === 'ffa' ? [p[0], q[1], p[1], q[0]] : [p[1], q[0], p[0], q[1]];
}

/**
 * roster: [{ id, team, color }]. collectTeam: hunt only, the side that collects in this stage.
 * scores: points from earlier stages, by player (co-op and ffa). last: this is the deciding stage.
 * stopAt: hunt only, points the collectors must beat; passing it decides the match at once.
 */
export function createIceWorld({
  mode = 'coop',
  stage = 0,
  first = 0,
  roster,
  collectTeam = 'A',
  scores = {},
  last = false,
  stopAt = null,
  now = Date.now(),
  rng = Math.random,
}) {
  const info = stageInfo(mode, stage, first);
  const { grid, hot, spots } = buildField(info.field);
  const starts = startSpots(mode, spots);
  const used = { collect: 0, catch: 0 };
  const players = {};
  roster.forEach((entry, i) => {
    const role = mode === 'hunt' && entry.team !== collectTeam ? 'catch' : 'collect';
    // A lone catcher starts diagonally across from a lone collector; everyone else changes corners every stage
    const [x, y] = mode === 'hunt' ? (role === 'catch' ? spots.q[1 - used.catch++] : spots.p[used.collect++]) : starts[mode === 'ffa' ? (i + stage) % 4 : i];
    players[entry.id] = {
      id: entry.id,
      team: entry.team || null,
      role,
      color: entry.color || PLAYER_COLORS[i % PLAYER_COLORS.length],
      x,
      y,
      d: 0,
      d2: 0,
      face: y > ROWS / 2 ? 1 : 3,
      moving: false,
      down: false,
      thawAt: 0,
      safeUntil: 0,
      iceAt: 0,
      seq: 0,
      fruits: 0,
    };
  });

  const count = roster.length;
  let kinds = info.mobs || [];
  if (mode === 'coop') {
    if (count === 1 && kinds.length > 1) kinds = kinds.slice(0, -1);
    kinds = [...kinds, ...info.more.slice(0, Math.max(0, count - 2))];
  }
  // Together against monsters: they come from the corners farthest away from where people start
  const used0 = starts.slice(0, count);
  const away = ([x, y]) => Math.min(...used0.map(([a, b]) => Math.abs(a - x) + Math.abs(b - y)));
  const homes = mode === 'ffa' ? middleCells(grid) : [...spots.m].sort((a, b) => away(b) - away(a));
  const fightAt = now + C.READY_MS;
  const world = {
    mode,
    stage,
    info,
    grid,
    hot,
    players,
    mobs: kinds.map((kind, i) => {
      const [x, y] = homes[(mode === 'ffa' ? i * 2 + (i * 2 >= homes.length ? 1 : 0) : i) % homes.length];
      return { id: i + 1, kind, x, y, to: null, d: 3, state: 'walk', until: 0, restAt: fightAt + 6_000 };
    }),
    fruits: [], // { id, kind, c, r, hopAt }
    nextFruitId: 1,
    refill: [], // Times at which a new fruit appears (hunt and ffa)
    wave: 0,
    waves: mode === 'coop' ? info.waves.map(([kind, n]) => [kind, Math.max(4, n + (count - 2) * 2)]) : [],
    scores: Object.fromEntries(roster.map(({ id }) => [id, scores[id] || 0])),
    points: 0, // Collected by the team in this stage (hunt)
    catches: 0,
    last,
    stopAt,
    fightAt,
    catchAt: fightAt + C.HUNT_HEAD_START_MS,
    endAt: mode === 'coop' ? fightAt + C.LEVEL_MAX_MS : fightAt + (mode === 'hunt' ? C.HUNT_MS : C.FFA_MS),
    overtime: false,
    gridDirty: true,
    fruitDirty: true,
    lastTickAt: now,
    ticks: 0,
    done: null,
  };
  if (mode === 'coop') nextWave(world, now, rng);
  else {
    const n = mode === 'hunt' ? C.HUNT_FRUITS : 5 + count;
    for (let i = 0; i < n; i++) addFruit(world, now, rng);
  }
  return world;
}

/** Free cells around the igloo: far from every corner. */
const middleCells = (grid) => allCells.filter(([c, r]) => grid[cellIndex(c, r)] === FLOOR && Math.abs(c - 6) <= 3 && Math.abs(r - 5) <= 2 && (c + r) % 2 === 0);

export const standing = (world) => Object.values(world.players).filter((p) => !p.down);
const isFlying = (mob) => mob.kind === 'bat';

/** Ice never grows into a body: people, monsters on foot, and the cell a monster is walking to. */
const isTaken = (world) => (c, r) =>
  Object.values(world.players).some((p) => touchesCell(p, c, r)) ||
  world.mobs.some((m) => !isFlying(m) && (touchesCell(m, c, r) || (m.to && m.to[0] === c && m.to[1] === r)));

// ── Fruit ───────────────────────────────────────────────────────

function fruitCells(world, moving, away) {
  const taken = new Set(world.fruits.map((f) => cellIndex(f.c, f.r)));
  const people = Object.values(world.players);
  return allCells.filter(([c, r]) => {
    const cell = world.grid[cellIndex(c, r)];
    return (
      (cell === FLOOR || (cell === ICE && !moving)) &&
      !taken.has(cellIndex(c, r)) &&
      !people.some((p) => Math.abs(p.x - c) + Math.abs(p.y - r) < away)
    );
  });
}

function putFruit(world, kind, c, r, now, rng) {
  world.fruits.push({ id: world.nextFruitId++, kind, c, r, hopAt: now + (HOP_MS[kind] || 0) * (0.6 + rng() * 0.8) });
  world.fruitDirty = true;
}

function addFruit(world, now, rng) {
  const kind = pick(rng() < 0.25 ? MOVING_FRUITS : STILL_FRUITS, rng);
  const moving = MOVING_FRUITS.includes(kind);
  // Everything full of ice: closer to people, at last inside the ice
  const cells = [[moving, 3], [moving, 1], [false, 1]].reduce((found, [free, gap]) => (found.length > 0 ? found : fruitCells(world, free, gap)), []);
  if (cells.length === 0) return false;
  putFruit(world, kind, ...pick(cells, rng), now, rng);
  return true;
}

function nextWave(world, now, rng) {
  const [kind, n] = world.waves[world.wave];
  world.wave += 1;
  const moving = MOVING_FRUITS.includes(kind);
  // A wave without a single fruit would be a level won for nothing: then closer to people, at last inside the ice
  for (const [dry, gap] of [[moving, 3], [moving, 1], [false, 1]]) {
    if (world.fruits.length > 0) break;
    const cells = shuffled(fruitCells(world, dry, gap), rng);
    const free = new Set(cells.map(([c, r]) => cellIndex(c, r)));
    // Mirrored pairs look laid out on purpose instead of thrown around
    for (const [c, r] of cells) {
      for (const cc of [c, COLS - 1 - c]) {
        if (world.fruits.length >= n || !free.delete(cellIndex(cc, r))) continue;
        putFruit(world, kind, cc, r, now, rng);
      }
    }
  }
}

function hopFruits(world, now, rng) {
  for (const f of world.fruits) {
    if (!HOP_MS[f.kind] || now < f.hopAt || world.grid[cellIndex(f.c, f.r)] === ICE) continue;
    f.hopAt = now + HOP_MS[f.kind] * (0.85 + rng() * 0.3);
    if (f.kind === 'cherry') {
      const cells = fruitCells(world, true, 2);
      if (cells.length === 0) continue;
      [f.c, f.r] = pick(cells, rng);
      world.fruitDirty = true;
      continue;
    }
    const free = around(f.c, f.r).filter(
      ([c, r]) => cellAt(world.grid, c, r) === FLOOR && !world.fruits.some((o) => o.c === c && o.r === r)
    );
    let to = null;
    if (f.kind === 'pine') {
      const hunters = standing(world).filter((p) => p.role === 'collect');
      const gap = (c, r) => Math.min(Infinity, ...hunters.map((p) => Math.abs(p.x - c) + Math.abs(p.y - r)));
      const here = gap(f.c, f.r);
      if (here > PINE_SIGHT) continue;
      to = free.map((cell) => [gap(cell[0], cell[1]) + rng() * 0.4, cell]).sort((a, b) => b[0] - a[0])[0];
      to = to && to[0] > here ? to[1] : null;
    } else {
      to = pick(free, rng);
    }
    if (!to) continue;
    [f.c, f.r] = to;
    world.fruitDirty = true;
  }
}

function collect(world, p, now, events) {
  const i = world.fruits.findIndex((f) => near(p, { x: f.c, y: f.r }, 0.58));
  if (i < 0) return;
  const [f] = world.fruits.splice(i, 1);
  const pts = fruitPoints(world.mode, f.kind);
  p.fruits += 1;
  world.scores[p.id] = (world.scores[p.id] || 0) + pts;
  world.points += pts;
  world.fruitDirty = true;
  if (world.mode !== 'coop') world.refill.push(now + C.RESPAWN_MS);
  events.push({ type: 'fruit', by: p.id, kind: f.kind, c: f.c, r: f.r, pts });
}

// ── Ice ─────────────────────────────────────────────────────────

/** The one button of the game. at = where the player saw themselves standing, if the server roughly agrees. */
export function useIce(world, id, now, at = null) {
  const p = world.players[id];
  if (!p || p.down || world.done || now < world.fightAt || now < p.iceAt - 60) return null; // Presses arrive a little unevenly
  if (p.role === 'catch' && now < world.catchAt) return null; // Still waiting for the head start
  const d = at?.d || p.face;
  const smash = p.role === 'catch';
  const lineFrom = ({ c, r }) => iceLine(world.grid, world.hot, isTaken(world), { c, r, d }, smash);
  const seen = at && Math.abs(at.c - p.x) + Math.abs(at.r - p.y) <= 1.3 && cellAt(world.grid, at.c, at.r) === FLOOR;
  let line = seen ? lineFrom(at) : null;
  // Seen from a cell too far back, my own body is in the way: then from where I really am
  if (!line?.cells.length) line = lineFrom(footCell(p, d));
  p.face = d;
  if (line.cells.length === 0) return null;
  p.iceAt = now + (smash ? C.SMASH_COOLDOWN_MS : C.ICE_COOLDOWN_MS);
  setLine(world, line);
  return { type: 'ice', by: id, make: line.make, cells: line.cells };
}

function setLine(world, { make, cells }) {
  for (const [c, r] of cells) world.grid[cellIndex(c, r)] = make ? ICE : FLOOR;
  world.gridDirty = true;
}

// ── Monsters ────────────────────────────────────────────────────

const freeWays = (world, m) => around(Math.round(m.x), Math.round(m.y)).filter(([c, r]) => cellAt(world.grid, c, r) === FLOOR);

function nearestPlayer(world, m) {
  let best = null;
  for (const p of standing(world)) {
    const gap = Math.abs(p.x - m.x) + Math.abs(p.y - m.y);
    if (!best || gap < best.gap) best = { p, gap };
  }
  return best?.p || null;
}

/** Somebody straight ahead with nothing in between? Returns the direction or 0. */
function sees(world, m) {
  const c = Math.round(m.x);
  const r = Math.round(m.y);
  const people = standing(world);
  for (let d = 1; d <= 4; d++) {
    for (let k = 1; k <= 8; k++) {
      const cc = c + DIRS[d].x * k;
      const rr = r + DIRS[d].y * k;
      if (cellAt(world.grid, cc, rr) !== FLOOR) break;
      if (people.some((p) => Math.round(p.x) === cc && Math.round(p.y) === rr)) return d;
    }
  }
  return 0;
}

/** Decides where a monster standing on a cell goes next: a direction, or 0 to wait. */
function decide(world, m, now, rng, events) {
  const c = Math.round(m.x);
  const r = Math.round(m.y);
  const ways = freeWays(world, m);
  const open = (d) => ways.some((w) => w[2] === d);
  const back = m.d ? ((m.d + 1) % 4) + 1 : 0;
  const wander = () => {
    const turns = ways.filter((w) => w[2] !== back);
    return turns.length > 0 ? pick(turns, rng)[2] : ways[0]?.[2] || 0;
  };

  if (m.kind === 'bat') {
    if (now >= m.restAt) {
      m.state = 'rest';
      m.until = now + 2_400;
      m.restAt = m.until + 6_000;
      return 0;
    }
    const p = nearestPlayer(world, m);
    if (!p) return 0;
    const dx = p.x - c;
    const dy = p.y - r;
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return 0;
    return Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 2 : 4) : dy > 0 ? 3 : 1;
  }
  if (m.kind === 'roller') {
    if (m.state === 'roll') {
      if (open(m.d)) return m.d;
      const ahead = [c + DIRS[m.d].x, r + DIRS[m.d].y];
      if (cellAt(world.grid, ...ahead) === ICE) {
        setLine(world, { make: false, cells: [ahead] });
        events.push({ type: 'ice', by: null, make: false, cells: [ahead] });
      }
      m.state = 'dizzy';
      m.until = now + 1_100;
      return 0;
    }
    const d = sees(world, m);
    if (d) {
      m.d = d;
      m.state = 'wind';
      m.until = now + 480;
      return 0;
    }
    return wander();
  }
  if (m.kind === 'drill') {
    const p = nearestPlayer(world, m);
    if (p && rng() > 0.15) {
      const way = spread(world.grid, [[c, r]], (_c, _r, cell) => (cell === FLOOR ? 1 : cell === ICE ? 2.2 : Infinity));
      const d = firstStep(way, Math.round(p.x), Math.round(p.y));
      if (d && !open(d)) {
        m.d = d;
        m.state = 'drill';
        m.until = now + 600;
        return 0;
      }
      if (d) return d;
    }
    return wander();
  }
  if (open(m.d) && (m.kind === 'yeti' || rng() > 0.3)) return m.d;
  return wander();
}

function stepMob(world, m, now, dtSec, rng, events) {
  if (now < m.until) return;
  if (m.state === 'wind') {
    m.state = 'roll';
    events.push({ type: 'roll', id: m.id });
  } else if (m.state === 'drill') {
    const cell = [Math.round(m.x) + DIRS[m.d].x, Math.round(m.y) + DIRS[m.d].y];
    if (cellAt(world.grid, ...cell) === ICE) {
      setLine(world, { make: false, cells: [cell] });
      events.push({ type: 'ice', by: null, make: false, cells: [cell] });
    }
    m.state = 'walk';
  } else if (m.state === 'dizzy' || m.state === 'rest') {
    m.state = 'walk';
  }

  const rush = world.mode === 'coop' && now >= world.fightAt + C.RUSH_MS ? C.RUSH_SPEED : 1;
  let left = (m.state === 'roll' ? ROLL_SPEED : MOB_SPEED[m.kind] * rush) * dtSec;
  for (let i = 0; i < 4 && left > 1e-6; i++) {
    if (!m.to) {
      const d = decide(world, m, now, rng, events);
      if (!d) return;
      const to = [Math.round(m.x) + DIRS[d].x, Math.round(m.y) + DIRS[d].y];
      if (!inBoard(...to)) return;
      m.d = d;
      m.to = to;
    }
    const gap = Math.abs(m.to[0] - m.x) + Math.abs(m.to[1] - m.y);
    if (gap <= left) {
      [m.x, m.y] = m.to;
      m.to = null;
      left -= gap;
    } else {
      m.x += DIRS[m.d].x * left;
      m.y += DIRS[m.d].y * left;
      left = 0;
    }
  }
}

// ── Touching ────────────────────────────────────────────────────

function knock(world, p, now, evt, events) {
  p.down = true;
  p.moving = false;
  const alone = !Object.values(world.players).some((o) => o !== p && o.role === 'collect');
  p.thawAt = world.mode === 'hunt' ? now + (alone ? C.HUNT_SOLO_THAW_MS : C.HUNT_THAW_MS) : world.mode === 'ffa' ? now + C.FFA_THAW_MS : Infinity;
  events.push({ type: 'down', id: p.id, ...evt });
}

function raise(p, now, by, events) {
  p.down = false;
  p.safeUntil = now + C.SAFE_MS;
  events.push({ type: 'up', id: p.id, by });
}

function touches(world, now, events) {
  const people = Object.values(world.players);
  for (const p of people) {
    if (p.down || p.role === 'catch' || now < p.safeUntil) continue;
    const mob = world.mobs.find((m) => near(p, m, C.TOUCH));
    if (mob) {
      let lost = 0;
      if (world.mode === 'ffa') {
        lost = Math.min(C.FFA_LOSS, world.scores[p.id] || 0);
        world.scores[p.id] -= lost;
      }
      knock(world, p, now, { cause: mob.kind, lost }, events);
      continue;
    }
    const catcher = now >= world.catchAt && people.find((o) => o.role === 'catch' && near(p, o, C.TOUCH));
    if (catcher) {
      world.catches += 1;
      knock(world, p, now, { cause: 'catch', by: catcher.id }, events);
    }
  }
  for (const p of people) {
    if (!p.down) continue;
    const friend =
      world.mode !== 'ffa' && people.find((o) => o !== p && !o.down && o.role === 'collect' && near(p, o, C.RESCUE));
    if (friend) raise(p, now, friend.id, events);
    else if (now >= p.thawAt) raise(p, now, null, events);
  }
}

// ── One tick ────────────────────────────────────────────────────

/** Ids sharing the highest score. */
export function leaders(scores, ids = Object.keys(scores)) {
  const top = Math.max(...ids.map((id) => scores[id] || 0));
  return ids.filter((id) => (scores[id] || 0) === top);
}

function checkEnd(world, now, rng, events) {
  if (world.mode === 'coop') {
    if (world.fruits.length === 0) {
      if (world.wave >= world.waves.length) world.done = 'clear';
      else {
        nextWave(world, now, rng);
        events.push({ type: 'wave', wave: world.wave });
      }
    } else if (standing(world).length === 0) world.done = 'melt';
    else if (now >= world.endAt) world.done = 'timeout';
    return;
  }
  if (world.mode === 'hunt') {
    if (world.stopAt !== null && world.points > world.stopAt) world.done = 'passed';
    else if (now >= world.endAt) world.done = 'time';
    return;
  }
  if (now < world.endAt) return;
  const tied = world.last && leaders(world.scores).length > 1;
  if (!tied) world.done = 'time';
  else if (!world.overtime) {
    world.overtime = true;
    world.endAt += C.FFA_OVERTIME_MS;
    events.push({ type: 'overtime' });
  } else world.done = 'time';
}

/** Advances the board. Returns what happened; world.done is set once the stage is decided. */
export function stepIce(world, now, dtSec, rng = Math.random) {
  const events = [];
  if (world.done || now < world.fightAt) return events;

  // Two people reach for the same fruit: the first one in this list gets it, so everybody takes turns being first
  const people = Object.values(world.players);
  world.ticks += 1;
  for (let i = 0; i < people.length; i++) {
    const p = people[(i + world.ticks) % people.length];
    if (p.down) continue;
    const speed = p.role === 'catch' ? C.CATCHER_SPEED : C.SPEED;
    const held = p.role === 'catch' && now < world.catchAt;
    const walked = held ? 0 : walk(p, p.d, p.d2, speed * dtSec, world.grid, []);
    p.moving = walked > 0;
    if (!held && (walked || p.d)) p.face = walked || p.d;
    if (p.role === 'collect') collect(world, p, now, events);
  }
  hopFruits(world, now, rng);
  while (world.refill.length > 0 && now >= world.refill[0]) {
    world.refill.shift();
    if (!addFruit(world, now, rng)) world.refill.push(now + 500); // No room now is no reason to lose it
  }
  for (const m of world.mobs) stepMob(world, m, now, dtSec, rng, events);
  // The last fruit wins the level even if a monster arrives in the same instant
  if (world.mode !== 'coop' || world.fruits.length > 0) touches(world, now, events);
  if (world.overtime && leaders(world.scores).length === 1) world.done = 'time';
  else checkEnd(world, now, rng, events);
  return events;
}

/** Somebody left for good (co-op and ffa; in a hunt the computer takes over). */
export function removePlayer(world, id) {
  delete world.players[id];
  delete world.scores[id];
}

const round3 = (v) => Math.round(v * 1000) / 1000;

/** What travels to the pages. The grid and the fruit only when they changed, unless full. */
export function packIce(world, now, full = false) {
  const players = {};
  for (const [id, p] of Object.entries(world.players)) {
    players[id] = {
      x: round3(p.x),
      y: round3(p.y),
      d: p.d,
      d2: p.d2,
      face: p.face,
      moving: p.moving,
      down: p.down,
      thawMs: p.down && Number.isFinite(p.thawAt) ? Math.max(0, p.thawAt - now) : 0,
      safeMs: Math.max(0, p.safeUntil - now),
      seq: p.seq,
      ...(full ? { role: p.role, team: p.team, color: p.color } : {}),
    };
  }
  const out = {
    t: now,
    players,
    mobs: world.mobs.map((m) => ({ id: m.id, kind: m.kind, x: round3(m.x), y: round3(m.y), d: m.d, state: m.state })),
    scores: world.scores,
    points: world.points,
    endAt: world.endAt,
  };
  if (full || world.gridDirty) out.grid = world.grid.join('');
  if (full || world.fruitDirty) {
    out.fruits = world.fruits.map((f) => [f.id, f.kind, f.c, f.r]);
    out.wave = world.wave;
  }
  world.gridDirty = false;
  world.fruitDirty = false;
  return out;
}
