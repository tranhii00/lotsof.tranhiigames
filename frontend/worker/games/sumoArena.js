import {
  CROWD,
  DEFAULT_SETTINGS,
  EVENTS,
  GAME_TYPES,
  PLAYER_COLORS,
  SUMO_CONFIG,
  TEAM_COLORS,
  TEAM_LABELS,
} from '../../shared/protocol.js';
import { alternateTeams, balanceTeams, teamCountOf } from '../../shared/teams.js';
import {
  TILE_GONE,
  TILE_SOLID,
  TILE_WARN,
  applyDash,
  isSupported,
  stepSumoPlayers,
  sumoTilesFor,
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
export function buildDropPlan(fightAt, rng = Math.random, playerCount = 2) {
  const big = playerCount >= SUMO_CONFIG.BIG_FROM;
  const delay = big ? SUMO_CONFIG.BIG_COLLAPSE_DELAY_MS : SUMO_CONFIG.COLLAPSE_DELAY_MS;
  const span = big ? SUMO_CONFIG.BIG_COLLAPSE_SPAN_MS : SUMO_CONFIG.COLLAPSE_SPAN_MS;
  const order = sumoTilesFor(playerCount).map((t) => ({ id: t.id, key: t.ring + rng() * 1.7 })).sort(
    (a, b) => b.key - a.key
  );
  return order.map(({ id }, i) => {
    const progress = ((i + 1) / order.length) ** 0.72;
    const warnAt = fightAt + delay + span * progress;
    return { id, warnAt, dropAt: warnAt + SUMO_CONFIG.TILE_WARN_MS };
  });
}

/** teams: { [id]: side } or null. spare: teammates only nudge each other. */
export function createSumoRuntime(playerIds, { round = 1, now = Date.now(), colors = {}, rng = Math.random, teams = null, spare = true } = {}) {
  const fightAt = now + SUMO_CONFIG.READY_MS;
  const count = playerIds.length;
  const spawnRadius = count >= SUMO_CONFIG.BIG_FROM ? SUMO_CONFIG.BIG_SPAWN_RADIUS : SUMO_CONFIG.SPAWN_RADIUS;
  const players = {};
  playerIds.forEach((id, idx) => {
    // Evenly spaced circle, rotated each round so nobody keeps the same side
    const ang = (idx / playerIds.length) * Math.PI * 2 + (round - 1) * 0.9 + Math.PI;
    players[id] = {
      id,
      x: Math.cos(ang) * spawnRadius,
      y: Math.sin(ang) * spawnRadius,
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
  });
  return {
    players,
    teams,
    falls: [], // { id, at } in the order people left the ice
    kos: {}, // { [id]: how many people they threw off this round }
    streaks: {}, // { [id]: { at, n } }
    tiles: sumoTilesFor(count).map(() => TILE_SOLID),
    dropPlan: buildDropPlan(fightAt, rng, count),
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
      team: p.team,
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
      if (!bump.mates) {
        a.lastHitBy = b.id;
        a.lastHitAt = now;
        b.lastHitBy = a.id;
        b.lastHitAt = now;
      }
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
      events.push(fall);
    }
  }

  const survivors = Object.values(rt.players).filter((p) => p.alive);
  const sidesLeft = rt.teams ? new Set(survivors.map((p) => rt.teams[p.id])).size : survivors.length;
  if (sidesLeft <= 1 && !rt.roundClosingAt) {
    // Short grace so two players falling together count as a draw
    rt.roundClosingAt = survivors.length === 0 ? now : now + SUMO_CONFIG.FALL_TIE_GRACE_MS;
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
  const lasted = (id) => (rt.players[id].alive ? Infinity : fellAt[id] ?? -1); // -1: gave up or left
  return Object.fromEntries(
    ids.map((id) => {
      const place = 1 + ids.filter((other) => lasted(other) > lasted(id)).length;
      const kos = rt.kos[id] || 0;
      return [id, { place, kos, points: (lasted(id) < 0 ? 0 : SUMO_CONFIG.CROWD_POINTS[place - 1] || 0) + kos }];
    })
  );
}

// ── Durable Object Integration ──────────────────────────────────

function buildRoundPayload(gs, rt) {
  return {
    round: gs.round,
    targetScore: gs.targetScore,
    style: gs.style || 'classic',
    teamMap: gs.teamMap || null,
    kos: gs.kos || {},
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
  const teamCount = teamCountOf(GAME_TYPES.SUMO_ARENA, settings, playerIds.length);
  const teamMap = teamCount ? balanceTeams(playerIds, room.teams, teamCount) : null;
  // 'classic': the last one gets a point. 'crowd': points by place and for everybody thrown off. 'teams': the last team gets a point
  const style = teamMap ? 'teams' : playerIds.length >= CROWD && settings.crowdScore !== -1 ? 'crowd' : 'classic';
  const targetScore = style === 'crowd' ? settings.crowdScore : settings.targetScore;
  room.gameState = {
    round: 1,
    style,
    teamMap,
    targetScore,
    kos: {},
    lastKo: {}, // { [who was thrown off]: by whom }, for revenge
    scores: Object.fromEntries((teamMap ? [...new Set(Object.values(teamMap))].sort() : playerIds).map((id) => [id, 0])),
    eliminated: {},
    phase: 'fighting',
    settings,
    lastWinnerId: null,
    lastWinnerName: '',
    lastReason: null,
  };
  ctx.saveRoom(room);

  ctx.broadcast(EVENTS.GAME_STARTED, {
    gameType: GAME_TYPES.SUMO_ARENA,
    targetScore,
    scores: room.gameState.scores,
    settings,
  });
  ctx.broadcast(
    EVENTS.SYSTEM_MSG,
    ctx.sysMsg(`Bắt đầu Sumo Rớt Đài (${playerIds.length} người) — ${targetScore ? `đạt ${targetScore} điểm để thắng!` : `${SUMO_CONFIG.CROWD_ROUNDS} round, ai nhiều điểm nhất thắng!`}`)
  );

  startSumoRound(ctx, room);
}

export function startSumoRound(ctx, room) {
  ctx.stopTankLoop();
  const gs = room.gameState;
  if (!gs || room.status !== 'playing') return;

  const activeIds = getOrderedPlayerIds(room).filter((id) => !gs.eliminated?.[id]);
  const teams = gs.teamMap || null;
  const colors = Object.fromEntries(
    activeIds.map((id) => [id, teams ? TEAM_COLORS[teams[id]] : PLAYER_COLORS[(room.players[id].slotIndex ?? 0) % PLAYER_COLORS.length]])
  );
  ctx.sumoRuntime = createSumoRuntime(alternateTeams(activeIds, teams), { round: gs.round, colors, teams, spare: !gs.settings?.friendlyFire });
  gs.phase = 'fighting';
  ctx.saveRoom(room);

  ctx.broadcast(EVENTS.SUMO_ROUND_STARTED, buildRoundPayload(gs, ctx.sumoRuntime));
  // The room keeps a single realtime loop shared by every action game
  ctx.startTankLoop(() => runSumoTick(ctx), SUMO_CONFIG.TICK_MS);
}

/** Whoever leads alone once the goal is reached, or null while the match goes on. */
export function crowdWinner(gs) {
  const ranked = Object.keys(gs.scores)
    .filter((id) => !gs.eliminated?.[id])
    .sort((a, b) => gs.scores[b] - gs.scores[a]);
  const best = gs.scores[ranked[0]] || 0;
  const reached = gs.targetScore ? best >= gs.targetScore : gs.round >= SUMO_CONFIG.CROWD_ROUNDS;
  return reached && best > (gs.scores[ranked[1]] || 0) ? ranked[0] : null; // Level at the top: one more round
}

/** winner: { id } or { team } */
function finishSumoMatch(ctx, room, { id: winnerId = null, team: winnerTeam = null }, reason) {
  ctx.stopTankLoop();
  ctx.sumoRuntime = null;
  room.status = 'finished';

  const gs = room.gameState;
  const winnerName = winnerTeam ? TEAM_LABELS[winnerTeam] : room.players[winnerId]?.name || '';
  const winners = winnerTeam ? getOrderedPlayerIds(room).filter((id) => gs.teamMap[id] === winnerTeam && !gs.eliminated?.[id]) : [winnerId];
  for (const id of winners) ctx.recordWin(room, id);
  gs.phase = 'game_over';
  gs.lastWinnerId = winnerId;
  gs.lastWinnerTeam = winnerTeam;
  gs.lastWinnerName = winnerName;
  gs.lastReason = reason;
  const [best] = getOrderedPlayerIds(room)
    .map((id) => ({ name: room.players[id].name, kos: gs.kos?.[id] || 0 }))
    .sort((a, b) => b.kos - a.kos);
  gs.lastStats = { style: gs.style, kos: gs.kos || {}, quit: gs.eliminated || {}, best: best?.kos > 0 ? best : null };
  ctx.saveRoom(room);

  ctx.broadcast(EVENTS.SUMO_GAME_OVER, {
    winnerId,
    winnerTeam,
    winnerName,
    teamMap: gs.teamMap || null,
    stats: gs.lastStats,
    scores: gs.scores,
    reason,
    players: room.players,
  });
  ctx.broadcast(
    EVENTS.SYSTEM_MSG,
    ctx.sysMsg(winnerName ? `${winnerName} đã vô địch Sumo Rớt Đài!` : 'Trận Sumo Rớt Đài kết thúc hòa.')
  );
}

async function concludeSumoRound(ctx, room, { winnerId, winnerTeam }) {
  const rt = ctx.sumoRuntime;
  ctx.stopTankLoop();
  const gs = room.gameState;
  if (!gs || room.status !== 'playing' || gs.phase !== 'fighting') return;

  gs.phase = 'round_end';
  const winnerName = winnerTeam ? TEAM_LABELS[winnerTeam] : winnerId ? room.players[winnerId]?.name || '' : '';
  const crowd = gs.style === 'crowd';
  let gains = null;
  if (crowd) {
    gains = crowdGains(rt);
    for (const [id, { points }] of Object.entries(gains)) if (!gs.eliminated?.[id]) gs.scores[id] = (gs.scores[id] || 0) + points;
    const champion = crowdWinner(gs);
    if (champion) {
      finishSumoMatch(ctx, room, { id: champion }, 'win');
      return;
    }
  } else if (winnerId || winnerTeam) {
    const side = winnerTeam || winnerId;
    gs.scores[side] = (gs.scores[side] || 0) + 1;
    if (gs.scores[side] >= gs.targetScore) {
      finishSumoMatch(ctx, room, { id: winnerId, team: winnerTeam }, 'win');
      return;
    }
  }

  ctx.broadcast(EVENTS.SUMO_ROUND_END, {
    round: gs.round,
    winnerId,
    winnerTeam,
    winnerName,
    teamMap: gs.teamMap || null,
    gains,
    kos: gs.kos,
    scores: gs.scores,
  });
  if (!crowd) {
    ctx.broadcast(
      EVENTS.SYSTEM_MSG,
      ctx.sysMsg(winnerName ? `Round ${gs.round}: ${winnerName} ghi +1 điểm!` : `Round ${gs.round}: Hòa! Không ai ghi điểm.`)
    );
  }

  gs.round += 1;
  ctx.saveRoom(room);
  await ctx.scheduleAlarm(crowd ? SUMO_CONFIG.CROWD_PAUSE_MS : SUMO_CONFIG.ROUND_PAUSE_MS, { type: 'sumo_next_round' });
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
  const { events, roundDone, winnerId, winnerTeam } = stepSumoRuntime(rt, now, dtSec);

  for (const evt of events) {
    if (evt.type === 'fall' && evt.by) noteKo(room.gameState, evt);
    ctx.broadcast(EVENTS.SUMO_EVENT, evt);
  }
  ctx.broadcast(EVENTS.SUMO_STATE, {
    t: now,
    players: serializePlayers(rt.players),
    tiles: rt.tiles.join(''),
  });

  if (roundDone) void concludeSumoRound(ctx, room, { winnerId, winnerTeam });
}

/** Who threw whom off, over the whole match. */
function noteKo(gs, evt) {
  if (gs.teamMap && gs.teamMap[evt.by] === gs.teamMap[evt.playerId]) return;
  gs.kos = { ...gs.kos, [evt.by]: (gs.kos?.[evt.by] || 0) + 1 };
  if (gs.style !== 'classic' && gs.lastKo?.[evt.by] === evt.playerId) evt.revenge = true;
  gs.lastKo = { ...gs.lastKo, [evt.playerId]: evt.by };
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
    rt.players[removedId].alive = false; // Not among the falls: nobody gets points for giving up
    ctx.broadcast(EVENTS.SUMO_EVENT, { type: 'fall', playerId: removedId, by: null });
  }

  const remaining = Object.keys(room.players).filter((id) => !gs.eliminated[id]);
  const sides = gs.teamMap ? [...new Set(remaining.map((id) => gs.teamMap[id]))] : remaining;
  if (sides.length <= 1) {
    await ctx.clearAlarm();
    finishSumoMatch(ctx, room, gs.teamMap ? { team: sides[0] || null } : { id: sides[0] || null }, reason);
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
