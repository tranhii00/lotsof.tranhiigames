// The whole game of "Rối Gỗ Bắn Cung": wooden puppets on joints, arrows, rounds and waves.
// The server runs it for online matches and the page runs the very same code for one player.
//
// A puppet is 11 points held together by sticks (Verlet integration with distance constraints, see T. Jakobsen,
// "Advanced Character Physics", GDC 2001). While it stands, every point is also pulled towards one pose, so hits make it
// wobble. A hit in the head, in the legs or a heavy one knocks it over: the pull stops, only the sticks are left, and it
// rolls about until its player lets it stand up again. A limb that was hit hangs loose and stays weak for a while.
import {
  ARENA,
  ARROWS,
  BLESSINGS,
  BLESSING_IDS,
  BOSS_IDS,
  FOES,
  GIFT_IDS,
  MAPS,
  PERCHES,
  PERCH_IDS,
  POSE,
  SPECIAL_IDS,
  arrowIndex,
} from './archerData.js';

export const STEP_S = 1 / 60;
export const KEY_LEFT = 1;
export const KEY_RIGHT = 2;
export const KEY_JUMP = 4;
export const ALL_KEYS = 7;

export const TUNE = {
  HP: 100,
  GRAVITY: 10, // Arrows
  FALL: 17, // Puppets
  SPEED: [9.5, 22], // Arrow speed for the weakest and the full draw
  DRAW_S: 0.62,
  NOCK_S: 0.24,
  DAMAGE: 24,
  HEAD: 1.9,
  LIMB: 0.6,
  WALK: 2.3,
  JUMP: 6.2,
  SWIM_HP: 25, // Price of a bath
  SWIM_S: 1.1,
  READY_S: 2,
  ROUND_END_S: 2.6,
  FLOOD_AFTER_S: 45,
  FLOOD_S: 14,
  FLOOD_HP: 9, // Per second once everybody stands in the water
  BLESSING_S: 15,
  LAST_WAVE_PAUSE_S: 1.2,
  SORE_S: 5, // How long an arm or a leg stays weak after a hit
  LIMP_S: 0.55, // The first part of that time it just hangs
  DIZZY_S: 0.9, // After a hit in the head: neither draws nor gets up
  DOWN_S: 0.45, // Before this nobody can get up
  LIE_S: 2.8, // After this a puppet gets up by itself
  FRESH_S: 1, // Just got up: not so easy to knock over again
};

// ── Skeleton ────────────────────────────────────────────────────
export const HEAD = 0;
export const NECK = 1;
export const HIP = 2;
export const ELBOW_BOW = 3;
export const HAND_BOW = 4;
export const ELBOW_STRING = 5;
export const HAND_STRING = 6;
export const KNEE_FRONT = 7;
export const FOOT_FRONT = 8;
export const KNEE_BACK = 9;
export const FOOT_BACK = 10;
export const POINTS = 11;

const NECK_L = 0.33;
const TORSO_L = 0.52;
const ARM_L = 0.3;
const LEG_L = 0.4;
export const HEAD_R = 0.27;

/** [from, to, length, radius for hits]: also what arrows can stick in. */
export const BONES = [
  [HEAD, NECK, NECK_L, HEAD_R],
  [NECK, HIP, TORSO_L, 0.18],
  [NECK, ELBOW_BOW, ARM_L, 0.08],
  [ELBOW_BOW, HAND_BOW, ARM_L, 0.08],
  [NECK, ELBOW_STRING, ARM_L, 0.08],
  [ELBOW_STRING, HAND_STRING, ARM_L, 0.08],
  [HIP, KNEE_FRONT, LEG_L, 0.1],
  [KNEE_FRONT, FOOT_FRONT, LEG_L, 0.1],
  [HIP, KNEE_BACK, LEG_L, 0.1],
  [KNEE_BACK, FOOT_BACK, LEG_L, 0.1],
];
// [spring, damping] pulling each point to its pose; loose ones wobble longer
const MUSCLE = Array.from({ length: POINTS }, (_, i) => (i === HEAD ? [0.13, 0.86] : i <= HIP ? [0.2, 0.82] : i <= HAND_STRING ? [0.27, 0.76] : [0.3, 0.72]));

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, k) => a + (b - a) * k;

/** The middle joint of two bones of length l between a and b; side chooses which way it bends. */
function joint(ax, ay, bx, by, l, side) {
  const dx = bx - ax;
  const dy = by - ay;
  const d = Math.hypot(dx, dy) || 1e-6;
  const out = Math.sqrt(Math.max(0, l * l - (d * d) / 4)) * side;
  return [ax + dx / 2 - (dy / d) * out, ay + dy / 2 + (dx / d) * out];
}

/** Shortens the way from a to b to at most len. */
function reach(ax, ay, bx, by, len) {
  const d = Math.hypot(bx - ax, by - ay);
  const k = d > len ? len / d : 1;
  return [ax + (bx - ax) * k, ay + (by - ay) * k];
}

/** Both arms holding a bow that points along aim, seen from the neck. put(point, [x, y]) takes the result. */
function bowArms(put, neck, aim, pull) {
  const cos = Math.cos(aim);
  const sin = Math.sin(aim);
  const f = cos >= 0 ? 1 : -1;
  const len = ARM_L * 2;
  const back = len * (0.8 - pull * 0.92);
  const bow = [neck[0] + cos * len * 0.94, neck[1] + sin * len * 0.94];
  const string = [neck[0] + cos * back, neck[1] + sin * back + 0.02];
  put(HAND_BOW, bow);
  put(ELBOW_BOW, joint(neck[0], neck[1], bow[0], bow[1], ARM_L, -f));
  put(HAND_STRING, string);
  put(ELBOW_STRING, joint(neck[0], neck[1], string[0], string[1], ARM_L, f));
}

/**
 * Where all points want to be, as a flat array [x0, y0, x1, ...] around (rx, ry), the spot under the puppet.
 * o: { aim, pull, size, crouch (how far the hip hangs), body (lean, radians to the right), ground (tilt of the floor), stride (radians), walking 0..1, air 0..1 }
 */
export function poseOf(o, rx = 0, ry = 0) {
  const s = o.size || 1;
  const f = Math.cos(o.aim) >= 0 ? 1 : -1;
  const body = o.body || 0;
  const cb = Math.cos(-body);
  const sb = Math.sin(-body);
  // The body turns around the spot it stands on
  const turn = (x, y) => [x * cb - y * sb, x * sb + y * cb];
  const out = new Array(POINTS * 2);
  const put = (i, [x, y]) => {
    out[i * 2] = rx + x * s;
    out[i * 2 + 1] = ry + y * s;
  };

  const breathe = Math.sin((o.time || 0) * 2.4) * 0.012;
  const hip = turn(POSE.hip[0] * f, POSE.hip[1] + breathe * 0.5 - (o.walking || 0) * 0.03 - (o.crouch || 0));
  const up = (POSE.tilt + (o.crouch || 0) * 0.9) * f + body;
  const neck = [hip[0] + Math.sin(up) * TORSO_L, hip[1] + Math.cos(up) * TORSO_L];
  // Heads look where the bow points, but stay roughly on top of the neck
  const nod = up * 0.6;
  const head = [neck[0] + Math.sin(nod) * NECK_L, neck[1] + Math.cos(nod) * NECK_L];
  put(HIP, hip);
  put(NECK, neck);
  put(HEAD, head);

  bowArms(put, neck, o.aim, o.pull || 0);
  const cg = Math.cos(o.ground || 0);
  const sg = Math.sin(o.ground || 0);
  const onFloor = (x, y) => [x * cg - y * sg, x * sg + y * cg];

  const feet = [[FOOT_FRONT, KNEE_FRONT, POSE.feet[0], 0], [FOOT_BACK, KNEE_BACK, POSE.feet[1], Math.PI]];
  for (const [foot, knee, spot, phase] of feet) {
    const a = (o.stride || 0) + phase;
    const w = o.walking || 0;
    const air = o.air || 0;
    const lift = Math.max(0, Math.cos(a)) * 0.14 * w + air * (phase ? 0.12 : 0.26);
    const [fx, fy] = reach(hip[0], hip[1], ...onFloor(spot[0] * f * (1 - w * 0.4) + Math.sin(a) * 0.24 * w, spot[1] + lift), LEG_L * 2);
    put(foot, [fx, fy]);
    put(knee, joint(hip[0], hip[1], fx, fy, LEG_L, f));
  }
  return out;
}

