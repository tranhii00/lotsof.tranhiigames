import {
  BOMB_CONFIG,
  DEFAULT_SETTINGS,
  EVENTS,
  GAME_TYPES,
  PLAYER_COLORS,
} from '../../shared/protocol.js';
import {
  CRATE,
  DIRS,
  FLOOR,
  STONE,
  bombCovers,
  buildStonePlan,
  canBombEnter,
  cellAt,
  cellIndex,
  computeBlast,
  findKick,
  walk,
  walkSpeed,
} from '../../shared/bombRules.js';
import { validateBombInput, validateBombPlace } from '../validators.js';

const { COLS, ROWS } = BOMB_CONFIG;

// Top-left quarter of each map (7×6); the rest is mirrored so every corner is equally good
export const BOMB_LAYOUTS = [
  ['.......', '.#.#.#.', '.......', '.#.#.#.', '.......', '.#.#.#.'],
  ['.......', '.##.#.#', '.#.....', '...#.#.', '.#...#.', '...#..#'],
  ['.......', '.#..#..', '..#...#', '.#..#..', '...#...', '..#..#.'],
];

const CORNERS = [
  [0, 0],
  [COLS - 1, ROWS - 1],
  [COLS - 1, 0],
  [0, ROWS - 1],
];

function getOrderedPlayerIds(room) {
  return Object.values(room.players || {})
    .sort((a, b) => (a.slotIndex ?? 0) - (b.slotIndex ?? 0))
    .map((p) => p.id);
}

function shuffle(list, rng) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Mirrored map plus the items hidden inside its crates (the same loot in every quarter). */
export function buildBombMap(layout, rng = Math.random) {
  const quarter = BOMB_LAYOUTS[layout % BOMB_LAYOUTS.length].map((row) => [...row]);
  quarter.forEach((row, r) =>
    row.forEach((cell, c) => {
      const isSpawn = c + r <= 1;
      if (cell === FLOOR && !isSpawn && rng() < BOMB_CONFIG.CRATE_RATE) row[c] = CRATE;
    })
  );

  const grid = [];
  const quarters = new Map();
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const cell = quarter[Math.min(r, ROWS - 1 - r)][Math.min(c, COLS - 1 - c)];
      grid.push(cell);
      if (cell !== CRATE) continue;
      const onAxis = c === (COLS - 1) / 2 || r === (ROWS - 1) / 2;
      const key = onAxis ? 'axis' : `${c < COLS / 2}|${r < ROWS / 2}`;
      if (!quarters.has(key)) quarters.set(key, []);
      quarters.get(key).push(cellIndex(c, r));
    }
  }

  const hidden = new Map();
  const quarterLoot = ['bomb', 'bomb', 'fire', 'fire', 'speed', 'speed', rng() < 0.5 ? 'kick' : 'shield'];
  const axisLoot = ['bomb', 'fire', 'speed', 'kick', 'shield'];
  for (const [key, cells] of quarters) {
    const loot = key === 'axis' ? axisLoot : quarterLoot;
    shuffle(cells, rng).slice(0, loot.length).forEach((idx, i) => hidden.set(idx, loot[i]));
  }
  return { grid, hidden };
}

export function createBombRuntime(
  playerIds,
  { round = 1, layout = 0, now = Date.now(), colors = {}, rng = Math.random } = {}
) {
  const { grid, hidden } = buildBombMap(layout, rng);
  const players = {};
  playerIds.forEach((id, idx) => {
    // Two players always start in opposite corners; everyone moves on to another corner each round
    const [x, y] = playerIds.length === 2 ? CORNERS[((round - 1) % 2) * 2 + idx] : CORNERS[(idx + round - 1) % 4];
    players[id] = {
      id,
      x,
      y,
      d: 0,
      d2: 0,
      face: y === 0 ? 3 : 1,
      moving: false,
      alive: true,
      seq: 0,
      bombs: BOMB_CONFIG.START_BOMBS,
      range: BOMB_CONFIG.START_RANGE,
      speed: 0,
      kick: false,
      shield: false,
      safeUntil: 0,
      loot: [], // Everything picked up, part of it is dropped on death
      color: colors[id] || PLAYER_COLORS[idx % PLAYER_COLORS.length],
    };
  });
  const fightAt = now + BOMB_CONFIG.READY_MS;
  return {
    layout: layout % BOMB_LAYOUTS.length,
    grid,
    hidden,
    items: new Map(), // cell index -> { kind, guardUntil }
    flames: new Map(), // cell index -> { until, owner }
    bombs: [],
    nextBombId: 1,
    players,
    stonePlan: buildStonePlan(grid),
    stonesDropped: 0,
    mapDirty: true,
    fightAt,
    suddenAt: fightAt + BOMB_CONFIG.SUDDEN_DELAY_MS,
    roundClosingAt: null,
    lastTickAt: now,
  };
}

