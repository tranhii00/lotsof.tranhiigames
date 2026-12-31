// Sumo Arena physics shared by the Durable Object (authority) and the browser (prediction).
// Everything here is pure and timestep-independent so both sides agree at any tick/frame rate.
import { SUMO_CONFIG } from './protocol.js';
import { BALL, BEAM, BUMPER_RADIUS, ballAt, beamAt, bumpersOf, fieldAt, isTileInMap } from './sumoMaps.js';

const SQRT3 = Math.sqrt(3);
const MAX_SUBSTEP_S = 0.017;

export const TILE_SOLID = 0;
export const TILE_WARN = 1;
export const TILE_GONE = 2;
export const TILE_WORN = 3; // Thin ice: solid, but trodden on

const HEX_NEIGHBORS = [
  [0, 0],
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, -1],
  [-1, 1],
];

/** How much ice so many players get, and how fast it goes. */
export const arenaFor = (playerCount) => SUMO_CONFIG.ARENAS.findLast((a) => playerCount >= a.from);

// Pointy-top hex grid, ordered from center ring outward. Index in this list = tile id, so a small arena is
// simply the beginning of a bigger one: a match uses as many tiles as its state has entries.
export const ALL_SUMO_TILES = buildHexTiles(SUMO_CONFIG.ARENAS.at(-1).rings);
export const SUMO_TILES = ALL_SUMO_TILES.filter((t) => t.ring <= SUMO_CONFIG.RINGS);
export const sumoTilesFor = (playerCount) => ALL_SUMO_TILES.filter((t) => t.ring <= arenaFor(playerCount).rings);
/** The tiles a map begins with: some have holes. */
export const startTiles = (map, playerCount) => {
  const tiles = sumoTilesFor(playerCount);
  const { rings } = arenaFor(playerCount);
  return tiles.map((t) => (isTileInMap(map, t, rings) ? TILE_SOLID : TILE_GONE));
};
const TILE_ID_BY_AXIAL = new Map(ALL_SUMO_TILES.map((t) => [`${t.q},${t.r}`, t.id]));

function buildHexTiles(rings) {
  const tiles = [];
  for (let q = -rings; q <= rings; q++) {
    for (let r = -rings; r <= rings; r++) {
      const ring = Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r));
      if (ring > rings) continue;
      tiles.push({ q, r, ring, x: SQRT3 * (q + r / 2), y: 1.5 * r });
    }
  }
  tiles.sort((a, b) => a.ring - b.ring || a.r - b.r || a.q - b.q);
  return tiles.map((t, id) => ({ id, ...t }));
}

function axialRound(x, y) {
  const qf = (SQRT3 / 3) * x - y / 3;
  const rf = (2 / 3) * y;
  const sf = -qf - rf;
  let q = Math.round(qf);
  let r = Math.round(rf);
  const s = Math.round(sf);
  const dq = Math.abs(q - qf);
  const dr = Math.abs(r - rf);
  const ds = Math.abs(s - sf);
  if (dq > dr && dq > ds) q = -r - s;
  else if (dr > ds) r = -q - s;
  return { q, r };
}

/** True while a player's center is over (or a hair past the edge of) a tile that has not dropped. */
export function isSupported(x, y, tileStates) {
  const { q, r } = axialRound(x, y);
  const count = tileStates.length || SUMO_TILES.length;
  for (const [dq, dr] of HEX_NEIGHBORS) {
    const id = TILE_ID_BY_AXIAL.get(`${q + dq},${r + dr}`);
    if (id === undefined || id >= count || Number(tileStates[id]) === TILE_GONE) continue;
    const t = ALL_SUMO_TILES[id];
    if ((x - t.x) ** 2 + (y - t.y) ** 2 <= 1) return true;
  }
  return false;
}

/** How many of the six tiles around one still hold, by the caller's idea of holding. */
export const firmAround = (t, holds) => HEX_NEIGHBORS.reduce((n, [dq, dr]) => n + ((dq || dr) && holds(TILE_ID_BY_AXIAL.get(`${t.q + dq},${t.r + dr}`) ?? -1) ? 1 : 0), 0);

/** The tile below a point, or -1 beside the arena. */
export function tileAt(x, y) {
  const { q, r } = axialRound(x, y);
  return TILE_ID_BY_AXIAL.get(`${q},${r}`) ?? -1;
}

/** Clamp a raw input vector to the unit disc (diagonals are never faster). */
export function clampInput(mx, my) {
  const x = Number.isFinite(mx) ? mx : 0;
  const y = Number.isFinite(my) ? my : 0;
  const len = Math.hypot(x, y);
  return len > 1 ? { mx: x / len, my: y / len } : { mx: x, my: y };
}