export function arrowSpeed(pull, arrow = 0) {
  return lerp(TUNE.SPEED[0], TUNE.SPEED[1], clamp(pull, 0, 1)) * (ARROWS[arrow]?.speed || 1);
}

// ── Perches ─────────────────────────────────────────────────────

/** Middle of the surface and its tilt at time t. flood 0..1 sinks every perch below the water. */
export function perchAt(perch, t, flood = 0) {
  const kind = PERCHES[perch.kind];
  const m = kind.move ? kind.move(t + perch.phase) : { x: 0, y: 0, a: 0 };
  const dir = perch.mirror ? -1 : 1;
  const y = perch.y + m.y;
  return { x: perch.x + m.x * dir, y: flood ? lerp(y, -0.55, flood) : y, a: m.a * dir };
}

const makePerch = (kind, x, y, phase = 0, mirror = false) => {
  const [lo, hi] = PERCHES[kind].y;
  return { kind, x, y: clamp(y, lo, hi), phase, mirror };
};

const LOW = ['choi', 'be', 'rua', 'cot', 'du', 'mai', 'con'];
const HIGH = ['choi', 'cot', 'du', 'mai', 'may'];
const pick = (rng, list) => list[Math.floor(rng() * list.length)];

/** Places for a match of people against people. Both sides always get the same kind, mirrored. */
export function versusPerches(order, teams, rng, wanted = 'random') {
  const n = order.length;
  const choose = (list) => (wanted !== 'random' && PERCHES[wanted] ? wanted : pick(rng, list));
  const phase = rng() * 9;
  const low = choose(LOW);
  const high = choose(HIGH);
  const lowY = 1.2 + rng() * 1.4;
  if (n <= 2) {
    const any = choose([...new Set([...LOW, ...HIGH])]);
    const y = 1.3 + rng() * 3.4;
    const gap = rng() * 1.6;
    return [makePerch(any, 2.8 + gap, y, phase), makePerch(any, ARENA.W - 2.8 - gap, y, phase, true)].slice(0, n);
  }
  if (n === 3) return [makePerch(low, 2.7, lowY, phase), makePerch(high, 10, 5.4, phase), makePerch(low, ARENA.W - 2.7, lowY, phase, true)];
  const spots = teams
    ? [makePerch(low, 2.5, lowY, phase), makePerch(high, 5.4, 5.2, phase), makePerch(high, ARENA.W - 5.4, 5.2, phase, true), makePerch(low, ARENA.W - 2.5, lowY, phase, true)]
    : [makePerch(low, 2.3, lowY, phase), makePerch(high, 7.2, 5.2, phase), makePerch(high, ARENA.W - 7.2, 5.2, phase, true), makePerch(low, ARENA.W - 2.3, lowY, phase, true)];
  return spots;
}

// ── State ───────────────────────────────────────────────────────

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makePuppet(who, perch, facing) {
  const foe = who.foe ? FOES[who.foe] : null;
  const maxHp = who.hp ?? TUNE.HP;
  return {
    id: who.id,
    team: who.team,
    name: who.name,
    avatar: who.avatar || null,
    foe: who.foe || null,
    bot: Boolean(who.bot),
    skill: who.skill || (foe ? { err: foe.err, react: foe.react } : null),
    size: who.size ?? foe?.size ?? 1,
    special: arrowIndex(who.special),
    perch,
    // Balance and position on the perch
    ox: 0, vx: 0, oy: 0, vy: 0, lean: 0, leanV: 0, facing,
    stride: 0, walking: 0,
    state: 'up', // 'up' | 'down' | 'swim' | 'dead'
    timer: 0, wake: 1,
    hp: maxHp, maxHp,
    stamina: 100, rage: who.rage ?? 0, shield: 0, frozen: 0, haste: 0, safe: 0, shoved: 0,
    sore: [0, 0, 0, 0], // Seconds left for bow arm, string arm, front leg, back leg
    dizzy: 0, fresh: 0, crouch: 0,
    rise: false, // Wants to get up as soon as it can
    touch: -1, // The perch it touches while it lies about
    keys: 0, jumpHeld: false, aim: facing > 0 ? 0.25 : Math.PI - 0.25, power: 0, drawing: false, pull: 0, nock: 0, armed: false,
    shots: 0, dealt: 0, heads: 0, kills: 0, baths: 0,
    mods: { draw: 1, dmg: (foe?.dmg ?? 1) * (who.anger ?? 1), head: 1, regen: 1, knock: 1, steady: 1, rage: 1, sap: 0, twin: false, ward: false, armor: foe?.armor ?? 1, foeRage: foe?.rage ?? 0, ...(foe?.draw ? { draw: foe.draw } : {}) },
    blessings: {},
    p: null, // Points now and one step ago
    q: null,
    memo: {},
  };
}

const poseArgs = (p, floor, time) => ({
  aim: p.aim,
  pull: p.pull,
  size: p.size,
  crouch: p.crouch,
  body: p.lean - floor.a * (PERCHES[floor.kind]?.follow || 0),
  ground: floor.a,
  stride: p.stride,
  walking: p.walking,
  air: clamp(p.oy * 3, 0, 1),
  time,
});

function rootOf(p, floor) {
  return [floor.x + Math.cos(floor.a) * p.ox, floor.y + Math.sin(floor.a) * p.ox + p.oy];
}

function placePuppet(state, p, drop = 0) {
  const floor = state.floors[p.perch];
  Object.assign(p, { ox: 0, vx: 0, oy: drop, vy: 0, lean: 0, leanV: 0, state: 'up', timer: 0, wake: 1, pull: 0, drawing: false, frozen: 0, sore: [0, 0, 0, 0], dizzy: 0, fresh: 0, crouch: 0, rise: false, touch: -1 });
  p.p = poseOf(poseArgs(p, floor, state.time), ...rootOf(p, floor));
  p.q = [...p.p];
}

const floorsOf = (state) => state.perches.map((pc) => ({ ...perchAt(pc, state.time, state.flood), kind: pc.kind }));

/** Puts everybody on new places. entries: [{ who | puppet, perch }] */
function setStage(state, puppets, perches) {
  state.perches = perches;
  state.floors = floorsOf(state);
  state.puppets = puppets;
  state.arrows = [];
  state.lanterns = [];
  state.lanternIn = 4 + state.rng() * 3;
  state.rev += 1;
  for (const p of puppets) placePuppet(state, p);
}

const teamAlive = (state, team) => state.puppets.some((p) => p.team === team && p.state !== 'dead');

function setPhase(state, phase, seconds) {
  state.phase = phase;
  state.phaseLeft = seconds;
}

/**
 * mode 'duel': rounds between people (roster: [{ id, team, name, avatar }]), first to `target`.
 * mode 'waves': everybody against endless waves. mode 'stage': the same with a fixed list of waves in `script`.
 */
export function createArcherState({ mode = 'duel', roster, seed = 1, target = 3, scores = {}, map = 0, perch = 'random', wind = true, gifts = true, script = null, wave = 0, saved = null }) {
  const state = {
    mode,
    rng: mulberry32(seed),
    roster,
    target,
    scores: { ...scores },
    map,
    perchWish: perch,
    windOn: wind,
    giftsOn: gifts,
    script,
    time: 0,
    tick: 0,
    round: 0,
    wave,
    points: saved?.points || 0,
    saved: saved?.people || {},
    rev: 0,
    nextId: 1,
    wind: 0,
    special: null, // The special arrow of this round, the same one for all people
    flood: 0,
    fightS: 0,
    phase: 'ready',
    phaseLeft: TUNE.READY_S,
    winner: null,
    offers: {},
    gone: {}, // Ids of people who gave up
    perches: [],
    floors: [],
    puppets: [],
    arrows: [],
    lanterns: [],
    events: [],
  };
  if (mode === 'duel') startRound(state);
  else startWave(state);
  return state;
}

function newWind(state, strength = 1) {
  if (!state.windOn) return 0;
  const w = (state.rng() * 2 - 1) * 2.6 * strength;
  return Math.abs(w) < 0.5 ? 0 : Math.round(w * 10) / 10;
}

/** One special arrow for everybody, never the same twice in a row. */
function drawSpecial(state) {
  state.special = pick(state.rng, SPECIAL_IDS.filter((id) => id !== state.special));
}

