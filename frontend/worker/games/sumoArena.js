import {
  DEFAULT_SETTINGS,
  EVENTS,
  GAME_TYPES,
  PLAYER_COLORS,
  SUMO_CONFIG,
} from '../../shared/protocol.js';
import {
  SUMO_TILES,
  TILE_GONE,
  TILE_SOLID,
  TILE_WARN,
  applyDash,
  isSupported,
  stepSumoPlayers,
} from '../../shared/sumoPhysics.js';
import { validateSumoDash, validateSumoInput } from '../validators.js';

// Absorbs network jitter between two dashes that were a full cooldown apart on the client
const DASH_LENIENCY_S = 0.1;

function getOrderedPlayerIds(room) {
  return Object.values(room.players || {})
    .sort((a, b) => (a.slotIndex ?? 0) - (b.slotIndex ?? 0))
    .map((p) => p.id);
}

/**
 * Decide when every tile drops: outer rings first with some randomness mixed in,
 * accelerating until even the center is gone so a round can never stall.
 */
export function buildDropPlan(fightAt, rng = Math.random) {
  const order = SUMO_TILES.map((t) => ({ id: t.id, key: t.ring + rng() * 1.7 })).sort(
    (a, b) => b.key - a.key
  );
  return order.map(({ id }, i) => {
    const progress = ((i + 1) / order.length) ** 0.72;
    const warnAt = fightAt + SUMO_CONFIG.COLLAPSE_DELAY_MS + SUMO_CONFIG.COLLAPSE_SPAN_MS * progress;
    return { id, warnAt, dropAt: warnAt + SUMO_CONFIG.TILE_WARN_MS };
  });
}

export function createSumoRuntime(playerIds, { round = 1, now = Date.now(), colors = {}, rng = Math.random } = {}) {
  const fightAt = now + SUMO_CONFIG.READY_MS;
  const players = {};
  playerIds.forEach((id, idx) => {
    // Evenly spaced circle, rotated each round so nobody keeps the same side
    const ang = (idx / playerIds.length) * Math.PI * 2 + (round - 1) * 0.9 + Math.PI;
    players[id] = {
      id,
      x: Math.cos(ang) * SUMO_CONFIG.SPAWN_RADIUS,
      y: Math.sin(ang) * SUMO_CONFIG.SPAWN_RADIUS,
      vx: 0,
      vy: 0,
      mx: 0,
      my: 0,
      dashT: 0,
      cdT: 0,
      seq: 0,
      alive: true,
      color: colors[id] || PLAYER_COLORS[idx % PLAYER_COLORS.length],
      lastHitBy: null,
      lastHitAt: 0,
    };
  });
  return {
    players,
    tiles: SUMO_TILES.map(() => TILE_SOLID),
    dropPlan: buildDropPlan(fightAt, rng),
    roundStartedAt: now,
    fightAt,
    roundClosingAt: null,
    lastTickAt: now,
  };
}

const round2 = (v) => Math.round(v * 100) / 100;

function serializePlayers(players) {
  const out = {};
  for (const [id, p] of Object.entries(players)) {
    out[id] = {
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
    };
  }
  return out;
}

/** Pure simulation step for one tick (exported for deterministic unit tests). */
export function stepSumoRuntime(rt, now, dtSec) {
  const events = [];

  for (const drop of rt.dropPlan) {
    if (now >= drop.dropAt) rt.tiles[drop.id] = TILE_GONE;
    else if (now >= drop.warnAt) rt.tiles[drop.id] = TILE_WARN;
  }

  const alive = Object.values(rt.players).filter((p) => p.alive);
  if (now >= rt.fightAt) {
    for (const bump of stepSumoPlayers(alive, dtSec)) {
      const a = rt.players[bump.a];
      const b = rt.players[bump.b];
      a.lastHitBy = b.id;
      a.lastHitAt = now;
      b.lastHitBy = a.id;
      b.lastHitAt = now;
      if (bump.power >= SUMO_CONFIG.BUMP_EVENT_MIN) {
        events.push({
          type: 'bump',
          a: bump.a,
          b: bump.b,
          x: round2(bump.x),
          y: round2(bump.y),
          power: round2(bump.power),
        });
      }
    }

    for (const p of alive) {
      if (isSupported(p.x, p.y, rt.tiles)) continue;
      p.alive = false;
      const credited = p.lastHitBy && now - p.lastHitAt <= SUMO_CONFIG.HIT_CREDIT_MS;
      events.push({ type: 'fall', playerId: p.id, by: credited ? p.lastHitBy : null });
    }
  }

  const survivors = Object.values(rt.players).filter((p) => p.alive);
  if (survivors.length <= 1 && !rt.roundClosingAt) {
    // Short grace so two players falling together count as a draw
    rt.roundClosingAt = survivors.length === 0 ? now : now + SUMO_CONFIG.FALL_TIE_GRACE_MS;
  }
  const roundDone = Boolean(rt.roundClosingAt && now >= rt.roundClosingAt);
  return { events, roundDone, winnerId: roundDone && survivors.length === 1 ? survivors[0].id : null };
}

