// Sumo Arena physics shared by the Durable Object (authority) and the browser (prediction).
// Everything here is pure and timestep-independent so both sides agree at any tick/frame rate.
import { SUMO_CONFIG } from './protocol.js';

const SQRT3 = Math.sqrt(3);
const MAX_SUBSTEP_S = 0.017;

export const TILE_SOLID = 0;
export const TILE_WARN = 1;
export const TILE_GONE = 2;

const HEX_NEIGHBORS = [
  [0, 0],
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, -1],
  [-1, 1],
];

// Pointy-top hex grid, ordered from center ring outward. Index in this list = tile id, so the small arena is
// simply the beginning of the big one: a match uses as many tiles as its state has entries.
export const ALL_SUMO_TILES = buildHexTiles(SUMO_CONFIG.BIG_RINGS);
export const SUMO_TILES = ALL_SUMO_TILES.filter((t) => t.ring <= SUMO_CONFIG.RINGS);
export const sumoTilesFor = (playerCount) => (playerCount >= SUMO_CONFIG.BIG_FROM ? ALL_SUMO_TILES : SUMO_TILES);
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

/** Clamp a raw input vector to the unit disc (diagonals are never faster). */
export function clampInput(mx, my) {
  const x = Number.isFinite(mx) ? mx : 0;
  const y = Number.isFinite(my) ? my : 0;
  const len = Math.hypot(x, y);
  return len > 1 ? { mx: x / len, my: y / len } : { mx: x, my: y };
}

/** Launch a dash. Returns false (state untouched) while cooling down or without a direction. */
export function applyDash(p, dx, dy, cooldownLeniencyS = 0) {
  const len = Math.hypot(dx, dy);
  if (!(len > 1e-3) || p.cdT > cooldownLeniencyS) return false;
  p.vx = p.vx * SUMO_CONFIG.DASH_CARRY + (dx / len) * SUMO_CONFIG.DASH_SPEED;
  p.vy = p.vy * SUMO_CONFIG.DASH_CARRY + (dy / len) * SUMO_CONFIG.DASH_SPEED;
  p.dashT = SUMO_CONFIG.DASH_ACTIVE_S;
  p.cdT = SUMO_CONFIG.DASH_COOLDOWN_S;
  return true;
}

function integrate(p, dt) {
  // Closed-form solution of v' = accel * input - drag * v
  const drag = SUMO_CONFIG.ICE_DRAG;
  const decay = Math.exp(-drag * dt);
  const tx = (p.mx * SUMO_CONFIG.MOVE_ACCEL) / drag;
  const ty = (p.my * SUMO_CONFIG.MOVE_ACCEL) / drag;
  p.x += tx * dt + ((p.vx - tx) * (1 - decay)) / drag;
  p.y += ty * dt + ((p.vy - ty) * (1 - decay)) / drag;
  p.vx = tx + (p.vx - tx) * decay;
  p.vy = ty + (p.vy - ty) * decay;
  p.dashT = Math.max(0, p.dashT - dt);
  p.cdT = Math.max(0, p.cdT - dt);
}

function collide(a, b, bumps) {
  const minDist = SUMO_CONFIG.PLAYER_RADIUS * 2;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dist = Math.hypot(dx, dy);
  if (dist >= minDist) return;
  // Exactly stacked players have no normal: separate them along x
  const nx = dist > 1e-6 ? dx / dist : 1;
  const ny = dist > 1e-6 ? dy / dist : 0;
  const push = (minDist - dist) / 2;
  a.x -= nx * push;
  a.y -= ny * push;
  b.x += nx * push;
  b.y += ny * push;

  const closing = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
  if (closing <= 0) return;

  // Players only carry a team when teammates are to be spared: they get a nudge, never a blow
  const mates = Boolean(a.team && a.team === b.team);
  const impulse = ((1 + SUMO_CONFIG.RESTITUTION) / 2) * closing * (mates ? SUMO_CONFIG.TEAMMATE_PUSH : 1);
  // A dash only earns its bonus when the dasher is really driving into the other player
  const aDashHit = !mates && a.dashT > 0 && a.vx * nx + a.vy * ny > 1;
  const bDashHit = !mates && b.dashT > 0 && -(b.vx * nx + b.vy * ny) > 1;
  const toB = impulse + (aDashHit ? SUMO_CONFIG.DASH_HIT_BONUS : 0);
  const toA = impulse + (bDashHit ? SUMO_CONFIG.DASH_HIT_BONUS : 0);
  a.vx -= nx * toA;
  a.vy -= ny * toA;
  b.vx += nx * toB;
  b.vy += ny * toB;
  if (aDashHit) a.dashT = 0;
  if (bDashHit) b.dashT = 0;

  bumps.push({
    a: a.id,
    b: b.id,
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
    power: Math.max(toA, toB),
    mates,
  });
}

/** Advance all given players in place by dt seconds. Returns every contact that transferred momentum. */
export function stepSumoPlayers(players, dt) {
  const bumps = [];
  const steps = Math.max(1, Math.ceil(dt / MAX_SUBSTEP_S));
  const h = dt / steps;
  for (let s = 0; s < steps; s++) {
    for (const p of players) integrate(p, h);
    for (let i = 0; i < players.length; i++) {
      for (let j = i + 1; j < players.length; j++) collide(players[i], players[j], bumps);
    }
  }
  return bumps;
}