/** Body size and weight: the bun, the card "giants" and a braced stance change them. */
export const radiusOf = (p) => (p.big > 0 ? SUMO_CONFIG.BIG_RADIUS : SUMO_CONFIG.PLAYER_RADIUS);
const massOf = (p) => (p.big > 0 ? SUMO_CONFIG.BIG_MASS : 1) * (p.brT > 0 ? 3 : 1);

/** How far the button has been held, 0..1. Below a tap it is an ordinary dash. */
export const chargeOf = (p) => ((p.chT || 0) < SUMO_CONFIG.CHARGE_TAP_S ? 0 : Math.min(1, p.chT / SUMO_CONFIG.CHARGE_S));

/**
 * Launch a dash. Returns false (state untouched) while cooling down or without a direction.
 * k: how hard it was charged, 0..1. A spring underfoot counts as one more full charge. cool: factor on the cooldown.
 */
export function applyDash(p, dx, dy, cooldownLeniencyS = 0, k = 0, cool = 1) {
  const len = Math.hypot(dx, dy);
  if (!(len > 1e-3) || p.cdT > cooldownLeniencyS || p.stT > 0) return false;
  const power = k + (p.spr ? 1 : 0);
  const speed = SUMO_CONFIG.DASH_SPEED * (1 + SUMO_CONFIG.CHARGE_SPEED * Math.min(1.3, power));
  p.vx = p.vx * SUMO_CONFIG.DASH_CARRY + (dx / len) * speed;
  p.vy = p.vy * SUMO_CONFIG.DASH_CARRY + (dy / len) * speed;
  p.dashT = SUMO_CONFIG.DASH_ACTIVE_S * (1 + 0.25 * Math.min(1, power));
  p.cdT = SUMO_CONFIG.DASH_COOLDOWN_S * cool;
  if (power > 0 || p.dk) p.dk = power;
  if (p.spr) p.spr = 0;
  if (p.chT) p.chT = 0;
  if (p.ch) p.ch = false;
  if (p.brT > 0) p.brT = 0;
  return true;
}

/** Stand firm for a moment: a dash that arrives now bounces off. */
export function applyBrace(p, cooldownLeniencyS = 0) {
  if ((p.bcT || 0) > cooldownLeniencyS || p.stT > 0) return false;
  p.brT = SUMO_CONFIG.BRACE_S;
  p.bcT = SUMO_CONFIG.BRACE_COOLDOWN_S;
  p.chT = 0;
  p.ch = false;
  p.dashT = 0;
  return true;
}

/** Pushed hard: no grip for a moment, so the push carries as far as it should. */
export function loseGrip(p, push) {
  if (push < SUMO_CONFIG.SLIP_MIN) return;
  p.slT = Math.max(p.slT || 0, Math.min(SUMO_CONFIG.SLIP_MAX_S, SUMO_CONFIG.SLIP_S + push * SUMO_CONFIG.SLIP_PER_PUSH));
}
/** Dashing or pushed: sliding on bare ice. Walking holds on to it. */
export const isSliding = (p) => p.dashT > 0 || p.slT > 0;

const TIMERS = ['brT', 'bcT', 'stT', 'slT', 'big', 'spk', 'safe'];

function integrate(p, dt, w) {
  // Closed-form solution of v' = accel * input + field - drag * v
  let accel = SUMO_CONFIG.MOVE_ACCEL;
  let drag = SUMO_CONFIG.ICE_DRAG;
  let field = null;
  if (w) {
    const grip = !isSliding(p);
    if (grip) {
      accel = SUMO_CONFIG.GRIP_ACCEL;
      drag = SUMO_CONFIG.GRIP_DRAG;
    }
    if (w.card === 'slick') {
      accel *= grip ? 0.55 : 0.78; // Walking is now as slippery as the ice of the classic game
      drag *= grip ? 0.55 : 0.65;
    }
    if (p.spk > 0) {
      accel *= grip ? 1.65 : 2.3; // Spikes: stops and turns at once, about the same top speed
      drag *= grip ? 1.6 : 2.2;
    }
    if (p.crown) accel *= SUMO_CONFIG.CROWN_SLOW;
    if (p.ch && p.cdT <= 0 && !(p.stT > 0)) {
      p.chT = Math.min(SUMO_CONFIG.CHARGE_S, (p.chT || 0) + dt);
      if (p.chT > SUMO_CONFIG.CHARGE_TAP_S) accel *= SUMO_CONFIG.CHARGE_SLOW;
    } else if (p.chT) p.chT = 0;
    if (p.stT > 0) accel = 0;
    if (p.brT > 0) {
      accel *= 0.1;
      drag *= 3;
    }
    field = fieldAt(w, p.x, p.y);
    const hold = (p.spk > 0 || p.brT > 0 ? 0.4 : 1) * (grip ? 1.4 : 1); // Wind and water must still be felt while walking
    field = { fx: field.fx * hold, fy: field.fy * hold };
  }
  const decay = Math.exp(-drag * dt);
  const tx = (p.mx * accel + (field ? field.fx : 0)) / drag;
  const ty = (p.my * accel + (field ? field.fy : 0)) / drag;
  p.x += tx * dt + ((p.vx - tx) * (1 - decay)) / drag;
  p.y += ty * dt + ((p.vy - ty) * (1 - decay)) / drag;
  p.vx = tx + (p.vx - tx) * decay;
  p.vy = ty + (p.vy - ty) * decay;
  p.dashT = Math.max(0, p.dashT - dt);
  p.cdT = Math.max(0, p.cdT - dt);
  if (w) for (const key of TIMERS) if (p[key] > 0) p[key] = Math.max(0, p[key] - dt);
}