// ── Durable Object Integration ──────────────────────────────────

function buildRoundPayload(gs, rt) {
  return {
    round: gs.round,
    targetScore: gs.targetScore,
    scores: gs.scores,
    eliminated: gs.eliminated || {},
    players: rt ? serializePlayers(rt.players) : {},
    tiles: rt ? rt.tiles.join('') : '',
    fightAt: rt ? rt.fightAt : 0,
  };
}

export function buildSumoClientSnapshot(ctx, room) {
  const gs = room.gameState;
  if (!gs) return null;
  return { ...buildRoundPayload(gs, ctx.sumoRuntime), phase: gs.phase || 'fighting' };
}

export async function initSumoArena(ctx, room) {
  ctx.stopTankLoop();
  await ctx.clearAlarm();

  const settings = {
    ...DEFAULT_SETTINGS.sumo_arena,
    ...(room.settings?.[GAME_TYPES.SUMO_ARENA] || {}),
  };
  const playerIds = getOrderedPlayerIds(room);
  room.gameState = {
    round: 1,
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
    gameType: GAME_TYPES.SUMO_ARENA,
    targetScore: settings.targetScore,
    scores: room.gameState.scores,
    settings,
  });
  ctx.broadcast(
    EVENTS.SYSTEM_MSG,
    ctx.sysMsg(`Bắt đầu Sumo Rớt Đài (${playerIds.length} người) — đạt ${settings.targetScore} điểm để thắng!`)
  );

  startSumoRound(ctx, room);
}

export function startSumoRound(ctx, room) {
  ctx.stopTankLoop();
  const gs = room.gameState;
  if (!gs || room.status !== 'playing') return;

  const activeIds = getOrderedPlayerIds(room).filter((id) => !gs.eliminated?.[id]);
  const colors = Object.fromEntries(
    activeIds.map((id) => [id, PLAYER_COLORS[(room.players[id].slotIndex ?? 0) % PLAYER_COLORS.length]])
  );
  ctx.sumoRuntime = createSumoRuntime(activeIds, { round: gs.round, colors });
  gs.phase = 'fighting';
  ctx.saveRoom(room);

  ctx.broadcast(EVENTS.SUMO_ROUND_STARTED, buildRoundPayload(gs, ctx.sumoRuntime));
  // The room keeps a single realtime loop shared by every action game
  ctx.startTankLoop(() => runSumoTick(ctx), SUMO_CONFIG.TICK_MS);
}

function finishSumoMatch(ctx, room, winnerId, reason) {
  ctx.stopTankLoop();
  ctx.sumoRuntime = null;
  room.status = 'finished';

  const gs = room.gameState;
  const winnerName = room.players[winnerId]?.name || '';
  ctx.recordWin(room, winnerId);
  gs.phase = 'game_over';
  gs.lastWinnerId = winnerId;
  gs.lastWinnerName = winnerName;
  gs.lastReason = reason;
  ctx.saveRoom(room);

  ctx.broadcast(EVENTS.SUMO_GAME_OVER, {
    winnerId,
    winnerName,
    scores: gs.scores,
    reason,
    players: room.players,
  });
  ctx.broadcast(
    EVENTS.SYSTEM_MSG,
    ctx.sysMsg(winnerName ? `${winnerName} đã vô địch Sumo Rớt Đài!` : 'Trận Sumo Rớt Đài kết thúc hòa.')
  );
}

async function concludeSumoRound(ctx, room, winnerId) {
  ctx.stopTankLoop();
  const gs = room.gameState;
  if (!gs || room.status !== 'playing' || gs.phase !== 'fighting') return;

  gs.phase = 'round_end';
  const winnerName = winnerId ? room.players[winnerId]?.name || '' : '';
  if (winnerId) {
    gs.scores[winnerId] = (gs.scores[winnerId] || 0) + 1;
    if (gs.scores[winnerId] >= gs.targetScore) {
      finishSumoMatch(ctx, room, winnerId, 'win');
      return;
    }
  }

  ctx.broadcast(EVENTS.SUMO_ROUND_END, {
    round: gs.round,
    winnerId,
    winnerName,
    scores: gs.scores,
  });
  ctx.broadcast(
    EVENTS.SYSTEM_MSG,
    ctx.sysMsg(winnerId ? `Round ${gs.round}: ${winnerName} ghi +1 điểm!` : `Round ${gs.round}: Hòa! Không ai ghi điểm.`)
  );

  gs.round += 1;
  ctx.saveRoom(room);
  await ctx.scheduleAlarm(SUMO_CONFIG.ROUND_PAUSE_MS, { type: 'sumo_next_round' });
}