const alivePlayers = (rt) => Object.values(rt.players).filter((p) => p.alive);
const isInCell = (p, c, r) => Math.round(p.x) === c && Math.round(p.y) === r;

function applyItem(p, kind) {
  if (kind === 'bomb') p.bombs = Math.min(BOMB_CONFIG.MAX_BOMBS, p.bombs + 1);
  else if (kind === 'fire') p.range = Math.min(BOMB_CONFIG.MAX_RANGE, p.range + 1);
  else if (kind === 'speed') p.speed = Math.min(BOMB_CONFIG.MAX_SPEED_LEVEL, p.speed + 1);
  else p[kind] = true;
  p.loot.push(kind);
}

function killPlayer(rt, p, { by = null, cause }, now, rng, events) {
  p.alive = false;
  p.moving = false;
  // Part of the loot scatters over the map, so leaders are worth hunting
  const spots = [];
  rt.grid.forEach((cell, idx) => {
    if (cell !== FLOOR || rt.items.has(idx) || rt.flames.has(idx)) return;
    const c = idx % COLS;
    const r = Math.floor(idx / COLS);
    if (rt.bombs.some((b) => bombCovers(b, c, r)) || alivePlayers(rt).some((o) => isInCell(o, c, r))) return;
    spots.push(idx);
  });
  const lost = shuffle(p.loot, rng).slice(0, BOMB_CONFIG.DEATH_DROPS);
  const drops = [];
  shuffle(spots, rng)
    .slice(0, lost.length)
    .forEach((idx, i) => {
      rt.items.set(idx, { kind: lost[i], guardUntil: now + BOMB_CONFIG.ITEM_GUARD_MS });
      drops.push([idx % COLS, Math.floor(idx / COLS), lost[i]]);
    });
  if (drops.length > 0) rt.mapDirty = true;
  events.push({ type: 'death', playerId: p.id, by, cause, x: p.x, y: p.y, drops });
}

function dropStones(rt, now, rng, events) {
  while (rt.stonesDropped < rt.stonePlan.length) {
    const landAt = rt.suddenAt + rt.stonesDropped * BOMB_CONFIG.STONE_STEP_MS + BOMB_CONFIG.STONE_WARN_MS;
    if (now < landAt) return;
    for (const [c, r] of rt.stonePlan[rt.stonesDropped]) {
      const idx = cellIndex(c, r);
      rt.grid[idx] = STONE;
      rt.items.delete(idx);
      rt.hidden.delete(idx);
      rt.flames.delete(idx);
      rt.bombs = rt.bombs.filter((b) => !bombCovers(b, c, r));
      for (const p of alivePlayers(rt)) {
        if (isInCell(p, c, r)) {
          killPlayer(rt, p, { cause: 'stone' }, now, rng, events);
        } else if (Math.abs(p.x - c) < 1 && Math.abs(p.y - r) < 1) {
          p.x = Math.round(p.x); // Only brushed by the stone: pushed back into their own cell
          p.y = Math.round(p.y);
        }
      }
    }
    rt.stonesDropped += 1;
    rt.mapDirty = true;
  }
}

function tryKick(rt, p, d, events) {
  const bomb = findKick(p, d, rt.grid, rt.bombs, Object.values(rt.players));
  if (!bomb) return false;
  bomb.slide = d;
  events.push({ type: 'kick', playerId: p.id, bombId: bomb.id });
  return true;
}