function startRound(state) {
  state.round += 1;
  drawSpecial(state);
  if (state.round > 1) state.map = (state.map + 1) % MAPS.length; // Every round somewhere else
  state.flood = 0;
  state.fightS = 0;
  state.winner = null;
  const people = state.roster.filter((r) => !state.gone[r.id]);
  const teams = new Set(people.map((r) => r.team)).size < people.length;
  let order = people;
  if (teams) {
    const sides = [...new Set(people.map((r) => r.team))].map((t) => people.filter((r) => r.team === t));
    if (state.round % 2 === 0) for (const side of sides) side.reverse();
    // Seats go low, high, high, low
    order = people.length === 4 ? [sides[0][0], sides[0][1] ?? sides[1][2], sides[1][1] ?? sides[0][2], sides[1][0]].filter(Boolean) : [...sides[0], ...sides[1]];
  } else {
    const shift = (state.round - 1) % people.length;
    order = people.map((_, i) => people[(i + shift) % people.length]);
  }
  state.wind = newWind(state, Math.min(1, 0.4 + state.round * 0.15));
  const perches = versusPerches(order.map((r) => r.id), teams, state.rng, state.perchWish);
  const puppets = order.map((who, i) => {
    const before = state.puppets.find((p) => p.id === who.id);
    const p = makePuppet({ ...who, special: state.special, rage: Math.min(60, before?.rage ?? 0) }, i, perches[i].x < ARENA.W / 2 ? 1 : -1);
    for (const key of ['dealt', 'heads', 'kills', 'baths', 'shots']) p[key] = before?.[key] ?? 0;
    return p;
  });
  setStage(state, puppets, perches);
  setPhase(state, 'ready', TUNE.READY_S);
  state.events.push({ k: 'setup' });
}

// ── Waves ───────────────────────────────────────────────────────

const HERO_SPOTS = [[2.6, 1.6], [5.6, 4.2], [2.1, 5.4], [7, 1.2]];
const FOE_SPOTS = [[17, 1.6], [13.6, 4.7], [17.4, 5.4], [11.6, 1.3]];

/** What stands on the other side in wave n (from 1), in endless mode. */
export function waveFoes(n, people, rng) {
  if (n % 5 === 0) {
    const boss = BOSS_IDS[(n / 5 - 1) % BOSS_IDS.length];
    const helpers = Math.min(3, Math.floor(n / 10) + (people > 2 ? 1 : 0));
    return [boss, ...Array.from({ length: helpers }, () => pick(rng, ['lanh', 'nhanh', 'thay']))];
  }
  const count = Math.min(4, 1 + Math.floor(n / 4) + Math.floor((people - 1) / 2) - (n > 5 && rng() < 0.35 ? 1 : 0));
  const pool = ['tapsu', 'tapsu', ...(n >= 2 ? ['lanh', 'lanh'] : []), ...(n >= 3 ? ['nhanh'] : []), ...(n >= 4 ? ['giap'] : []), ...(n >= 6 ? ['thay'] : []), ...(n >= 7 ? ['xathu'] : [])];
  return Array.from({ length: Math.max(1, count) }, () => pick(rng, n >= 6 ? pool.slice(2) : pool));
}

function startWave(state) {
  state.wave += 1;
  drawSpecial(state);
  state.fightS = 0;
  const n = state.wave;
  const plan = state.script?.[n - 1] || null;
  const rng = state.rng;
  const people = state.roster.filter((r) => !state.gone[r.id]);
  const oldPerches = state.perches;
  const keep = !plan?.moveHeroes && n % 3 !== 1 && oldPerches.length > 0;
  if (n % 5 === 1 && !state.script) state.map = (state.map + (n > 1 ? 1 : 0)) % MAPS.length;
  state.wind = plan ? plan.wind || 0 : n < 3 ? 0 : newWind(state, Math.min(1, n / 10));

  const perches = [];
  const puppets = [];
  const wish = PERCHES[state.perchWish] ? state.perchWish : null;
  people.forEach((who, i) => {
    const before = state.puppets.find((p) => p.id === who.id);
    const [x, y] = plan?.heroSpot && i === 0 ? plan.heroSpot : HERO_SPOTS[i];
    const kind = plan?.hero || wish || pick(rng, i % 2 ? HIGH : LOW);
    // Whoever ended the last wave on somebody else's perch goes back to its own
    perches.push(keep && before ? oldPerches[before.home] : makePerch(kind, x, y, rng() * 9));
    const p = before || makePuppet(who, i, 1);
    if (!before && state.saved[who.id]) restoreHero(p, state.saved[who.id]);
    p.perch = i;
    p.home = i;
    p.special = arrowIndex(state.special);
    if (before?.state === 'dead') p.hp = Math.round(p.maxHp * 0.5);
    if (p.mods.ward) p.shield = 1;
    puppets.push(p);
  });

  const foes = plan ? plan.foes : waveFoes(n, people.length, rng).map((kind) => ({ kind }));
  const spots = [...FOE_SPOTS];
  if (!plan) for (let i = spots.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [spots[i], spots[j]] = [spots[j], spots[i]];
  }
  const late = Math.max(0, n - 5);
  const grow = plan ? 1 : 1 + late * 0.04 + (late / 14) ** 2 + (people.length - 1) * (0.3 + late * 0.03);
  const anger = plan ? 1 : (people.length > 1 ? 1 : 0.74) * (Math.min(1, 0.6 + n * 0.035) + late * 0.025);
  foes.forEach((foe, i) => {
    const base = FOES[foe.kind];
    const [x, y] = foe.at || spots[i % spots.length];
    const wide = base.boss ? ['choi', 'be', 'mai'] : y > 3.5 ? HIGH : LOW;
    perches.push(makePerch(foe.perch || pick(rng, wide), x, y, rng() * 9, true));
    const special = base.special === true ? pick(rng, SPECIAL_IDS) : foe.special || base.special;
    puppets.push(
      makePuppet(
        {
          id: `foe${n}_${i}`,
          team: 'E',
          name: base.name,
          anger: anger * (foe.dmg || 1),
          foe: foe.kind,
          bot: true,
          special,
          hp: Math.round((foe.hp || base.hp) * grow),
          skill: { err: base.err * (foe.err || (plan ? 1 : Math.max(0.55, 1.1 - n * 0.025))), react: base.react * (foe.react || 1) },
        },
        perches.length - 1,
        -1
      )
    );
  });
  setStage(state, puppets, perches);
  setPhase(state, 'ready', n === 1 ? TUNE.READY_S : 1.5);
  state.events.push({ k: 'setup' });
}

/** What must survive a restart of the server between two waves. */
export function saveHeroes(state) {
  const people = {};
  for (const p of state.puppets) if (p.team === 'P') people[p.id] = { hp: p.state === 'dead' ? Math.round(p.maxHp * 0.5) : Math.round(p.hp), blessings: p.blessings };
  return { points: state.points, people };
}

function restoreHero(p, saved) {
  for (const [id, times] of Object.entries(saved.blessings || {})) for (let i = 0; i < times; i++) bless(p, id);
  p.hp = clamp(saved.hp ?? p.maxHp, 1, p.maxHp);
}

function bless(p, id) {
  const m = p.mods;
  p.blessings[id] = (p.blessings[id] || 0) + 1;
  if (id === 'gan') m.draw *= 1.22;
  else if (id === 'nhon') m.dmg *= 1.18;
  else if (id === 'mat') m.head *= 1.3;
  else if (id === 'tim') {
    p.maxHp += 25;
    p.hp += 25;
  } else if (id === 'thuoc') p.hp = Math.min(p.maxHp, p.hp + 60);
  else if (id === 'phoi') m.regen *= 1.35;
  else if (id === 're') m.steady *= 0.6;
  else if (id === 'nhua') m.sap += 4;
  else if (id === 'nong') m.rage *= 1.4;
  else if (id === 'doi') m.twin = true;
  else if (id === 'bua') m.ward = true;
  else if (id === 'hat') m.knock *= 1.6;
}

function offerBlessings(state) {
  state.offers = {};
  for (const p of state.puppets) {
    if (p.team !== 'P' || state.gone[p.id]) continue;
    const hurt = p.hp < p.maxHp * 0.55;
    const pool = BLESSING_IDS.filter((id) => (p.blessings[id] || 0) < BLESSINGS[id].max && (id !== 'thuoc' || hurt));
    const three = [];
    while (three.length < 3 && pool.length) three.push(pool.splice(Math.floor(state.rng() * pool.length), 1)[0]);
    state.offers[p.id] = { options: three, picked: three.length ? null : 'full' }; // Owns everything there is
  }
  setPhase(state, 'bless', TUNE.BLESSING_S);
  state.events.push({ k: 'offers', offers: offersOf(state) });
}