function runSumoTick(ctx) {
  const room = ctx.loadRoom();
  const rt = ctx.sumoRuntime;
  if (
    !rt ||
    room?.status !== 'playing' ||
    room.selectedGame !== GAME_TYPES.SUMO_ARENA ||
    room.gameState?.phase !== 'fighting'
  ) {
    ctx.stopTankLoop();
    return;
  }

  // Someone who lost connection stops steering instead of running off with their last input
  for (const id of Object.keys(room.disconnectedPlayers || {})) {
    if (rt.players[id]) {
      rt.players[id].mx = 0;
      rt.players[id].my = 0;
    }
  }

  const now = Date.now();
  const dtSec = Math.min(0.1, Math.max(0.001, (now - rt.lastTickAt) / 1000));
  rt.lastTickAt = now;
  const { events, roundDone, winnerId } = stepSumoRuntime(rt, now, dtSec);

  for (const evt of events) ctx.broadcast(EVENTS.SUMO_EVENT, evt);
  ctx.broadcast(EVENTS.SUMO_STATE, {
    t: now,
    players: serializePlayers(rt.players),
    tiles: rt.tiles.join(''),
  });

  if (roundDone) void concludeSumoRound(ctx, room, winnerId);
}

export async function handleSumoEvent(ctx, room, clientId, event, payload) {
  if (event !== EVENTS.SUMO_INPUT && event !== EVENTS.SUMO_DASH) return false;
  if (room.status !== 'playing' || room.gameState?.phase !== 'fighting') return true;

  const rt = ctx.sumoRuntime;
  if (!rt) {
    // The Durable Object was evicted mid-round and lost its in-memory runtime: replay this round
    startSumoRound(ctx, room);
    return true;
  }
  const player = rt.players[clientId];
  if (!player?.alive) return true;

  if (event === EVENTS.SUMO_INPUT) {
    const v = validateSumoInput(payload);
    if (!v.ok) return true;
    player.mx = v.mx;
    player.my = v.my;
    player.seq = v.seq;
    return true;
  }

  const v = validateSumoDash(payload);
  if (!v.ok) return true;
  player.seq = v.seq;
  if (Date.now() >= rt.fightAt && applyDash(player, v.dx, v.dy, DASH_LENIENCY_S)) {
    ctx.broadcast(EVENTS.SUMO_EVENT, { type: 'dash', playerId: clientId });
  }
  return true;
}

export async function handleSumoAlarm(ctx, room, meta) {
  if (meta.type !== 'sumo_next_round') return false;
  startSumoRound(ctx, room);
  return true;
}

/** A player forfeited, left or timed out: the others keep playing unless only one remains. */
export async function eliminateSumoPlayer(ctx, room, removedId, reason = 'forfeit') {
  const gs = room.gameState;
  if (!gs || room.status !== 'playing') return;
  gs.eliminated = { ...(gs.eliminated || {}), [removedId]: true };

  const rt = ctx.sumoRuntime;
  if (rt?.players[removedId]?.alive) {
    rt.players[removedId].alive = false;
    ctx.broadcast(EVENTS.SUMO_EVENT, { type: 'fall', playerId: removedId, by: null });
  }

  const remaining = Object.keys(room.players).filter((id) => !gs.eliminated[id]);
  if (remaining.length <= 1) {
    await ctx.clearAlarm();
    finishSumoMatch(ctx, room, remaining[0] || null, reason);
    return;
  }
  ctx.saveRoom(room); // The running tick notices if this left a single survivor in the round
}

export async function forfeitSumoArena(ctx, room, forfeiterId) {
  if (room.gameState?.eliminated?.[forfeiterId]) return;
  const name = room.players[forfeiterId]?.name || 'Người chơi';
  ctx.broadcast(EVENTS.SYSTEM_MSG, ctx.sysMsg(`${name} đã đầu hàng trận Sumo Rớt Đài.`));
  await eliminateSumoPlayer(ctx, room, forfeiterId, 'forfeit');
}
