// One round of Sumo Arena, without any network: the room, the tower played alone and the tests all run this.
import { CROWD, PLAYER_COLORS, SUMO_CONFIG } from './protocol.js';
import { runSumoBots } from './sumoBot.js';
import { SUMO_CARD_IDS, SUMO_ITEM_IDS, SUMO_MAP_IDS, bumpersOf, createSumoWorld, holeOf } from './sumoMaps.js';
import {
  ALL_SUMO_TILES,
  TILE_GONE,
  TILE_SOLID,
  TILE_WARN,
  TILE_WORN,
  applyBrace,
  applyDash,
  arenaFor,
  chargeOf,
  firmAround,
  isSupported,
  loseGrip,
  radiusOf,
  startTiles,
  stepSumoPlayers,
  sumoTilesFor,
  tileAt,
} from './sumoPhysics.js';

/** Flat ice and nothing but the dash. */
export const CLASSIC_RULES = { skills: false, items: false, map: 'ice', card: null, mode: 'last' };

/** What a round is played with, from the room's settings. before: { map, card } of the last round, never the same again. */
export function pickRules(settings, round, before = {}, rng = Math.random) {
  if (settings.play === 'classic') return CLASSIC_RULES;
  const other = (ids, last) => {
    const list = ids.filter((id) => id !== last);
    return list[Math.floor(rng() * list.length)];
  };
  const map = SUMO_MAP_IDS.includes(settings.map) ? settings.map : other(SUMO_MAP_IDS, before.map);
  return {
    skills: true,
    items: settings.items !== false,
    map,
    card: settings.events !== false && round > 1 ? other(SUMO_CARD_IDS, before.card) : null,
    mode: settings.mode === 'crown' ? 'crown' : 'last',
  };
}

/**
 * Decide when every tile drops: outer rings first with some randomness mixed in,
 * accelerating until even the center is gone so a round can never stall.
 */
export function buildDropPlan(fightAt, rng = Math.random, playerCount = 2, { map = 'ice', mode = 'last' } = {}) {
  const { rings, delayMs, spanMs } = arenaFor(playerCount);
  const start = startTiles(map, playerCount);
  const tiles = sumoTilesFor(playerCount).filter((t) => start[t.id] !== TILE_GONE);
  // The donut is eaten from both sides
  const middle = (holeOf(rings) + rings) / 2 - 0.1;
  const depth = (t) => (map === 'ring' ? Math.abs(t.ring - middle) * 1.6 : t.ring);
  const order = tiles.map((t) => ({ id: t.id, ring: t.ring, key: depth(t) + rng() * 1.7 })).sort((a, b) => b.key - a.key);
  return order
    .map(({ id, ring }, i) => {
      const progress = ((i + 1) / order.length) ** 0.72;
      const warnAt = fightAt + delayMs + spanMs * progress;
      return { id, ring, warnAt, dropAt: warnAt + SUMO_CONFIG.TILE_WARN_MS };
    })
    .filter(({ ring }) => mode !== 'crown' || ring >= rings - 1) // People come back: most of the ice has to stay
    .map(({ id, warnAt, dropAt }) => ({ id, warnAt, dropAt }));
}