export const offersOf = (state) => Object.fromEntries(Object.entries(state.offers).map(([id, o]) => [id, { ...o }]));

/** True when the choice counted. */
export function pickBlessing(state, id, choice) {
  const offer = state.offers[id];
  const p = state.puppets.find((x) => x.id === id);
  if (state.phase !== 'bless' || !offer || offer.picked || !p || !offer.options.includes(choice)) return false;
  offer.picked = choice;
  bless(p, choice);
  state.events.push({ k: 'offers', offers: offersOf(state) });
  return true;
}

// ── Input ───────────────────────────────────────────────────────

const byId = (state, id) => state.puppets.find((p) => p.id === id);

/** How far this puppet can bend its bow right now, 0..1. */
export const maxPull = (p) => Math.min(0.4 + p.stamina / 30, (p.sore[1] > 0 ? 0.75 : 1) * (p.state === 'down' ? 0.8 : 1));
const limp = (p, limb) => p.sore[limb] > TUNE.SORE_S - TUNE.LIMP_S;
/** Upright or lying about: both can shoot. */
const canDraw = (p) => (p.state === 'up' || p.state === 'down') && p.frozen <= 0 && p.dizzy <= 0 && !limp(p, 0) && !limp(p, 1);

/** input: { k: keys, a: aim, p: wanted power 0..1, d: drawing, x: special arrow armed } */
export function setInput(state, id, { k, a, p: power, d, x }) {
  const p = byId(state, id);
  if (!p || p.state === 'dead') return;
  if (k !== undefined) p.keys = k;
  if (a !== undefined) p.aim = a;
  if (power !== undefined) p.power = clamp(power, 0, 1);
  if (d !== undefined) p.drawing = Boolean(d);
  if (x !== undefined) p.armed = Boolean(x) && p.rage >= 100;
}

export function releaseInput(state, id) {
  const p = byId(state, id);
  if (p) Object.assign(p, { keys: 0, drawing: false, power: 0, pull: 0 });
}

/** Lets go of the string. Returns whether an arrow left the bow. */
export function shoot(state, id, aim, power) {
  const p = byId(state, id);
  if (!p || !canDraw(p) || state.phase !== 'fight' || p.nock > 0) return false;
  if (Number.isFinite(aim)) p.aim = aim;
  const pull = Math.min(p.pull, Number.isFinite(power) ? clamp(power, 0, 1) : 1);
  p.drawing = false;
  p.pull = 0;
  if (pull < 0.12) return false; // Barely touched: put the arrow back
  const special = p.armed && p.rage >= 100 ? p.special : 0;
  if (special) {
    p.rage = 0;
    p.armed = false;
  }
  p.shots += 1;
  p.nock = TUNE.NOCK_S;
  p.stamina = Math.max(0, p.stamina - 14 - 12 * pull);
  const kind = ARROWS[special];
  const speed = arrowSpeed(pull, special);
  const count = (kind.count || 1) + (p.mods.twin && p.shots % 3 === 0 ? 1 : 0);
  for (let i = 0; i < count; i++) {
    const a = p.aim + (i - (count - 1) / 2) * 0.075;
    const arrow = {
      id: state.nextId++,
      by: p.id,
      team: p.team,
      type: special,
      x: p.p[HAND_BOW * 2] + Math.cos(a) * 0.2,
      y: p.p[HAND_BOW * 2 + 1] + Math.sin(a) * 0.2,
      vx: Math.cos(a) * speed,
      vy: Math.sin(a) * speed,
      age: 0,
      dmg: TUNE.DAMAGE * kind.dmg * p.mods.dmg,
      knock: kind.knock * p.mods.knock,
      head: p.mods.head,
    };
    state.arrows.push(arrow);
  }
  // The recoil sets the whole puppet swinging
  p.q[HEAD * 2] += Math.cos(p.aim) * 0.03 * pull;
  p.leanV -= Math.sign(Math.cos(p.aim)) * 0.5 * pull;
  state.events.push({ k: 'shot', id, type: special, pull });
  return true;
}

// ── Damage ──────────────────────────────────────────────────────

function gainRage(p, amount) {
  if (p.state !== 'dead') p.rage = Math.min(100, p.rage + amount * p.mods.rage);
}

function push(p, bone, dx, dy) {
  for (const i of BONES[bone].slice(0, 2)) {
    p.q[i * 2] -= dx;
    p.q[i * 2 + 1] -= dy;
  }
}

// How much of the push reaches head and shoulders, arms, hip, legs: hit in the head it falls on its back,
// with its legs swept away it falls on its face
const TUMBLE = { head: [1.7, 1, 0.7, 0.2], leg: [-0.5, 0, 0.6, 1.8], body: [1.25, 1, 1, 0.75] };

function topple(p, vx = 0, vy = 0, zone = 'body') {
  if (p.state !== 'up') return;
  Object.assign(p, { state: 'down', timer: 0, pull: 0, drawing: false, rise: false });
  const share = TUMBLE[zone] || TUMBLE.body;
  for (let i = 0; i < POINTS; i++) {
    // Whatever moved it so far carries on
    const k = share[i <= NECK ? 0 : i === HIP ? 2 : i <= HAND_STRING ? 1 : 3];
    p.q[i * 2] = p.p[i * 2] - (p.vx + vx * k) * STEP_S;
    p.q[i * 2 + 1] = p.p[i * 2 + 1] - (p.vy + vy) * STEP_S;
  }
}

function hurt(state, p, dmg, byPuppet, info) {
  if (p.state === 'dead' || p.safe > 0) return;
  const real = Math.min(p.hp, dmg);
  p.hp -= dmg;
  gainRage(p, dmg * 0.55);
  if (byPuppet && byPuppet.team !== p.team) {
    byPuppet.dealt += real;
    gainRage(byPuppet, dmg * 0.8);
    if (byPuppet.mods.sap && byPuppet.state !== 'dead') byPuppet.hp = Math.min(byPuppet.maxHp, byPuppet.hp + byPuppet.mods.sap);
  }
  if (p.hp > 0) return;
  p.hp = 0;
  topple(p, info.vx || 0, 1.5);
  p.state = 'dead';
  p.timer = 0;
  p.shield = 0;
  p.frozen = 0;
  const kill = byPuppet && byPuppet.team !== p.team;
  if (kill) byPuppet.kills += 1;
  if (p.team === 'E') state.points += (FOES[p.foe]?.boss ? 500 : 100) + (info.head ? 50 : 0);
  state.events.push({ k: 'death', id: p.id, by: kill ? byPuppet.id : null, head: Boolean(info.head) });
}

/** strength 1 = a plain arrow in the chest at full speed. high: 1 at the head, -0.6 at the feet. */
function knock(p, dir, strength, high) {
  p.shoved = 1;
  const k = (strength * p.mods.steady) / p.size;
  p.vx += dir * 0.95 * k;
  p.leanV += dir * 3.4 * k * (high >= 0 ? 0.75 + high * 0.8 : high);
}

/** A push for a puppet that lies about already. */
function fling(p, vx, vy) {
  for (let i = 0; i < POINTS; i++) {
    p.q[i * 2] -= vx * STEP_S;
    p.q[i * 2 + 1] -= vy * STEP_S;
  }
}

function liftOff(p, speed) {
  p.vy = 0;
  topple(p, 0, speed / p.size);
}

/** spared: somebody whose shield has just taken this arrow. */
function blast(state, x, y, arrow, spared = null) {
  const r = ARROWS[arrow.type].blast;
  const owner = byId(state, arrow.by);
  state.events.push({ k: 'blast', x, y, r });
  for (const p of state.puppets) {
    if (p === spared || p.safe > 0 || p.state === 'dead' || p.state === 'swim' || (p.team === arrow.team && p.id !== arrow.by)) continue;
    const dx = p.p[HIP * 2] - x;
    const dy = p.p[HIP * 2 + 1] + 0.3 - y;
    const d = Math.hypot(dx, dy);
    if (d > r + 0.3) continue;
    const k = 1 - Math.min(1, d / (r + 0.3)) * 0.65;
    if (p.shield > 0) {
      p.shield = 0;
      state.events.push({ k: 'ward', id: p.id });
      continue;
    }
    if (p.state === 'down') fling(p, (Math.sign(dx) || 1) * 2.4 * k, 2.6 * k);
    else knock(p, Math.sign(dx) || 1, 2.4 * k * arrow.knock * 0.6, 0.4);
    const self = p.id === arrow.by ? 0.5 : 1;
    const dmg = 34 * k * (owner?.mods.dmg ?? 1) * self;
    state.events.push({ k: 'hurt', id: p.id, by: arrow.by, dmg: Math.round(dmg) });
    hurt(state, p, dmg, owner, { vx: Math.sign(dx) * 3 });
  }
}