function slideBomb(rt, bomb, dist) {
  const dir = DIRS[bomb.slide];
  const axis = dir.x ? 'x' : 'y';
  const players = Object.values(rt.players);
  let left = dist;
  while (left > 1e-6 && bomb.slide) {
    if (
      Number.isInteger(bomb[axis]) &&
      !canBombEnter(bomb, bomb.x + dir.x, bomb.y + dir.y, rt.grid, rt.bombs, players)
    ) {
      bomb.slide = 0;
      return;
    }
    const target = dir[axis] > 0 ? Math.floor(bomb[axis]) + 1 : Math.ceil(bomb[axis]) - 1;
    const gap = Math.abs(target - bomb[axis]);
    const move = Math.min(gap, left);
    bomb[axis] = move >= gap - 1e-6 ? target : bomb[axis] + dir[axis] * move;
    left -= move;
  }
}

function explodeBomb(rt, bomb, now, events) {
  rt.bombs = rt.bombs.filter((b) => b !== bomb);
  const c = Math.round(bomb.x);
  const r = Math.round(bomb.y);
  const { arms, cells, broken } = computeBlast(rt.grid, c, r, bomb.range);

  for (const [cc, rr] of cells) {
    const idx = cellIndex(cc, rr);
    rt.flames.set(idx, { until: now + BOMB_CONFIG.FLAME_MS, owner: bomb.owner });
    const item = rt.items.get(idx);
    if (item && now >= item.guardUntil) {
      rt.items.delete(idx);
      rt.mapDirty = true;
    }
    for (const other of rt.bombs) {
      if (Math.round(other.x) === cc && Math.round(other.y) === rr) {
        other.explodeAt = Math.min(other.explodeAt, now + BOMB_CONFIG.CHAIN_MS);
      }
    }
  }
  for (const [cc, rr] of broken) {
    const idx = cellIndex(cc, rr);
    rt.grid[idx] = FLOOR;
    const kind = rt.hidden.get(idx);
    if (kind) {
      rt.hidden.delete(idx);
      rt.items.set(idx, { kind, guardUntil: now + BOMB_CONFIG.ITEM_GUARD_MS });
    }
    rt.mapDirty = true;
  }
  events.push({ type: 'explode', bombId: bomb.id, owner: bomb.owner, c, r, arms, broken });
}

/** Pure simulation step for one tick (exported for deterministic unit tests). */
export function stepBombRuntime(rt, now, dtSec, rng = Math.random) {
  const events = [];
  // Stones stop once the round is decided, or the next one would turn the winner's round into a draw
  if (!rt.roundClosingAt) dropStones(rt, now, rng, events);

  if (now >= rt.fightAt) {
    for (const p of alivePlayers(rt)) {
      const walked = walk(p, p.d, p.d2, walkSpeed(p.speed) * dtSec, rt.grid, rt.bombs, (d) =>
        tryKick(rt, p, d, events)
      );
      p.moving = walked > 0;
      if (walked || p.d) p.face = walked || p.d;

      const c = Math.round(p.x);
      const r = Math.round(p.y);
      const item = rt.items.get(cellIndex(c, r));
      if (item) {
        rt.items.delete(cellIndex(c, r));
        rt.mapDirty = true;
        applyItem(p, item.kind);
        events.push({ type: 'pickup', playerId: p.id, kind: item.kind, c, r });
      }
    }
  }

  for (const bomb of rt.bombs) {
    if (bomb.slide) slideBomb(rt, bomb, BOMB_CONFIG.KICK_SPEED * dtSec);
  }
  for (const bomb of rt.bombs.filter((b) => now >= b.explodeAt)) explodeBomb(rt, bomb, now, events);

  for (const [idx, flame] of rt.flames) {
    if (now >= flame.until) rt.flames.delete(idx);
  }
  for (const p of alivePlayers(rt)) {
    const flame = rt.flames.get(cellIndex(Math.round(p.x), Math.round(p.y)));
    if (!flame || now < p.safeUntil) continue;
    if (p.shield) {
      p.shield = false;
      p.safeUntil = now + BOMB_CONFIG.SHIELD_SAFE_MS;
      events.push({ type: 'shield', playerId: p.id });
    } else {
      killPlayer(rt, p, { by: flame.owner, cause: 'bomb' }, now, rng, events);
    }
  }

  const survivors = alivePlayers(rt);
  if (survivors.length <= 1 && !rt.roundClosingAt) {
    // The last one standing must also outlive the flames that are still burning
    rt.roundClosingAt = survivors.length === 0 ? now : now + BOMB_CONFIG.TIE_GRACE_MS;
  }
  const roundDone = Boolean(rt.roundClosingAt && now >= rt.roundClosingAt);
  return { events, roundDone, winnerId: roundDone && survivors.length === 1 ? survivors[0].id : null };
}