function collide(a, b, bumps, w) {
  if (a.safe > 0 || b.safe > 0) return;
  const minDist = radiusOf(a) + radiusOf(b);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dist = Math.hypot(dx, dy);
  if (dist >= minDist) return;
  // Exactly stacked players have no normal: separate them along x
  const nx = dist > 1e-6 ? dx / dist : 1;
  const ny = dist > 1e-6 ? dy / dist : 0;
  const [ma, mb] = [massOf(a), massOf(b)];
  const push = minDist - dist;
  const shareA = mb / (ma + mb);
  a.x -= nx * push * shareA;
  a.y -= ny * push * shareA;
  b.x += nx * push * (1 - shareA);
  b.y += ny * push * (1 - shareA);

  const closing = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
  if (closing <= 0) return;

  // Players only carry a team when teammates are to be spared: they get a nudge, never a blow
  const mates = Boolean(a.team && a.team === b.team);
  const impulse = (1 + SUMO_CONFIG.RESTITUTION) * closing * (mates ? SUMO_CONFIG.TEAMMATE_PUSH : 1);
  // A dash only earns its bonus when the dasher is really driving into the other player
  const aDashHit = !mates && a.dashT > 0 && a.vx * nx + a.vy * ny > 1;
  const bDashHit = !mates && b.dashT > 0 && -(b.vx * nx + b.vy * ny) > 1;
  let toB = impulse * shareB(ma, mb) + (aDashHit ? blow(a) / mb : 0);
  let toA = impulse * shareB(mb, ma) + (bDashHit ? blow(b) / ma : 0);
  const bump = { a: a.id, b: b.id, mates };
  if (w) {
    const all = SUMO_CONFIG.HIT_SOFT * (w.card === 'bouncy' && !mates ? 1.7 : 1);
    toB *= all * heatOf(b);
    toA *= all * heatOf(a);
    if (aDashHit) toB = takeDash(b, a, toB, bump, w);
    if (bDashHit) toA = takeDash(a, b, toA, bump, w);
    if (bump.parry === b.id) toA += SUMO_CONFIG.PARRY_PUSH * (1 + 0.4 * (a.dk || 0));
    if (bump.parry === a.id) toB += SUMO_CONFIG.PARRY_PUSH * (1 + 0.4 * (b.dk || 0));
    // Whoever lands a dash keeps the grip
    if (!aDashHit || bDashHit || bump.parry === b.id) loseGrip(a, toA);
    if (!bDashHit || aDashHit || bump.parry === a.id) loseGrip(b, toB);
  }
  a.vx -= nx * toA;
  a.vy -= ny * toA;
  b.vx += nx * toB;
  b.vy += ny * toB;
  if (aDashHit) a.dashT = 0;
  if (bDashHit) b.dashT = 0;
  if (aDashHit !== bDashHit) bump.by = aDashHit ? a.id : b.id;

  bumps.push(Object.assign(bump, {
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
    power: Math.max(toA, toB),
  }));
}

/** Which part of an impulse the second of two bodies feels. */
const shareB = (ma, mb) => ma / (ma + mb);
const blow = (p) => SUMO_CONFIG.DASH_HIT_BONUS * (1 + SUMO_CONFIG.CHARGE_HIT * (p.dk || 0)) * (p.big > 0 ? 1.35 : 1);
const heatOf = (p) => 1 + (p.heat || 0) * SUMO_CONFIG.HEAT_PUSH;

/** What a dash does to the one it hits: thrown back, held off, or a burst bubble. Returns the push that is left. */
function takeDash(p, from, push, bump, w) {
  if (p.brT > 0) {
    bump.parry = p.id;
    from.stT = SUMO_CONFIG.STUN_S;
    from.chT = 0;
    p.bcT = Math.min(p.bcT, SUMO_CONFIG.BRACE_REWARD_S);
    return push * 0.25;
  }
  if (p.bub) {
    p.bub = 0;
    bump.pop = p.id;
    return push * 0.2;
  }
  if (w.skills) p.heat = Math.min(SUMO_CONFIG.HEAT_MAX, (p.heat || 0) + SUMO_CONFIG.HEAT_HIT * (1 + 0.8 * (from.dk || 0)));
  p.chT = 0; // Whoever is hit has to begin again
  return push;
}