/** teams: { [id]: side } or null. spare: teammates only nudge each other. bots: { [id]: { style, skill, big } }. */
export function createSumoRuntime(
  playerIds,
  { round = 1, now = Date.now(), colors = {}, rng = Math.random, teams = null, spare = true, rules = CLASSIC_RULES, bots = {}, seed = Math.floor(rng() * 1e9) } = {}
) {
  const count = playerIds.length;
  const fightAt = now + (rules.skills ? SUMO_CONFIG.NEW_READY_MS : SUMO_CONFIG.READY_MS);
  const { rings, spawn: spawnRadius } = arenaFor(count);
  const tiles = startTiles(rules.map, count);
  const bumpers = rules.map === 'bumper' ? bumpersOf(rings, ALL_SUMO_TILES).map((b) => b.id) : [];
  const taken = new Set(bumpers);
  const players = {};
  playerIds.forEach((id, idx) => {
    // Evenly spaced circle, rotated each round so nobody keeps the same side
    const ang = (idx / count) * Math.PI * 2 + (round - 1) * 0.9 + Math.PI;
    let spot = { x: Math.cos(ang) * spawnRadius, y: Math.sin(ang) * spawnRadius };
    if (rules.map === 'clover' || rules.map === 'bumper') {
      const free = ALL_SUMO_TILES.filter((t) => t.id < tiles.length && tiles[t.id] !== TILE_GONE && t.ring < rings && !taken.has(t.id) && ![...taken].some((o) => Math.hypot(ALL_SUMO_TILES[o].x - t.x, ALL_SUMO_TILES[o].y - t.y) < 1.8));
      spot = free.reduce((a, b) => (Math.hypot(b.x - spot.x, b.y - spot.y) < Math.hypot(a.x - spot.x, a.y - spot.y) ? b : a));
      taken.add(spot.id);
    }
    players[id] = {
      id,
      x: spot.x,
      y: spot.y,
      vx: 0,
      vy: 0,
      mx: 0,
      my: 0,
      dashT: 0,
      cdT: 0,
      seq: 0,
      alive: true,
      color: colors[id] || PLAYER_COLORS[idx % PLAYER_COLORS.length],
      team: teams && spare ? teams[id] : undefined, // For the physics, see collide
      lastHitBy: null,
      lastHitAt: 0,
    };
    if (rules.card === 'giant') players[id].big = 9999;
    else if (bots[id]?.big) players[id].big = bots[id].big; // A boss of the tower: seconds until it shrinks
  });
  const rt = {
    players,
    teams,
    rules,
    bots,
    memos: {},
    rng,
    falls: [], // { id, at } in the order people left the ice
    kos: {}, // { [id]: how many people they threw off this round }
    streaks: {}, // { [id]: { at, n } }
    tiles,
    dropPlan: buildDropPlan(fightAt, rng, count, rules),
    roundStartedAt: now,
    fightAt,
    roundClosingAt: null,
    lastTickAt: now,
    world: rules.skills ? createSumoWorld({ map: rules.map, card: rules.card, seed, skills: true, rings }) : null,
    items: [], // { id, kind, x, y, at } at: when it has landed
    itemsRev: 0,
    itemId: 0,
    nextItemAt: fightAt + SUMO_CONFIG.ITEM_FIRST_MS,
    snow: [], // Snowballs in the air: { by, x, y, at }
    snowReady: {},
    wear: {}, // Thin ice: { [tile]: how often somebody stepped on it }
    stood: {},
    crown: null, // { by, x, y, safeUntil }
    hold: {}, // { [id]: seconds with the crown }
    back: {}, // Keep the crown: { [id]: when they return }
    queue: [], // What people did between two ticks
  };
  if (rules.mode === 'crown') rt.crown = { by: null, ...crownSpot(rt), safeUntil: 0 };
  return rt;
}

const round2 = (v) => Math.round(v * 100) / 100;
/** Only sent when they say something, so the old game keeps its small packets. */
const EXTRAS = ['ch', 'chT', 'dk', 'brT', 'bcT', 'stT', 'slT', 'heat', 'big', 'spr', 'bub', 'spk', 'safe', 'crown', 'out'];

export function serializePlayers(players) {
  const out = {};
  for (const [id, p] of Object.entries(players)) {
    const row = {
      x: round2(p.x),
      y: round2(p.y),
      vx: round2(p.vx),
      vy: round2(p.vy),
      mx: round2(p.mx),
      my: round2(p.my),
      dashT: round2(p.dashT),
      cdT: round2(p.cdT),
      seq: p.seq,
      alive: p.alive,
      color: p.color,
      team: p.team,
    };
    for (const key of EXTRAS) if (p[key]) row[key] = p[key] === true ? true : round2(p[key]);
    out[id] = row;
  }
  return out;
}

const solid = (rt, id) => id >= 0 && id < rt.tiles.length && rt.tiles[id] !== TILE_GONE && rt.tiles[id] !== TILE_WARN;