/** Drop a bomb where the player saw themselves standing, as long as the server roughly agrees. */
export function placeBomb(rt, playerId, now, wanted = null) {
  const p = rt.players[playerId];
  if (!p?.alive || now < rt.fightAt) return null;
  if (rt.bombs.filter((b) => b.owner === playerId).length >= p.bombs) return null;
  let c = Math.round(p.x);
  let r = Math.round(p.y);
  if (wanted && Math.abs(wanted.c - p.x) + Math.abs(wanted.r - p.y) <= 1) ({ c, r } = wanted);
  if (cellAt(rt.grid, c, r) !== FLOOR || rt.bombs.some((b) => bombCovers(b, c, r))) return null;
  const bomb = {
    id: rt.nextBombId++,
    owner: playerId,
    x: c,
    y: r,
    range: p.range,
    slide: 0,
    explodeAt: now + BOMB_CONFIG.FUSE_MS,
  };
  rt.bombs.push(bomb);
  return bomb;
}

const round3 = (v) => Math.round(v * 1000) / 1000;

function serializePlayers(rt, now) {
  const out = {};
  for (const [id, p] of Object.entries(rt.players)) {
    out[id] = {
      x: round3(p.x),
      y: round3(p.y),
      d: p.d,
      d2: p.d2,
      face: p.face,
      moving: p.moving,
      alive: p.alive,
      seq: p.seq,
      bombs: p.bombs,
      range: p.range,
      speed: p.speed,
      kick: p.kick,
      shield: p.shield,
      safeMs: Math.max(0, p.safeUntil - now),
      color: p.color,
    };
  }
  return out;
}

const serializeBombs = (rt, now) =>
  rt.bombs.map((b) => ({
    id: b.id,
    owner: b.owner,
    x: round3(b.x),
    y: round3(b.y),
    range: b.range,
    slide: b.slide,
    left: Math.max(0, b.explodeAt - now),
  }));

const serializeMap = (rt) => ({
  grid: rt.grid.join(''),
  items: [...rt.items].map(([idx, { kind }]) => [idx % COLS, Math.floor(idx / COLS), kind]),
});

// ── Durable Object Integration ──────────────────────────────────

function buildRoundPayload(gs, rt) {
  const now = Date.now();
  return {
    round: gs.round,
    targetScore: gs.targetScore,
    scores: gs.scores,
    eliminated: gs.eliminated || {},
    players: rt ? serializePlayers(rt, now) : {},
    bombs: rt ? serializeBombs(rt, now) : [],
    ...(rt ? serializeMap(rt) : { grid: '', items: [] }),
    layout: rt ? rt.layout : 0,
    fightAt: rt ? rt.fightAt : 0,
    suddenAt: rt ? rt.suddenAt : 0,
  };
}

export function buildBombClientSnapshot(ctx, room) {
  const gs = room.gameState;
  if (!gs) return null;
  return { ...buildRoundPayload(gs, ctx.bombRuntime), phase: gs.phase || 'fighting' };
}