function strike(state, arrow, p, bone, u, x, y) {
  const owner = byId(state, arrow.by);
  const kind = ARROWS[arrow.type];
  const speed = Math.hypot(arrow.vx, arrow.vy);
  const zone = bone === 0 ? 'head' : bone === 1 ? 'body' : bone <= 5 ? 'arm' : 'leg';
  if (p.shield > 0) {
    p.shield = 0;
    state.events.push({ k: 'ward', id: p.id });
    if (kind.blast) blast(state, x, y, arrow, p);
    return;
  }
  const self = p.id === arrow.by;
  let dmg = arrow.dmg * (0.35 + 0.65 * Math.min(1.15, speed / TUNE.SPEED[1])) * (self ? 0.5 : 1);
  dmg *= zone === 'head' ? TUNE.HEAD * arrow.head : (zone === 'body' ? 1 : TUNE.LIMB) * p.mods.armor;
  const dir = Math.sign(arrow.vx) || 1;
  const force = arrow.knock * Math.min(1.1, speed / TUNE.SPEED[1]);
  push(p, bone, (arrow.vx / speed) * 0.09 * force, (arrow.vy / speed) * 0.06 * force);
  // The part that was hit feels it
  const heavy = (force * p.mods.steady * (p.fresh > 0 ? 0.6 : 1)) / p.size;
  const lame = p.sore[2] > 0 || p.sore[3] > 0;
  let falls = heavy >= 1.5;
  if (zone === 'head') {
    p.dizzy = TUNE.DIZZY_S * Math.min(1, heavy);
    falls ||= heavy >= 0.7;
  } else if (zone === 'leg') falls ||= heavy >= (lame ? 0.4 : 0.92);
  else if (zone === 'body') falls ||= heavy >= 0.75 && (lame || p.oy > 0 || Math.abs(p.lean) > 0.22);
  if (bone >= 2) p.sore[(bone - 2) >> 1] = TUNE.SORE_S;
  if (zone === 'arm' || zone === 'head') p.pull = 0;
  if (p.state === 'up') knock(p, dir, force * (zone === 'head' ? 1.15 : 1), { head: 1, body: 0.3, arm: 0.2, leg: -0.7 }[zone]);
  else if (p.state === 'down') fling(p, dir * 0.9 * heavy, 0.7 * heavy);
  if (zone === 'head' && owner && !self) owner.heads += 1;
  if (kind.freeze) {
    p.frozen = kind.freeze * (p.size > 1 ? 0.5 : 1);
    p.pull = 0;
  }
  const [a, b] = BONES[bone];
  const boneAngle = Math.atan2(p.p[b * 2 + 1] - p.p[a * 2 + 1], p.p[b * 2] - p.p[a * 2]);
  state.events.push({
    k: 'hit',
    id: p.id,
    by: arrow.by,
    zone,
    bone,
    u,
    rel: Math.atan2(arrow.vy, arrow.vx) - boneAngle,
    dmg: Math.round(dmg),
    x,
    y,
    type: arrow.type,
  });
  if (kind.blast) {
    hurt(state, p, dmg * 0.4, owner, { head: zone === 'head', vx: dir * 2 });
    blast(state, x, y, arrow);
    return;
  }
  if (kind.lift) liftOff(p, kind.lift);
  else if (falls && !kind.freeze && p.state === 'up') {
    topple(p, dir * (0.4 + 0.7 * heavy), 1.5, zone);
    state.events.push({ k: 'fall', id: p.id });
  }
  hurt(state, p, dmg, owner, { head: zone === 'head', vx: dir * 2.2 * arrow.knock });
}

// ── Arrows ──────────────────────────────────────────────────────

/** Closest approach of the segments p→p+d and a→b: [distance, place on the first, place on the second]. */
export function closest(px, py, dx, dy, ax, ay, bx, by) {
  const ex = bx - ax;
  const ey = by - ay;
  const rx = px - ax;
  const ry = py - ay;
  const a = dx * dx + dy * dy || 1e-9;
  const e = ex * ex + ey * ey || 1e-9;
  const f = ex * rx + ey * ry;
  const c = dx * rx + dy * ry;
  const b = dx * ex + dy * ey;
  const den = a * e - b * b;
  let s = den > 1e-9 ? clamp((b * f - c * e) / den, 0, 1) : 0;
  let t = clamp((b * s + f) / e, 0, 1);
  s = clamp((b * t - c) / a, 0, 1);
  t = clamp((b * s + f) / e, 0, 1);
  return [Math.hypot(px + dx * s - ax - ex * t, py + dy * s - ay - ey * t), s, t];
}

/** Where the path p→p+d enters the slab of a perch (0..1), or null. */
function enterSlab(px, py, dx, dy, floor) {
  const kind = PERCHES[floor.kind];
  const c = Math.cos(floor.a);
  const s = Math.sin(floor.a);
  const lx = (px - floor.x) * c + (py - floor.y) * s;
  const ly = -(px - floor.x) * s + (py - floor.y) * c;
  const mx = dx * c + dy * s;
  const my = -dx * s + dy * c;
  let from = 0;
  let to = 1;
  for (const [p, d, lo, hi] of [[lx, mx, -kind.w, kind.w], [ly, my, -kind.h, 0]]) {
    if (Math.abs(d) < 1e-9) {
      if (p < lo || p > hi) return null;
      continue;
    }
    const t1 = (lo - p) / d;
    const t2 = (hi - p) / d;
    from = Math.max(from, Math.min(t1, t2));
    to = Math.min(to, Math.max(t1, t2));
  }
  return from <= to ? { at: from, lx: lx + mx * from, ly: ly + my * from } : null;
}

function steer(state, arrow, rate, dt) {
  let best = null;
  let bestD = 7;
  for (const p of state.puppets) {
    if (p.team === arrow.team || p.state === 'dead' || p.state === 'swim') continue;
    const dx = p.p[NECK * 2] - arrow.x;
    const dy = p.p[NECK * 2 + 1] - arrow.y;
    const d = Math.hypot(dx, dy);
    if (d < bestD && dx * arrow.vx + dy * arrow.vy > 0) {
      bestD = d;
      best = [dx, dy];
    }
  }
  if (!best) return;
  const now = Math.atan2(arrow.vy, arrow.vx);
  let turn = Math.atan2(best[1], best[0]) - now;
  turn = Math.atan2(Math.sin(turn), Math.cos(turn));
  const a = now + clamp(turn, -rate * dt, rate * dt);
  const speed = Math.hypot(arrow.vx, arrow.vy);
  arrow.vx = Math.cos(a) * speed;
  arrow.vy = Math.sin(a) * speed;
}