/** A tile that still holds for a while, away from people and things. Any firm one if there is none. */
function freeTile(rt, now, { far = 1.7, maxRing = 9, keepMs = 4_000 } = {}) {
  const until = Object.fromEntries(rt.dropPlan.map((d) => [d.id, d.warnAt]));
  const bumpers = rt.rules.map === 'bumper' ? new Set(bumpersOf(rt.world.rings, ALL_SUMO_TILES).map((b) => b.id)) : null;
  const all = ALL_SUMO_TILES.filter((t) => solid(rt, t.id) && !bumpers?.has(t.id));
  const firm = all.filter((t) => t.ring <= maxRing && (until[t.id] ?? Infinity) > now + keepMs);
  const things = [...Object.values(rt.players).filter((p) => p.alive), ...rt.items];
  const free = firm.filter((t) => things.every((o) => Math.hypot(o.x - t.x, o.y - t.y) >= far));
  const list = free.length ? free : firm.length ? firm : all;
  return list.length ? list[Math.floor(rt.rng() * list.length)] : null;
}

/** Where an item lands: well inside, firm all around, and about as far for one player as for the next. */
function itemTile(rt, now) {
  const until = Object.fromEntries(rt.dropPlan.map((d) => [d.id, d.warnAt]));
  const stays = (id) => solid(rt, id) && (until[id] ?? Infinity) > now + 5_000;
  const bumpers = rt.rules.map === 'bumper' ? bumpersOf(rt.world.rings, ALL_SUMO_TILES).map((b) => b.id) : [];
  const alive = Object.values(rt.players).filter((p) => p.alive);
  const far = (t, list, d) => list.every((o) => Math.hypot(o.x - t.x, o.y - t.y) >= d);
  const free = ALL_SUMO_TILES.filter((t) => t.ring <= rt.world.rings - 2 && stays(t.id) && !bumpers.includes(t.id) && far(t, alive, 1.7) && far(t, rt.items, 2.5));
  // Little ice left, or an arena of narrow paths: the best there is, but never a tile with water on half its sides
  const list = [6, 5, 4].map((n) => free.filter((t) => firmAround(t, stays) >= n)).find((l) => l.length);
  if (!list) return null;
  const unfair = (t) => {
    const [a, b = a] = alive.map((p) => Math.hypot(p.x - t.x, p.y - t.y)).sort((x, y) => x - y);
    return b - a;
  };
  const some = Array.from({ length: 3 }, () => list[Math.floor(rt.rng() * list.length)]);
  return some.reduce((best, t) => (unfair(t) < unfair(best) ? t : best));
}

function crownSpot(rt) {
  const bumpers = rt.rules.map === 'bumper' ? bumpersOf(rt.world.rings, ALL_SUMO_TILES) : [];
  // The tiles are in order from the middle outwards
  const t = ALL_SUMO_TILES.find((o) => solid(rt, o.id) && bumpers.every((b) => b.id !== o.id));
  return t ? { x: t.x, y: t.y } : { x: 0, y: 0 };
}

// ── What people do ──────────────────────────────────────────────

const cooldownOf = (rt) => (rt.rules.card === 'turbo' ? 0.45 : 1);

/** k: how hard the page says it was charged; the server's own clock has the last word. */
export function dashSumo(rt, id, dx, dy, { k = 0, now, lenient = 0 } = {}) {
  const p = rt.players[id];
  if (!p?.alive || now < rt.fightAt) return false;
  const held = rt.rules.skills ? Math.min(1, Math.max(0, Math.min(k, chargeOf({ chT: (p.chT || 0) + (p.chT ? lenient * 1.5 : 0) })))) : 0;
  if (!applyDash(p, dx, dy, lenient, held, cooldownOf(rt))) return false;
  rt.queue.push({ type: 'dash', playerId: id, ...(p.dk ? { k: round2(p.dk) } : null) });
  return true;
}

export function braceSumo(rt, id, { now, lenient = 0 } = {}) {
  const p = rt.players[id];
  if (!rt.rules.skills || !p?.alive || now < rt.fightAt || !applyBrace(p, lenient)) return false;
  rt.queue.push({ type: 'brace', playerId: id });
  return true;
}