export async function initBombArena(ctx, room) {
  ctx.stopTankLoop();
  await ctx.clearAlarm();

  const settings = {
    ...DEFAULT_SETTINGS.bomb_arena,
    ...(room.settings?.[GAME_TYPES.BOMB_ARENA] || {}),
  };
  const playerIds = getOrderedPlayerIds(room);
  room.gameState = {
    round: 1,
    firstLayout: Math.floor(Math.random() * BOMB_LAYOUTS.length),
    targetScore: settings.targetScore,
    scores: Object.fromEntries(playerIds.map((id) => [id, 0])),
    eliminated: {},
    phase: 'fighting',
    settings,
    lastWinnerId: null,
    lastWinnerName: '',
    lastReason: null,
    rematchRequests: {},
    lobbyRequests: {},
  };
  ctx.saveRoom(room);

  ctx.broadcast(EVENTS.GAME_STARTED, {
    gameType: GAME_TYPES.BOMB_ARENA,
    targetScore: settings.targetScore,
    scores: room.gameState.scores,
    settings,
  });
  ctx.broadcast(
    EVENTS.SYSTEM_MSG,
    ctx.sysMsg(`Bắt đầu Đặt Bom (${playerIds.length} người) — đạt ${settings.targetScore} điểm để thắng!`)
  );

  startBombRound(ctx, room);
}

export function startBombRound(ctx, room) {
  ctx.stopTankLoop();
  const gs = room.gameState;
  if (!gs || room.status !== 'playing') return;

  const activeIds = getOrderedPlayerIds(room).filter((id) => !gs.eliminated?.[id]);
  const colors = Object.fromEntries(
    activeIds.map((id) => [id, PLAYER_COLORS[(room.players[id].slotIndex ?? 0) % PLAYER_COLORS.length]])
  );
  ctx.bombRuntime = createBombRuntime(activeIds, {
    round: gs.round,
    layout: (gs.firstLayout ?? 0) + gs.round - 1,
    colors,
  });
  gs.phase = 'fighting';
  ctx.saveRoom(room);

  ctx.broadcast(EVENTS.BOMB_ROUND_STARTED, buildRoundPayload(gs, ctx.bombRuntime));
  ctx.bombRuntime.mapDirty = false;
  // The room keeps a single realtime loop shared by every action game
  ctx.startTankLoop(() => runBombTick(ctx), BOMB_CONFIG.TICK_MS);
}

function finishBombMatch(ctx, room, winnerId, reason) {
  ctx.stopTankLoop();
  ctx.bombRuntime = null;
  room.status = 'finished';

  const gs = room.gameState;
  const winnerName = room.players[winnerId]?.name || '';
  ctx.recordWin(room, winnerId);
  gs.phase = 'game_over';
  gs.lastWinnerId = winnerId;
  gs.lastWinnerName = winnerName;
  gs.lastReason = reason;
  ctx.saveRoom(room);

  ctx.broadcast(EVENTS.BOMB_GAME_OVER, {
    winnerId,
    winnerName,
    scores: gs.scores,
    reason,
    players: room.players,
  });
  ctx.broadcast(
    EVENTS.SYSTEM_MSG,
    ctx.sysMsg(winnerName ? `${winnerName} đã vô địch Đặt Bom!` : 'Trận Đặt Bom kết thúc hòa.')
  );
}

async function concludeBombRound(ctx, room, winnerId) {
  ctx.stopTankLoop();
  const gs = room.gameState;
  if (!gs || room.status !== 'playing' || gs.phase !== 'fighting') return;

  gs.phase = 'round_end';
  const winnerName = winnerId ? room.players[winnerId]?.name || '' : '';
  if (winnerId) {
    gs.scores[winnerId] = (gs.scores[winnerId] || 0) + 1;
    if (gs.scores[winnerId] >= gs.targetScore) {
      finishBombMatch(ctx, room, winnerId, 'win');
      return;
    }
  }

  ctx.broadcast(EVENTS.BOMB_ROUND_END, { round: gs.round, winnerId, winnerName, scores: gs.scores });
  ctx.broadcast(
    EVENTS.SYSTEM_MSG,
    ctx.sysMsg(winnerId ? `Round ${gs.round}: ${winnerName} ghi +1 điểm!` : `Round ${gs.round}: Hòa! Không ai ghi điểm.`)
  );

  gs.round += 1;
  ctx.saveRoom(room);
  await ctx.scheduleAlarm(BOMB_CONFIG.ROUND_PAUSE_MS, { type: 'bomb_next_round' });
}