function moveArrows(state, dt) {
  const teamOfPerch = state.perches.map((_, i) => state.puppets.find((p) => p.perch === i)?.team);
  const flying = [];
  for (const arrow of state.arrows) {
    const kind = ARROWS[arrow.type];
    arrow.age += dt;
    if (kind.homing) steer(state, arrow, kind.homing, dt);
    arrow.vy -= TUNE.GRAVITY * (kind.homing ? 0.55 : 1) * dt;
    arrow.vx += state.wind * dt;
    const { x, y } = arrow;
    const dx = arrow.vx * dt;
    const dy = arrow.vy * dt;
    let first = { at: 2 };

    state.floors.forEach((floor, i) => {
      if (teamOfPerch[i] === arrow.team) return; // Never in the way of one's own side
      const hit = enterSlab(x, y, dx, dy, floor);
      if (hit && hit.at < first.at) first = { at: hit.at, perch: i, lx: hit.lx, ly: hit.ly };
    });
    for (const p of state.puppets) {
      if (p.state === 'dead' || p.state === 'swim' || p.safe > 0) continue; // Just out of the water: arrows fly through
      if (p.team === arrow.team && !(p.id === arrow.by && arrow.age > 0.7)) continue;
      if (Math.abs(p.p[HIP * 2] - x) > 3 || Math.abs(p.p[HIP * 2 + 1] - y) > 3.2) continue;
      for (let b = 0; b < BONES.length; b++) {
        const [i, j, , r] = BONES[b];
        // The head is a ball around its own point, not the whole neck
        const to = b === 0 ? i : j;
        const [d, s, t] = closest(x, y, dx, dy, p.p[i * 2], p.p[i * 2 + 1], p.p[to * 2], p.p[to * 2 + 1]);
        const at = s - 0.02 * (b === 0 ? 1 : 0); // Head and chest reached together: the head counts
        if (d < r * p.size + 0.03 && at < first.at) first = { at, puppet: p, bone: b, u: b === 0 ? 0 : t };
      }
    }
    // Paper does not stop an arrow, so lanterns are opened on the way
    for (const lantern of state.lanterns) {
      const [d, s] = closest(x, y, dx, dy, lantern.x, lantern.y, lantern.x, lantern.y);
      if (d < 0.45 && s < first.at) openLantern(state, lantern, arrow);
    }

    if (first.at <= 1) {
      const at = Math.max(0, first.at);
      let hx = x + dx * at;
      let hy = y + dy * at;
      if (first.puppet && first.bone >= 2) {
        // A thin arm in front of the face does not save it: the arrow brushes past and goes on into the head
        const h = first.puppet;
        const way = Math.hypot(dx, dy) || 1e-6;
        const far = (HEAD_R + ARM_L) * 2 * h.size;
        const r = HEAD_R * h.size;
        const [d, s] = closest(hx, hy, (dx / way) * far, (dy / way) * far, h.p[0], h.p[1], h.p[0], h.p[1]);
        if (d < r * 0.95) {
          const deep = Math.max(0, s * far - Math.sqrt(r * r - d * d));
          hx += (dx / way) * deep;
          hy += (dy / way) * deep;
          first = { ...first, bone: 0, u: 0 };
        }
      }
      if (first.puppet) strike(state, arrow, first.puppet, first.bone, first.u, hx, hy);
      else if (kind.blast) blast(state, hx, hy, arrow);
      else state.events.push({ k: 'stick', perch: first.perch, lx: first.lx, ly: first.ly, a: Math.atan2(arrow.vy, arrow.vx) - state.floors[first.perch].a, type: arrow.type, x: hx, y: hy });
      continue;
    }
    arrow.x += dx;
    arrow.y += dy;
    if (arrow.y < 0) {
      state.events.push({ k: 'plop', x: arrow.x });
      if (kind.blast) blast(state, arrow.x, 0.1, arrow);
      continue;
    }
    if (arrow.x < -5 || arrow.x > ARENA.W + 5 || arrow.age > 8) continue;
    flying.push(arrow);
  }

  // Two arrows meeting in the air: a rare trick that fills the rage of both archers
  const broken = new Set();
  for (let i = 0; i < flying.length; i++) {
    for (let j = i + 1; j < flying.length; j++) {
      const a = flying[i];
      const b = flying[j];
      if (a.team === b.team || broken.has(a) || broken.has(b)) continue;
      const rvx = (a.vx - b.vx) * dt;
      const rvy = (a.vy - b.vy) * dt;
      const [d] = closest(a.x - b.x - rvx, a.y - b.y - rvy, rvx, rvy, 0, 0, 0, 0);
      if (d > 0.15) continue;
      broken.add(a).add(b);
      for (const id of [a.by, b.by]) {
        const p = byId(state, id);
        if (p) gainRage(p, 35);
      }
      state.events.push({ k: 'clash', x: a.x, y: a.y, by: [a.by, b.by] });
    }
  }
  state.arrows = broken.size ? flying.filter((a) => !broken.has(a)) : flying;
}

// ── Lanterns with gifts ─────────────────────────────────────────

function openLantern(state, lantern, arrow) {
  state.lanterns = state.lanterns.filter((l) => l !== lantern);
  const p = byId(state, arrow.by);
  state.events.push({ k: 'gift', id: arrow.by, gift: lantern.gift, x: lantern.x, y: lantern.y });
  if (!p || p.state === 'dead') return;
  if (lantern.gift === 'mau') p.hp = Math.min(p.maxHp, p.hp + 30);
  else if (lantern.gift === 'khien') p.shield = 1;
  else if (lantern.gift === 'no') p.rage = 100;
  else p.haste = 9;
}

function moveLanterns(state, dt) {
  for (const l of state.lanterns) {
    l.age += dt;
    l.y += 0.62 * dt;
    l.x += (Math.cos(l.age * 1.3 + l.sway) * 0.45 + state.wind * 0.08) * dt;
  }
  state.lanterns = state.lanterns.filter((l) => l.y < ARENA.TOP + 1);
  if (!state.giftsOn) return;
  state.lanternIn -= dt;
  if (state.lanternIn > 0 || state.lanterns.length >= 2) return;
  state.lanternIn = 7 + state.rng() * 5;
  state.lanterns.push({ id: state.nextId++, gift: pick(state.rng, GIFT_IDS), x: 8.2 + state.rng() * 3.6, y: -0.4, age: 0, sway: state.rng() * 6 });
}

// ── Puppets ─────────────────────────────────────────────────────

function satisfy(p, times) {
  for (let n = 0; n < times; n++) {
    for (const [i, j, len] of BONES) {
      const dx = p.p[j * 2] - p.p[i * 2];
      const dy = p.p[j * 2 + 1] - p.p[i * 2 + 1];
      const d = Math.hypot(dx, dy) || 1e-6;
      const k = ((d - len * p.size) / d) * 0.5;
      p.p[i * 2] += dx * k;
      p.p[i * 2 + 1] += dy * k;
      p.p[j * 2] -= dx * k;
      p.p[j * 2 + 1] -= dy * k;
    }
  }
}

/** Keeps a loose puppet on top of the perches. Returns [the perch its hip rests on, the one anything touches], -1 for none. */
function rest(state, p) {
  let on = -1;
  let touch = -1;
  state.floors.forEach((floor, index) => {
    const kind = PERCHES[floor.kind];
    const c = Math.cos(floor.a);
    const s = Math.sin(floor.a);
    const old = state.lastFloors?.[index] || floor;
    for (let i = 0; i < POINTS; i++) {
      const r = (i === HEAD ? HEAD_R * 0.9 : i === HIP ? 0.13 : 0.07) * p.size;
      const x = p.p[i * 2] - floor.x;
      const y = p.p[i * 2 + 1] - floor.y;
      const lx = x * c + y * s;
      const ly = -x * s + y * c;
      if (Math.abs(lx) > kind.w || ly > r || ly < -kind.h - 0.25) continue;
      const lift = r - ly;
      p.p[i * 2] += -s * lift;
      p.p[i * 2 + 1] += c * lift;
      // Rubbing on the planks: the point takes over most of the movement of the floor
      const mx = floor.x - old.x;
      const my = floor.y - old.y;
      p.q[i * 2] = lerp(p.q[i * 2] - s * lift, p.p[i * 2] - mx, 0.35);
      p.q[i * 2 + 1] = lerp(p.q[i * 2 + 1] + c * lift, p.p[i * 2 + 1] - my, 0.8);
      touch = index;
      if (i === HIP) on = index;
    }
  });
  return [on, touch];
}

function integrate(p, damping, dt) {
  const g = TUNE.FALL * dt * dt;
  for (let i = 0; i < POINTS; i++) {
    const x = p.p[i * 2];
    const y = p.p[i * 2 + 1];
    p.p[i * 2] = x + (x - p.q[i * 2]) * damping;
    p.p[i * 2 + 1] = y + (y - p.q[i * 2 + 1]) * damping - g;
    p.q[i * 2] = x;
    p.q[i * 2 + 1] = y;
  }
}

function bathe(state, p) {
  state.events.push({ k: 'splash', id: p.id, x: p.p[HIP * 2] });
  if (p.state === 'dead') return;
  p.baths += 1;
  const dmg = state.flood >= 1 ? 0 : TUNE.SWIM_HP;
  p.state = 'swim';
  p.timer = 0;
  p.frozen = 0;
  if (dmg) {
    state.events.push({ k: 'hurt', id: p.id, by: null, dmg });
    const last = state.puppets.find((x) => x.id === p.lastBy);
    hurt(state, p, dmg, last && last.team !== p.team ? last : null, {});
  }
}