/** Whoever fell off throws snowballs from the water. They push a little and never count as a hit. */
export function throwSnow(rt, id, x, y, now) {
  const p = rt.players[id];
  if (!rt.rules.skills || rt.rules.mode !== 'last' || !p || p.alive || p.out || rt.roundClosingAt || now < (rt.snowReady[id] || 0)) return false;
  const far = Math.hypot(x, y);
  const reach = rt.world.rings * 1.8;
  const k = far > reach ? reach / far : 1;
  const ball = { by: id, x: round2(x * k), y: round2(y * k), at: now + SUMO_CONFIG.SNOW_FLIGHT_MS };
  rt.snow.push(ball);
  rt.snowReady[id] = now + SUMO_CONFIG.SNOW_COOLDOWN_MS;
  rt.queue.push({ type: 'snow', by: id, x: ball.x, y: ball.y });
  return true;
}

// ── Parts of a tick ─────────────────────────────────────────────

function stepTiles(rt, now) {
  for (const drop of rt.dropPlan) {
    rt.tiles[drop.id] = now >= drop.dropAt ? TILE_GONE : now >= drop.warnAt ? TILE_WARN : rt.wear[drop.id] ? TILE_WORN : TILE_SOLID;
  }
}

function crackUnderfoot(rt, alive, now) {
  for (const p of alive) {
    const id = tileAt(p.x, p.y);
    if (id === rt.stood[p.id]) continue;
    rt.stood[p.id] = id;
    if (!solid(rt, id)) continue;
    rt.wear[id] = (rt.wear[id] || 0) + 1;
    if (rt.wear[id] < SUMO_CONFIG.WEAR_STEPS) continue;
    rt.wear[id] = 0;
    const drop = rt.dropPlan.find((d) => d.id === id);
    if (!drop) rt.dropPlan.push({ id, warnAt: now, dropAt: now + SUMO_CONFIG.TILE_WARN_MS });
    else if (drop.warnAt > now) Object.assign(drop, { warnAt: now, dropAt: now + SUMO_CONFIG.TILE_WARN_MS });
  }
}

const shove = (p, x, y, push, soft = 1) => {
  const d = Math.hypot(p.x - x, p.y - y);
  const [nx, ny] = d > 0.05 ? [(p.x - x) / d, (p.y - y) / d] : [1, 0];
  const k = (push * soft * (1 + (p.heat || 0) * SUMO_CONFIG.HEAT_PUSH)) / (p.brT > 0 ? 3 : p.big > 0 ? 1.6 : 1);
  p.vx += nx * k;
  p.vy += ny * k;
  loseGrip(p, k);
};

function takeItem(rt, p, item, alive, now, events) {
  const evt = { type: 'take', playerId: p.id, kind: item.kind, x: item.x, y: item.y };
  if (item.kind === 'bun') p.big = Math.max(p.big || 0, SUMO_CONFIG.BUN_S);
  else if (item.kind === 'spring') p.spr = 1;
  else if (item.kind === 'bubble') p.bub = 1;
  else if (item.kind === 'boots') p.spk = SUMO_CONFIG.BOOTS_S;
  else if (item.kind === 'cracker') {
    for (const o of alive) {
      const d = Math.hypot(o.x - item.x, o.y - item.y);
      if (o === p || d > SUMO_CONFIG.CRACKER_RADIUS || o.safe > 0) continue;
      const mates = Boolean(o.team && o.team === p.team);
      shove(o, item.x, item.y, SUMO_CONFIG.CRACKER_PUSH * (1 - (0.45 * d) / SUMO_CONFIG.CRACKER_RADIUS), mates ? SUMO_CONFIG.TEAMMATE_PUSH : 1);
      if (!mates) Object.assign(o, { lastHitBy: p.id, lastHitAt: now });
    }
  } else if (item.kind === 'patch') {
    const holes = rt.dropPlan.filter((d) => rt.tiles[d.id] === TILE_GONE).sort((a, b) => a.id - b.id).slice(0, SUMO_CONFIG.PATCH_TILES);
    for (const d of holes) {
      d.warnAt = now + SUMO_CONFIG.PATCH_MS + rt.rng() * 3_000;
      d.dropAt = d.warnAt + SUMO_CONFIG.TILE_WARN_MS;
      rt.tiles[d.id] = TILE_SOLID;
    }
  }
  events.push(evt);
}