function runBombTick(ctx) {
  const room = ctx.loadRoom();
  const rt = ctx.bombRuntime;
  if (
    !rt ||
    room?.status !== 'playing' ||
    room.selectedGame !== GAME_TYPES.BOMB_ARENA ||
    room.gameState?.phase !== 'fighting'
  ) {
    ctx.stopTankLoop();
    return;
  }

  // Someone who lost connection stands still instead of walking on with their last input
  for (const id of Object.keys(room.disconnectedPlayers || {})) {
    if (rt.players[id]) {
      rt.players[id].d = 0;
      rt.players[id].d2 = 0;
    }
  }

  const now = Date.now();
  const dtSec = Math.min(0.1, Math.max(0.001, (now - rt.lastTickAt) / 1000));
  rt.lastTickAt = now;
  const { events, roundDone, winnerId } = stepBombRuntime(rt, now, dtSec);

  for (const evt of events) ctx.broadcast(EVENTS.BOMB_EVENT, evt);
  // The map only travels when it changed; players and bombs are sent every tick
  ctx.broadcast(EVENTS.BOMB_STATE, {
    t: now,
    players: serializePlayers(rt, now),
    bombs: serializeBombs(rt, now),
    ...(rt.mapDirty ? serializeMap(rt) : {}),
  });
  rt.mapDirty = false;

  if (roundDone) void concludeBombRound(ctx, room, winnerId);
}

export async function handleBombEvent(ctx, room, clientId, event, payload) {
  if (event !== EVENTS.BOMB_INPUT && event !== EVENTS.BOMB_PLACE) return false;
  if (room.status !== 'playing' || room.gameState?.phase !== 'fighting') return true;

  const rt = ctx.bombRuntime;
  if (!rt) {
    // The Durable Object was evicted mid-round and lost its in-memory runtime: replay this round
    startBombRound(ctx, room);
    return true;
  }
  const player = rt.players[clientId];
  if (!player?.alive) return true;

  if (event === EVENTS.BOMB_INPUT) {
    const v = validateBombInput(payload);
    if (!v.ok) return true;
    player.d = v.d;
    player.d2 = v.d2;
    player.seq = v.seq;
    return true;
  }

  const v = validateBombPlace(payload);
  if (!v.ok) return true;
  player.seq = v.seq;
  placeBomb(rt, clientId, Date.now(), { c: v.c, r: v.r });
  return true;
}

export async function handleBombAlarm(ctx, room, meta) {
  if (meta.type !== 'bomb_next_round') return false;
  startBombRound(ctx, room);
  return true;
}

/** A player forfeited, left or timed out: the others keep playing unless only one remains. */
export async function eliminateBombPlayer(ctx, room, removedId, reason = 'forfeit') {
  const gs = room.gameState;
  if (!gs || room.status !== 'playing') return;
  gs.eliminated = { ...(gs.eliminated || {}), [removedId]: true };

  const rt = ctx.bombRuntime;
  if (rt?.players[removedId]?.alive) {
    const events = [];
    killPlayer(rt, rt.players[removedId], { cause: 'quit' }, Date.now(), Math.random, events);
    for (const evt of events) ctx.broadcast(EVENTS.BOMB_EVENT, evt);
  }

  const remaining = Object.keys(room.players).filter((id) => !gs.eliminated[id]);
  if (remaining.length <= 1) {
    await ctx.clearAlarm();
    finishBombMatch(ctx, room, remaining[0] || null, reason);
    return;
  }
  ctx.saveRoom(room); // The running tick notices if this left a single survivor in the round
}

export async function forfeitBombArena(ctx, room, forfeiterId) {
  if (room.gameState?.eliminated?.[forfeiterId]) return;
  const name = room.players[forfeiterId]?.name || 'Người chơi';
  ctx.broadcast(EVENTS.SYSTEM_MSG, ctx.sysMsg(`${name} đã đầu hàng trận Đặt Bom.`));
  await eliminateBombPlayer(ctx, room, forfeiterId, 'forfeit');
}
