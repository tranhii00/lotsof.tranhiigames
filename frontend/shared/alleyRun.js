// One run through the alley, a step of 1/60 s at a time and one runner at a time: runners never touch each other, so
// everybody has a clock of their own. The page steps its own runner at once and the server repeats the same steps.
import { COLS, DT, POT, ROWS, atGoal, compile, fellDown, hazardAt, newRunner, potAt, stepRunner, touches, waveAt } from './alleyRules.js';

const NEVER = -1e6;
const TUMBLE = 55; // Steps between falling and coming back as a ghost
const STATES = ['run', 'dead', 'home', 'late'];

/** limit: steps until the van leaves. fell: the step at which each hanging pot was set off last. */
export function newRun(level, pieces, limit) {
  const world = compile(level, pieces);
  return { level, world, limit, fell: world.pots.map(() => NEVER) };
}

export const newRacer = (level, id, lane) => ({
  ...newRunner(level, lane),
  id,
  state: 'run', // 'run' | 'dead' | 'home' | 'late'
  tick: 0,
  keys: 0,
  gone: 0, // The step at which it stopped running
  hit: -1, // Index of the thing that got it, -1 for a fall of its own
  ghost: false,
  place: 0,
});

export const potNow = (run, k, tick) => potAt(run.world.pots[k], (tick - run.fell[k]) * DT);

/** Somebody at step n sets off pot k. The earliest one counts, in whatever order the news arrives. */
export function setOff(run, k, n) {
  const since = (n - run.fell[k]) * DT;
  const { cycle } = run.world.pots[k];
  if (since >= 0 ? since < cycle : -since >= cycle) return false;
  run.fell[k] = n;
  return true;
}

function pots(run, r, n, out) {
  const { world } = run;
  let hit = -1;
  for (let k = 0; k < world.pots.length; k++) {
    const pot = world.pots[k];
    const now = potNow(run, k, n);
    if (now.state === 'hang') {
      const under = Math.abs(r.x - pot.x) < POT.near && r.y > pot.y && Math.floor(r.y - 0.5) <= pot.floor;
      if ((under || (pot.blown[world.shut ? 1 : 0] && waveAt(n * DT) === 'blow')) && !run.quiet && setOff(run, k, n)) out?.push({ k: 'shake', id: r.id, x: pot.x, y: pot.y });
    } else if (now.state === 'fall' && touches(r, pot.x, now.y - 0.35, POT.half)) hit = pot.i;
  }
  return hit;
}

/** Whoever is out floats around until the others are done. */
function haunt(r, keys, n, out) {
  if (n - r.gone < TUMBLE) return;
  const jump = (keys & 4) !== 0;
  if (!r.ghost) {
    Object.assign(r, { ghost: true, x: Math.max(1, Math.min(COLS - 1, r.x)), y: Math.min(ROWS - 1, r.y), vx: 0, vy: -4, held: jump });
  }
  const dir = (keys & 2 ? 1 : 0) - (keys & 1 ? 1 : 0);
  if (dir) r.face = dir;
  const glide = (v, to, by) => (v < to ? Math.min(to, v + by) : Math.max(to, v - by));
  r.vx = glide(r.vx, dir * 6.5, 22 * DT);
  r.vy = glide(r.vy, jump ? -5.5 : 1.3, 17 * DT);
  r.x = Math.max(0.6, Math.min(COLS - 0.6, r.x + r.vx * DT));
  r.y = Math.max(1.5, Math.min(ROWS - 0.6, r.y + r.vy * DT));
  if (jump && !r.held) out?.push({ k: 'boo', id: r.id, x: r.x, y: r.y });
  r.held = jump;
}

function stop(r, state, n) {
  r.state = state;
  r.gone = n;
}

/** The next step of one runner. out: collects what happened, as { k, id, x, y }. */
export function stepRun(run, r, keys, out) {
  const n = ++r.tick;
  r.keys = keys;
  if (r.state === 'dead') haunt(r, keys, n, out);
  if (r.state !== 'run') return;
  const { world } = run;
  stepRunner(r, keys, world, (n - 1) * DT);
  if (r.did) out?.push({ k: r.did, id: r.id, x: r.x, y: r.y });
  let hit = hazardAt(r, world, n * DT);
  if (hit < 0 && world.pots.length) hit = pots(run, r, n, out);
  const fell = hit < 0 && fellDown(r);
  if (fell && r.shove > 0) hit = r.shover;
  if (hit >= 0 || fell) {
    stop(r, 'dead', n);
    r.hit = hit;
    const piece = world.pieces[hit];
    out?.push({ k: 'dead', id: r.id, x: r.x, y: r.y, item: fell ? 'fall' : piece.item, by: piece?.by || null });
  } else if (atGoal(r, run.level)) {
    stop(r, 'home', n);
    out?.push({ k: 'home', id: r.id, x: r.x, y: r.y });
  } else if (n >= run.limit) {
    stop(r, 'late', n);
    out?.push({ k: 'left', id: r.id });
  }
}

/** Gives everybody at the van their place. first(id): smaller goes first when two arrive in the same step. */
export function placeHome(runners, first) {
  const home = runners.filter((r) => r.state === 'home').sort((a, b) => a.gone - b.gone || first(a.id) - first(b.id));
  home.forEach((r, i) => (r.place = i + 1));
  return home.length;
}

// ── On the way between server and page ──────────────────────────
const m = (v) => Math.round(v * 1000);
export const TICK_AT = 0;

export const packRacer = (r) => [
  r.tick, STATES.indexOf(r.state), m(r.x), m(r.y), m(r.vx), m(r.vy), r.ground, r.wall, m(r.coyote), m(r.buffer), m(r.lock), m(r.off), m(r.hole),
  (r.held ? 1 : 0) + (r.rising ? 2 : 0) + (r.ladder ? 4 : 0) + (r.ghost ? 8 : 0) + (r.face > 0 ? 16 : 0), r.zip, r.keys, r.gone, r.hit, r.shover, m(r.shove),
];

export function unpackRacer(p, r) {
  [r.tick, r.state, r.x, r.y, r.vx, r.vy, r.ground, r.wall, r.coyote, r.buffer, r.lock, r.off, r.hole] = p;
  r.state = STATES[r.state] || 'run';
  for (const key of ['x', 'y', 'vx', 'vy', 'coyote', 'buffer', 'lock', 'off', 'hole']) r[key] /= 1000;
  const flags = p[13];
  Object.assign(r, { held: (flags & 1) > 0, rising: (flags & 2) > 0, ladder: (flags & 4) > 0, ghost: (flags & 8) > 0, face: flags & 16 ? 1 : -1 });
  [r.zip, r.keys, r.gone, r.hit, r.shover, r.shove] = p.slice(14);
  r.shove /= 1000;
  r.burnt = -1;
  return r;
}

/** Is what the page worked out the same as what the server says? */
export const sameRacer = (a, b) =>
  a.state === b.state && a.ghost === b.ghost && a.zip === b.zip && Math.abs(a.x - b.x) < 0.03 && Math.abs(a.y - b.y) < 0.03 && Math.abs(a.vx - b.vx) < 0.15 && Math.abs(a.vy - b.vy) < 0.15;