function stepItems(rt, alive, now, events) {
  const was = rt.items.length;
  rt.items = rt.items.filter((it) => rt.tiles[tileAt(it.x, it.y)] !== TILE_GONE);
  for (const it of [...rt.items]) {
    if (now < it.at) continue;
    const p = alive.find((o) => !(o.safe > 0) && Math.hypot(o.x - it.x, o.y - it.y) < radiusOf(o) + SUMO_CONFIG.ITEM_REACH);
    if (!p) continue;
    rt.items = rt.items.filter((o) => o !== it);
    takeItem(rt, p, it, alive, now, events);
  }
  const many = alive.length;
  if (now >= rt.nextItemAt && !rt.roundClosingAt) {
    rt.nextItemAt = now + Math.max(2_200, 6_200 - many * 420) * (0.75 + rt.rng() * 0.5);
    const over = rt.rules.mode === 'last' && now > rt.fightAt + SUMO_CONFIG.ITEM_UNTIL_MS;
    const spot = !over && rt.items.length < (many > 4 ? 5 : 3) && itemTile(rt, now);
    if (spot) {
      const gone = rt.dropPlan.filter((d) => rt.tiles[d.id] === TILE_GONE).length;
      const kinds = SUMO_ITEM_IDS.filter((k) => (k !== 'patch' || gone >= 8) && (k !== 'bun' || rt.rules.card !== 'giant'));
      rt.items.push({ id: ++rt.itemId, kind: kinds[Math.floor(rt.rng() * kinds.length)], x: round2(spot.x), y: round2(spot.y), at: now + SUMO_CONFIG.ITEM_FALL_MS });
      rt.itemsRev++;
    }
  }
  if (rt.items.length !== was) rt.itemsRev++;
}

function stepSnow(rt, alive, now) {
  if (rt.snow.length === 0) return;
  for (const ball of rt.snow.filter((b) => now >= b.at)) {
    for (const p of alive) {
      if (p.safe > 0 || (rt.teams && rt.teams[ball.by] === rt.teams[p.id])) continue;
      if (Math.hypot(p.x - ball.x, p.y - ball.y) > SUMO_CONFIG.SNOW_RADIUS + radiusOf(p) * 0.5) continue;
      shove(p, ball.x, ball.y, SUMO_CONFIG.SNOW_PUSH);
      p.chT = 0;
    }
  }
  rt.snow = rt.snow.filter((b) => now < b.at);
}

function giveCrown(rt, p, now, events) {
  if (rt.crown.by && rt.players[rt.crown.by]) rt.players[rt.crown.by].crown = 0;
  rt.crown.by = p.id;
  rt.crown.safeUntil = now + SUMO_CONFIG.CROWN_KEEP_S * 1000;
  p.crown = 1;
  events.push({ type: 'crown', playerId: p.id });
}

function stepCrown(rt, alive, bumps, now, dtSec, events) {
  const { crown } = rt;
  if (crown.by) {
    for (const bump of bumps) {
      if (!bump.by || bump.by === crown.by || bump.parry || bump.pop || now < crown.safeUntil) continue;
      const loser = bump.by === bump.a ? bump.b : bump.a;
      if (loser === crown.by && rt.players[bump.by].alive) giveCrown(rt, rt.players[bump.by], now, events);
    }
    const p = rt.players[crown.by];
    if (p.alive) {
      rt.hold[p.id] = (rt.hold[p.id] || 0) + dtSec;
      Object.assign(crown, { x: p.x, y: p.y });
    }
  } else {
    if (!solid(rt, tileAt(crown.x, crown.y))) Object.assign(crown, crownSpot(rt));
    const p = alive.find((o) => !(o.safe > 0) && Math.hypot(o.x - crown.x, o.y - crown.y) < radiusOf(o) + SUMO_CONFIG.ITEM_REACH);
    if (p) giveCrown(rt, p, now, events);
  }
}

function comeBack(rt, now, events) {
  for (const [id, at] of Object.entries(rt.back)) {
    if (now < at) continue;
    delete rt.back[id];
    const p = rt.players[id];
    const spot = freeTile(rt, now, { far: 2.4, maxRing: rt.rules.map === 'ring' ? holeOf(rt.world.rings) + 1 : 3 });
    if (!spot || p.out) continue;
    Object.assign(p, { x: spot.x, y: spot.y, vx: 0, vy: 0, dashT: 0, cdT: 0, chT: 0, ch: false, brT: 0, bcT: 0, stT: 0, slT: 0, spr: 0, bub: 0, spk: 0, heat: (p.heat || 0) / 2, safe: SUMO_CONFIG.SAFE_S, alive: true, lastHitBy: null });
    events.push({ type: 'back', playerId: id });
  }
}