function bendBow(state, p, dt) {
  p.nock = Math.max(0, p.nock - dt);
  if (p.drawing && p.nock <= 0 && state.phase !== 'end' && canDraw(p)) {
    const rate = (p.mods.draw * (p.haste > 0 ? 1.6 : 1) * (p.sore[0] > 0 ? 0.65 : 1) * (p.state === 'down' ? 0.7 : 1)) / TUNE.DRAW_S;
    const strength = Math.min(p.power, maxPull(p)); // A tired or wounded puppet cannot bend the bow all the way
    p.pull = p.pull < strength ? Math.min(strength, p.pull + rate * dt) : Math.max(strength, p.pull - rate * dt);
    if (p.pull > 0.6) p.stamina = Math.max(0, p.stamina - 9 * dt);
  } else if (!p.drawing) p.pull = Math.max(0, p.pull - 5 * dt);
  if (!p.drawing || p.pull < 0.6) p.stamina = Math.min(100, p.stamina + 26 * p.mods.regen * dt);
}

const wish = (p) => (p.keys & KEY_RIGHT ? 1 : 0) - (p.keys & KEY_LEFT ? 1 : 0);

function standing(state, p, dt) {
  const floor = state.floors[p.perch];
  const kind = PERCHES[floor.kind];
  const acting = p.frozen <= 0 && state.phase !== 'end';
  bendBow(state, p, dt);

  // Feet
  const lame = (p.sore[2] > 0 ? 1 : 0) + (p.sore[3] > 0 ? 1 : 0);
  const want = acting ? wish(p) * TUNE.WALK * [1, 0.6, 0.4][lame] : 0;
  p.crouch += clamp(lame * 0.12 - p.crouch, -0.5 * dt, 1.4 * dt); // Sinks into the knee that was hit
  const grounded = p.oy <= 0;
  const grip = (grounded ? (want ? 16 : 9) : 3) * dt;
  p.vx += clamp(want - p.vx, -grip, grip);
  const jump = Boolean(p.keys & KEY_JUMP);
  if (jump && !p.jumpHeld && grounded && acting && p.stamina >= 12) {
    p.vy = TUNE.JUMP * (lame ? 0.75 : 1);
    p.oy = 0.01;
    p.stamina = Math.max(0, p.stamina - 16);
    state.events.push({ k: 'jump', id: p.id });
  }
  p.jumpHeld = jump;
  const edge = kind.w - 0.12;
  let next = p.ox + p.vx * dt;
  // Nobody walks off by accident; only being pushed gets a puppet over the edge
  if ((want || p.shoved <= 0) && Math.abs(next) > edge && Math.abs(p.vx) <= TUNE.WALK * 1.02 && Math.abs(p.ox) <= edge + 0.01) {
    next = clamp(next, -edge, edge);
    p.vx = 0;
  }
  p.ox = next;
  if (p.oy > 0 || p.vy > 0) {
    p.vy -= TUNE.FALL * dt;
    p.oy += p.vy * dt;
    if (p.oy <= 0) {
      p.oy = 0;
      p.vy = 0;
      p.leanV += (state.rng() - 0.5) * 1.2;
      state.events.push({ k: 'land', id: p.id });
    }
  }
  const moving = clamp(Math.abs(p.vx) / TUNE.WALK, 0, 1);
  p.walking += clamp(moving - p.walking, -6 * dt, 6 * dt);
  p.stride += p.vx * dt * 5.2 * Math.sign(Math.cos(p.aim));

  // Balance: a spring that keeps the puppet upright until it leans too far
  p.leanV += (-52 * p.lean - 6.2 * p.leanV) * dt;
  p.lean += p.leanV * dt;
  if (Math.abs(p.lean) > 0.74 || Math.abs(p.ox) > kind.w + 0.1) {
    p.vx += Math.sign(p.lean) * 0.8 * (Math.abs(p.lean) > 0.74 ? 1 : 0);
    topple(p, 0, 0.6);
    state.events.push({ k: 'fall', id: p.id });
    return;
  }

  // Muscles pull every point to the pose
  const target = poseOf(poseArgs(p, floor, state.time), ...rootOf(p, floor));
  const old = state.lastFloors?.[p.perch] || floor;
  const mx = floor.x - old.x;
  const my = floor.y - old.y;
  p.wake = Math.min(1, p.wake + dt * 2.2);
  const g = TUNE.FALL * dt * dt;
  for (let i = 0; i < POINTS; i++) {
    let [spring, damping] = MUSCLE[i];
    const firm = i >= ELBOW_BOW && limp(p, (i - ELBOW_BOW) >> 1) ? 0.12 : 1;
    spring *= firm * p.wake * p.wake;
    if (p.frozen > 0) damping = 0.3;
    // Measured against the moving floor, so a swing does not leave its puppet behind
    const x = p.p[i * 2] + mx;
    const y = p.p[i * 2 + 1] + my;
    const vx = (x - p.q[i * 2] - mx) * damping;
    const vy = (y - p.q[i * 2 + 1] - my) * damping;
    p.q[i * 2] = x;
    p.q[i * 2 + 1] = y;
    p.p[i * 2] = x + vx + (target[i * 2] - x) * spring;
    p.p[i * 2 + 1] = y + vy + (target[i * 2 + 1] - y) * spring - g * (1 - firm * p.wake);
  }
  satisfy(p, 3);
}

function movePuppet(state, p, dt) {
  p.timer += dt;
  for (const key of ['frozen', 'haste', 'safe', 'shoved', 'dizzy', 'fresh']) if (p[key] > 0) p[key] = Math.max(0, p[key] - dt);
  for (let i = 0; i < 4; i++) p.sore[i] = Math.max(0, p.sore[i] - dt);
  if (p.state !== 'dead') p.rage = Math.min(100, p.rage + (state.phase === 'fight' ? 1.6 * p.mods.rage + p.mods.foeRage : 0) * dt);

  if (p.state === 'swim') {
    if (p.timer < TUNE.SWIM_S) return;
    placePuppet(state, p, 1.1);
    p.safe = 1;
    state.events.push({ k: 'back', id: p.id });
    return;
  }
  if (p.state === 'up') {
    standing(state, p, dt);
    return;
  }

  // Loose
  const hipY = p.p[HIP * 2 + 1];
  if (p.state === 'dead' && hipY < -2.5) return;
  if (p.state === 'down') lying(state, p, dt);
  integrate(p, hipY < 0 ? 0.9 : 0.996, dt);
  satisfy(p, 5);
  const [on, touch] = rest(state, p);
  p.touch = touch;
  if (hipY >= -0.12 && p.p[HIP * 2 + 1] < -0.12) {
    bathe(state, p);
    return;
  }
  if (p.state !== 'down') return;
  if (p.p[HIP * 2 + 1] < -0.4) {
    bathe(state, p);
    return;
  }
  if (p.timer > 6) {
    // Stuck somewhere odd
    p.state = 'swim';
    p.timer = 0;
    return;
  }
  // Up again: when its player says so, even while it only hangs on by a hand, and by itself after a while
  const at = p.rise ? touch : on;
  const patience = state.phase === 'fight' ? TUNE.LIE_S : TUNE.DOWN_S;
  if (at < 0 || p.timer < TUNE.DOWN_S || p.frozen > 0 || p.dizzy > 0 || (!p.rise && p.timer < patience)) return;
  const floor = state.floors[at];
  if (at !== p.perch && state.puppets.some((o) => o !== p && o.perch === at && o.state !== 'dead')) {
    // Landed at somebody else's feet: rolls on until it drops off
    p.q[HIP * 2] -= 0.02 * Math.sign(p.p[HIP * 2] - floor.x || 1);
    return;
  }
  p.perch = at;
  const lx = (p.p[HIP * 2] - floor.x) * Math.cos(floor.a) + (p.p[HIP * 2 + 1] - floor.y) * Math.sin(floor.a);
  const edge = PERCHES[floor.kind].w - 0.15;
  Object.assign(p, { state: 'up', timer: 0, wake: 0.15, fresh: TUNE.FRESH_S, rise: false, ox: clamp(lx, -edge, edge), vx: 0, oy: 0, vy: 0, lean: 0, leanV: 0, pull: 0 });
  state.events.push({ k: 'up', id: p.id });
}