/** A thing without weight limits hits a player: pushed out along the normal and thrown with at least `kick`. */
function strike(p, nx, ny, depth, vx, vy, kick, thing, bumps) {
  p.x += nx * depth;
  p.y += ny * depth;
  const closing = (vx - p.vx) * nx + (vy - p.vy) * ny;
  if (closing <= 0) return;
  const power = (closing * 1.15 + kick) / (p.brT > 0 ? 2.5 : p.big > 0 ? 1.4 : 1);
  p.vx += nx * power;
  p.vy += ny * power;
  loseGrip(p, power);
  if (power > SUMO_CONFIG.BUMP_EVENT_MIN) p.chT = 0;
  bumps.push({ a: p.id, b: null, thing, x: p.x - nx * radiusOf(p), y: p.y - ny * radiusOf(p), power });
}

function hitThings(w, players, bumps) {
  if (w.map === 'beam') {
    const { angle, speed, reach } = beamAt(w);
    const [ux, uy] = [Math.cos(angle), Math.sin(angle)];
    for (const p of players) {
      if (p.safe > 0) continue;
      const s = Math.max(-BEAM.BACK, Math.min(reach, p.x * ux + p.y * uy));
      const [qx, qy] = [ux * s, uy * s];
      const d = Math.hypot(p.x - qx, p.y - qy);
      const min = radiusOf(p) + BEAM.HALF;
      if (d >= min) continue;
      const [nx, ny] = d > 1e-6 ? [(p.x - qx) / d, (p.y - qy) / d] : [-uy, ux];
      strike(p, nx, ny, min - d, -qy * speed, qx * speed, 0.8, 'beam', bumps);
    }
  } else if (w.map === 'bumper') {
    for (const spot of bumpersOf(w.rings, ALL_SUMO_TILES)) {
      if (Number(w.tiles[spot.id]) === TILE_GONE) continue;
      for (const p of players) {
        const d = Math.hypot(p.x - spot.x, p.y - spot.y);
        const min = radiusOf(p) + BUMPER_RADIUS;
        if (d >= min || p.safe > 0) continue;
        const [nx, ny] = d > 1e-6 ? [(p.x - spot.x) / d, (p.y - spot.y) / d] : [1, 0];
        strike(p, nx, ny, min - d, 0, 0, 4.6, 'bumper', bumps);
      }
    }
  } else if (w.map === 'snowball') {
    const ball = ballAt(w);
    if (!ball?.rolling) return;
    for (const p of players) {
      const d = Math.hypot(p.x - ball.x, p.y - ball.y);
      const min = radiusOf(p) + BALL.RADIUS;
      if (d >= min || p.safe > 0) continue;
      const [nx, ny] = d > 1e-6 ? [(p.x - ball.x) / d, (p.y - ball.y) / d] : [ball.dx, ball.dy];
      strike(p, nx, ny, min - d, ball.dx * BALL.SPEED, ball.dy * BALL.SPEED, 1.5, 'ball', bumps);
    }
  }
}

/** The seesaw leans towards the side with more weight, a little behind the people. */
function lean(w, players, dt) {
  let [x, y, all] = [0, 0, 0];
  for (const p of players) {
    const m = p.big > 0 ? SUMO_CONFIG.BIG_MASS : 1;
    x += p.x * m;
    y += p.y * m;
    all += m;
  }
  const reach = w.rings * 0.95 * (all || 1);
  const len = Math.hypot(x / reach, y / reach);
  const k = len > 1 ? 1 / len : 1;
  const blend = 1 - Math.exp(-1.5 * dt);
  w.tx += ((x / reach) * k - w.tx) * blend;
  w.ty += ((y / reach) * k - w.ty) * blend;
}

/**
 * Advance all given players in place by dt seconds. Returns every contact that transferred momentum.
 * w: the world of shared/sumoMaps.js (its clock moves along), or null for the classic flat ice.
 */
export function stepSumoPlayers(players, dt, w = null) {
  const bumps = [];
  const steps = Math.max(1, Math.ceil(dt / MAX_SUBSTEP_S));
  const h = dt / steps;
  for (let s = 0; s < steps; s++) {
    if (w) {
      w.t += h;
      if (w.map === 'tilt') lean(w, players, h);
    }
    for (const p of players) integrate(p, h, w);
    for (let i = 0; i < players.length; i++) {
      for (let j = i + 1; j < players.length; j++) collide(players[i], players[j], bumps, w);
    }
    if (w) hitThings(w, players, bumps);
  }
  return bumps;
}