function dropPlayer(rt, p, now, events) {
  p.alive = false;
  const credited = p.lastHitBy && now - p.lastHitAt <= SUMO_CONFIG.HIT_CREDIT_MS;
  const by = credited ? p.lastHitBy : null;
  rt.falls.push({ id: p.id, at: now });
  const fall = { type: 'fall', playerId: p.id, by };
  if (by && !(rt.teams && rt.teams[by] === rt.teams[p.id])) {
    rt.kos[by] = (rt.kos[by] || 0) + 1;
    const last = rt.streaks[by];
    const n = last && now - last.at <= SUMO_CONFIG.STREAK_MS ? last.n + 1 : 1;
    rt.streaks[by] = { at: now, n };
    if (n > 1) fall.streak = n;
  }
  if (rt.rules.mode === 'crown') {
    rt.back[p.id] = now + SUMO_CONFIG.RESPAWN_MS;
    if (p.crown) {
      p.crown = 0;
      Object.assign(rt.crown, { by: null, ...crownSpot(rt) });
    }
  }
  events.push(fall);
}

export const crownHold = (count) => (count >= CROWD ? SUMO_CONFIG.CROWN_HOLD_CROWD_S : SUMO_CONFIG.CROWN_HOLD_S);

/** Seconds with the crown, for a team all of them together. */
export const heldBy = (rt, side) => (rt.teams ? Object.entries(rt.hold).reduce((sum, [id, s]) => sum + (rt.teams[id] === side ? s : 0), 0) : rt.hold[side] || 0);

function crownResult(rt, now) {
  const sides = rt.teams ? [...new Set(Object.values(rt.teams))] : Object.keys(rt.players);
  const ranked = sides.filter((s) => rt.teams || !rt.players[s].out).map((s) => [s, heldBy(rt, s)]).sort((a, b) => b[1] - a[1]);
  const [first, second] = ranked;
  const over = first?.[1] >= crownHold(Object.keys(rt.players).length) || now >= rt.fightAt + SUMO_CONFIG.CROWN_LIMIT_MS;
  const winner = first?.[1] > 0 && first[1] > (second?.[1] || 0) ? first[0] : null;
  return { roundDone: Boolean(over), winnerId: over && !rt.teams ? winner : null, winnerTeam: over && rt.teams ? winner : null };
}