/** What a puppet can still do on its back: roll, shoot, and ask to get up. */
function lying(state, p, dt) {
  const jump = Boolean(p.keys & KEY_JUMP);
  if (jump && !p.jumpHeld) p.rise = true; // Pressed too early it is kept until it works
  p.jumpHeld = jump;
  const acting = p.frozen <= 0 && p.dizzy <= 0 && state.phase !== 'end';
  const roll = acting && p.touch >= 0 ? wish(p) : 0;
  if (roll && (p.p[HIP * 2] - p.q[HIP * 2]) * roll < 1.7 * dt) {
    const low = state.floors[p.touch].y;
    // The upper side gets more of it, so it turns over instead of sliding
    for (let i = 0; i < POINTS; i++) p.q[i * 2] -= roll * dt * (0.25 + clamp(p.p[i * 2 + 1] - low, 0, 1) * 0.5);
  }
  bendBow(state, p, dt);
  if (p.pull <= 0.04) return;
  const goal = (i, [x, y]) => {
    for (const [k, v] of [[i * 2, p.p[NECK * 2] + x * p.size], [i * 2 + 1, p.p[NECK * 2 + 1] + y * p.size]]) {
      const d = v - p.p[k];
      p.p[k] += d * 0.3;
      p.q[k] += d * 0.24; // Mostly moved there, only a little thrown
    }
  };
  bowArms(goal, [0, 0], p.aim, p.pull);
}

// ── Rounds and waves ────────────────────────────────────────────

function checkEnd(state) {
  if (state.mode === 'duel') {
    const teams = [...new Set(state.puppets.map((p) => p.team))];
    const alive = teams.filter((t) => teamAlive(state, t));
    if (alive.length > 1) return;
    state.winner = alive[0] ?? null;
    if (state.winner) state.scores[state.winner] = (state.scores[state.winner] || 0) + 1;
    setPhase(state, 'end', TUNE.ROUND_END_S);
    state.events.push({ k: 'roundEnd', winner: state.winner, scores: { ...state.scores } });
    return;
  }
  const heroes = teamAlive(state, 'P');
  const foes = teamAlive(state, 'E');
  if (heroes && foes) return;
  state.winner = heroes ? 'P' : 'E';
  if (heroes) state.points += 50 * state.wave;
  setPhase(state, 'end', heroes ? TUNE.LAST_WAVE_PAUSE_S : 1.8);
  state.events.push({ k: 'waveEnd', won: heroes, wave: state.wave, points: state.points });
}

function finish(state) {
  setPhase(state, 'over', 0);
  state.arrows = [];
  state.events.push({ k: 'over', winner: state.winner });
}

function nextPhase(state) {
  if (state.phase === 'ready') {
    setPhase(state, 'fight', 0);
    state.events.push({ k: 'go' });
  } else if (state.phase === 'bless') {
    // Whoever is still thinking gets the first one
    for (const [id, offer] of Object.entries(state.offers)) if (!offer.picked && !state.gone[id]) pickBlessing(state, id, offer.options[0]);
    state.offers = {};
    startWave(state);
  } else if (state.phase === 'end') {
    if (state.mode === 'duel') {
      if (state.winner && state.scores[state.winner] >= state.target) finish(state);
      else startRound(state);
    } else if (state.winner === 'E' || (state.script && state.wave >= state.script.length)) finish(state);
    else {
      for (const p of state.puppets) if (p.team === 'P' && p.state !== 'dead') p.hp = Math.min(p.maxHp, p.hp + 25);
      if (state.script) startWave(state);
      else offerBlessings(state);
    }
  }
}

/** One step of STEP_S. Returns what happened. */
export function stepArchers(state) {
  const dt = STEP_S;
  state.tick += 1;
  if (state.phase === 'over') return state.events.splice(0);
  state.time += dt;
  state.lastFloors = state.floors;
  state.floors = floorsOf(state);

  if (state.phase === 'fight') {
    state.fightS += dt;
    if (state.mode === 'duel' && state.fightS > TUNE.FLOOD_AFTER_S) {
      if (state.flood === 0) state.events.push({ k: 'flood' });
      state.flood = Math.min(1, state.flood + dt / TUNE.FLOOD_S);
      if (state.flood >= 1) {
        for (const p of state.puppets) {
          if (p.state === 'dead') continue;
          p.safe = 0;
          hurt(state, p, TUNE.FLOOD_HP * dt, null, {});
        }
      }
    }
    moveLanterns(state, dt);
  }
  if (state.phase === 'bless' && Object.values(state.offers).every((o) => o.picked)) state.phaseLeft = Math.min(state.phaseLeft, 0.35);

  for (const p of state.puppets) movePuppet(state, p, dt);
  moveArrows(state, dt);
  for (const e of state.events) if ((e.k === 'hit' || (e.k === 'hurt' && e.by)) && e.by !== e.id) {
    const p = byId(state, e.id);
    if (p) p.lastBy = e.by;
  }

  if (state.phase === 'fight') checkEnd(state);
  if (state.phase !== 'fight' && state.phase !== 'over') {
    state.phaseLeft -= dt;
    if (state.phaseLeft <= 0) nextPhase(state);
  }
  return state.events.splice(0);
}

/** Somebody gave up for good. */
export function removeArcher(state, id) {
  state.gone[id] = true;
  const p = byId(state, id);
  if (p && p.state !== 'dead') {
    p.safe = 0;
    p.shield = 0;
    hurt(state, p, p.hp + 1, null, {});
  }
  delete state.offers[id];
}

// ── What travels to the page ────────────────────────────────────

/** The parts that only change with a round or a wave. */
export function setupOf(state) {
  return {
    rev: state.rev,
    mode: state.mode,
    map: state.map,
    round: state.round,
    wave: state.wave,
    waves: state.script?.length || 0,
    wind: state.wind,
    special: arrowIndex(state.special),
    target: state.target,
    perches: state.perches,
    roster: state.puppets.map((p) => ({ id: p.id, team: p.team, name: p.name, avatar: p.avatar, foe: p.foe, size: p.size, special: p.special, maxHp: p.maxHp, blessings: { ...p.blessings } })),
  };
}

const STATES = ['up', 'down', 'swim', 'dead'];
const PHASES = ['ready', 'fight', 'end', 'bless', 'over'];
const cm = (v) => Math.round(v * 100);
const HEADER = 13; // Numbers before the points of a puppet

/** Whole numbers only: small to send, and the page treats its own game the same way. */
export function packArchers(state) {
  return {
    r: state.rev,
    t: Math.round(state.time * 1000),
    h: PHASES.indexOf(state.phase),
    l: Math.round(state.phaseLeft * 10),
    f: cm(state.flood),
    pts: state.points,
    p: state.puppets.map((p) => [
      STATES.indexOf(p.state),
      Math.ceil(p.hp),
      p.maxHp,
      Math.round(p.stamina),
      Math.floor(p.rage),
      Math.round(p.aim * 1000),
      cm(p.pull),
      p.sore.reduce((sum, left, i) => sum + (left > 0 ? 1 << i : 0), p.dizzy > 0 ? 16 : 0),
      p.shield,
      cm(p.frozen),
      cm(p.haste),
      (p.armed ? 1 : 0) + (p.safe > 0 ? 2 : 0) + (p.drawing ? 4 : 0),
      p.perch,
      ...p.p.map(cm),
    ]),
    a: state.arrows.map((a) => [a.id, a.type, cm(a.x), cm(a.y), Math.round(Math.atan2(a.vy, a.vx) * 1000), state.puppets.findIndex((p) => p.id === a.by)]),
    g: state.lanterns.map((l) => [l.id, GIFT_IDS.indexOf(l.gift), cm(l.x), cm(l.y)]),
  };
}

export function unpackArchers(pack) {
  return {
    rev: pack.r,
    time: pack.t / 1000,
    phase: PHASES[pack.h],
    phaseLeft: pack.l / 10,
    flood: pack.f / 100,
    points: pack.pts,
    puppets: pack.p.map((v) => ({
      state: STATES[v[0]],
      hp: v[1],
      maxHp: v[2],
      stamina: v[3],
      rage: v[4],
      aim: v[5] / 1000,
      pull: v[6] / 100,
      sore: v[7] & 15, // One bit each: bow arm, string arm, front leg, back leg
      dizzy: Boolean(v[7] & 16),
      shield: v[8] > 0,
      frozen: v[9] / 100,
      haste: v[10] / 100,
      armed: Boolean(v[11] & 1),
      safe: Boolean(v[11] & 2),
      drawing: Boolean(v[11] & 4),
      perch: v[12],
      p: v.slice(HEADER).map((n) => n / 100),
    })),
    arrows: pack.a.map(([id, type, x, y, a, by]) => ({ id, type, x: x / 100, y: y / 100, a: a / 1000, by })),
    lanterns: pack.g.map(([id, gift, x, y]) => ({ id, gift: GIFT_IDS[gift], x: x / 100, y: y / 100 })),
  };
}

export const isPerch = (id) => PERCH_IDS.includes(id);