/** Pure simulation step for one tick (exported for deterministic unit tests). */
export function stepSumoRuntime(rt, now, dtSec) {
  const events = [];
  const crownMode = rt.rules.mode === 'crown';
  if (rt.rules.card === 'crack' && now >= rt.fightAt) crackUnderfoot(rt, Object.values(rt.players).filter((p) => p.alive), now);
  stepTiles(rt, now);

  if (now >= rt.fightAt) {
    if (crownMode) comeBack(rt, now, events);
    runSumoBots(rt, now, {
      dash: (id, dx, dy, k) => dashSumo(rt, id, dx, dy, { k, now }),
      brace: (id) => braceSumo(rt, id, { now }),
      throwSnow: (id, x, y) => throwSnow(rt, id, x, y, now),
    });
    const alive = Object.values(rt.players).filter((p) => p.alive);
    if (rt.world) {
      rt.world.t = Math.max(0, (now - rt.fightAt) / 1000 - dtSec);
      rt.world.tiles = rt.tiles;
    }
    const bumps = stepSumoPlayers(alive, dtSec, rt.world);
    for (const bump of bumps) {
      const a = rt.players[bump.a];
      const b = rt.players[bump.b];
      if (b && !bump.mates) {
        a.lastHitBy = b.id;
        a.lastHitAt = now;
        b.lastHitBy = a.id;
        b.lastHitAt = now;
      }
      if (bump.power >= SUMO_CONFIG.BUMP_EVENT_MIN || bump.parry || bump.pop) {
        const evt = { type: 'bump', a: bump.a, b: bump.b, x: round2(bump.x), y: round2(bump.y), power: round2(bump.power) };
        for (const key of ['parry', 'pop', 'thing']) if (bump[key]) evt[key] = bump[key];
        events.push(evt);
      }
    }
    stepSnow(rt, alive, now);
    if (rt.rules.items) stepItems(rt, alive, now, events);
    if (crownMode && !rt.roundClosingAt) stepCrown(rt, alive, bumps, now, dtSec, events);

    for (const p of alive) if (!isSupported(p.x, p.y, rt.tiles)) dropPlayer(rt, p, now, events);
  }
  events.unshift(...rt.queue.splice(0));

  if (crownMode) return { events, ...crownResult(rt, now) };

  const survivors = Object.values(rt.players).filter((p) => p.alive);
  const sidesLeft = rt.teams ? new Set(survivors.map((p) => rt.teams[p.id])).size : survivors.length;
  if (sidesLeft <= 1 && !rt.roundClosingAt) {
    // Short grace so two players falling together count as a draw. With the new rules the one who falls later has won
    rt.roundClosingAt = survivors.length === 0 || rt.rules.skills ? now : now + SUMO_CONFIG.FALL_TIE_GRACE_MS;
    const final = events.findLast((e) => e.type === 'fall');
    if (final && rt.rules.skills) final.last = true;
  }
  const roundDone = Boolean(rt.roundClosingAt && now >= rt.roundClosingAt);
  const won = roundDone && survivors.length > 0;
  return {
    events,
    roundDone,
    winnerId: won && survivors.length === 1 && !rt.teams ? survivors[0].id : null,
    winnerTeam: won && rt.teams ? rt.teams[survivors[0].id] : null,
  };
}

/** The points of a round for a full table: { [id]: { place, kos, points } }. Whoever fell in the same moment shares a place. */
export function crowdGains(rt) {
  const ids = Object.keys(rt.players);
  const fellAt = Object.fromEntries(rt.falls.map((f) => [f.id, f.at]));
  const lasted = (id) => {
    if (rt.rules?.mode === 'crown') return rt.players[id].out ? -1 : rt.hold[id] || 0;
    return rt.players[id].alive ? Infinity : fellAt[id] ?? -1; // -1: gave up or left
  };
  const idle = (id) => rt.rules?.mode === 'crown' && lasted(id) === 0; // Never had the crown: a place, but no points for it
  return Object.fromEntries(
    ids.map((id) => {
      const place = 1 + ids.filter((other) => lasted(other) > lasted(id)).length;
      const kos = rt.kos[id] || 0;
      return [id, { place, kos, points: (lasted(id) < 0 || idle(id) ? 0 : SUMO_CONFIG.CROWD_POINTS[place - 1] || 0) + kos }];
    })
  );
}

const packItems = (rt) => rt.items.map((it) => [it.id, it.kind, it.x, it.y, it.at]);

/** The part of a round every page needs to begin or to come back into it. */
export const roundView = (rt) => ({
  players: serializePlayers(rt.players),
  tiles: rt.tiles.join(''),
  fightAt: rt.fightAt,
  rules: rt.rules,
  seed: rt.world?.seed ?? 0,
  items: packItems(rt),
  crown: rt.crown ? [rt.crown.by, round2(rt.crown.x), round2(rt.crown.y)] : null,
  hold: rt.hold,
});

/** What is sent every tick. */
export function tickView(rt, now) {
  const out = { t: now, players: serializePlayers(rt.players), tiles: rt.tiles.join('') };
  if (rt.world?.map === 'tilt') out.lean = [Math.round(rt.world.tx * 1000) / 1000, Math.round(rt.world.ty * 1000) / 1000];
  if (rt.itemsRev !== rt.sentItems) {
    rt.sentItems = rt.itemsRev;
    out.items = packItems(rt);
  }
  if (rt.crown) {
    out.crown = [rt.crown.by, round2(rt.crown.x), round2(rt.crown.y)];
    out.hold = Object.fromEntries(Object.entries(rt.hold).map(([id, s]) => [id, Math.round(s * 10) / 10]));
  }
  return out;
}
