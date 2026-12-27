import { EVENTS, GAME_TYPES, TEAM_LABELS } from '../../shared/protocol.js';
import { PLACE_UNIT } from '../../shared/poolPhysics.js';
import {
  POOL_MODE_INFO,
  applyShot,
  applyTimeout,
  canPlaceCue,
  createPoolMatch,
  removePlayer,
  simulateShot,
  viewMatch,
} from '../../shared/poolRules.js';
import { balanceTeams } from '../../shared/teams.js';
import { sanitizeSettings, validatePoolAim, validatePoolShot } from '../validators.js';

const LATE_MS = 700; // A shot released in the last moment may still be on its way
const TURN_PAUSE_MS = 700; // Quiet moment between the balls stopping and the next clock
const RACK_PAUSE_MS = 3_600; // Time to read who won the rack

function seatOrder(room) {
  return Object.values(room.players)
    .sort((a, b) => (a.slotIndex ?? 0) - (b.slotIndex ?? 0))
    .map((p) => p.id);
}

// ── What a player gets to see ───────────────────────────────────

function packetFor(gs, playerId) {
  return {
    view: viewMatch(gs.match, playerId),
    phase: gs.phase,
    turnStartedAt: gs.turnStartedAt,
    turnMs: gs.match.settings.turnMs,
    last: gs.last,
    shot: gs.phase === 'rolling' ? gs.shot : null,
  };
}

const audience = (room) => Object.keys({ ...room.players, ...room.spectators });

function publish(ctx, room, event) {
  for (const id of audience(room)) ctx.sendTo(id, event, packetFor(room.gameState, id));
}

export function buildPoolClientSnapshot(room, clientId) {
  return room.gameState?.match ? packetFor(room.gameState, clientId) : null;
}

// ── Match flow ──────────────────────────────────────────────────

export async function initPool(ctx, room) {
  await ctx.clearAlarm();
  const settings = sanitizeSettings(GAME_TYPES.POOL, room.settings?.[GAME_TYPES.POOL]);
  const played = room.gameCounts?.[GAME_TYPES.POOL] || 0;
  room.gameCounts = { ...(room.gameCounts || {}), [GAME_TYPES.POOL]: played + 1 };
  const ids = seatOrder(room);
  const match = createPoolMatch(ids, settings, { starter: played, teams: balanceTeams(ids, room.teams) });
  room.gameState = {
    match,
    settings,
    teamMap: match.teams,
    phase: 'aiming', // 'aiming' | 'rolling' | 'game_over'
    turnStartedAt: 0,
    shot: null,
    last: null,
    lastWinnerId: null,
    lastWinnerTeam: null,
    lastWinnerName: '',
    lastReason: null,
    lastStats: null,
  };
  ctx.broadcast(EVENTS.GAME_STARTED, { gameType: GAME_TYPES.POOL });
  ctx.broadcast(
    EVENTS.SYSTEM_MSG,
    ctx.sysMsg(`Bắt đầu Bida — ${POOL_MODE_INFO[settings.mode].name}. ${room.players[match.turn].name} đánh trước.`)
  );
  await startTurn(ctx, room, EVENTS.POOL_MATCH);
}

async function startTurn(ctx, room, event = EVENTS.POOL_TURN) {
  const gs = room.gameState;
  gs.phase = 'aiming';
  gs.turnStartedAt = Date.now();
  ctx.saveRoom(room);
  publish(ctx, room, event);
  await ctx.scheduleAlarm(gs.match.settings.turnMs + LATE_MS, { type: 'pool_timeout', shotNo: gs.match.shotNo });
}

async function finishPool(ctx, room) {
  const gs = room.gameState;
  if (!gs || room.status !== 'playing') return;
  await ctx.clearAlarm();
  const { match } = gs;
  room.status = 'finished';
  gs.phase = 'game_over';
  const winners = match.winners.filter((id) => room.players[id] && !match.quit[id]);
  for (const id of winners) ctx.recordWin(room, id);
  const decided = !['forfeit', 'left', 'timeout', 'idle'].includes(match.how);

  gs.lastWinnerId = !match.teams && winners.length === 1 ? winners[0] : null;
  gs.lastWinnerTeam = match.teams && winners.length > 0 ? match.teams[winners[0]] : null;
  gs.lastWinnerName =
    winners.map((id) => room.players[id].name).join(' & ') ||
    (gs.lastWinnerTeam ? TEAM_LABELS[gs.lastWinnerTeam] : '');
  gs.lastReason = decided ? 'win' : 'forfeit';
  gs.lastStats = { quit: match.quit, how: match.how, mode: match.mode, by: gs.shot?.by ?? null, winners };
  gs.scores = match.scores;
  ctx.saveRoom(room);

  for (const id of audience(room)) {
    ctx.sendTo(id, EVENTS.POOL_GAME_OVER, {
      ...packetFor(gs, id),
      winnerId: gs.lastWinnerId,
      winnerTeam: gs.lastWinnerTeam,
      winnerName: gs.lastWinnerName,
      reason: gs.lastReason,
      stats: gs.lastStats,
      scores: match.scores,
      teamMap: match.teams,
      players: room.players,
    });
  }
  ctx.broadcast(
    EVENTS.SYSTEM_MSG,
    ctx.sysMsg(gs.lastWinnerName ? `${gs.lastWinnerName} thắng trận bida!` : 'Trận bida kết thúc hòa.')
  );
}

export async function handlePoolEvent(ctx, room, clientId, event, payload) {
  if (event !== EVENTS.POOL_AIM && event !== EVENTS.POOL_SHOOT) return false;
  const gs = room.gameState;
  if (!gs?.match) return true;
  const { match } = gs;
  const myTurn = gs.phase === 'aiming' && match.turn === clientId;

  if (event === EVENTS.POOL_AIM) {
    const v = validatePoolAim(payload);
    if (myTurn && v.ok) ctx.broadcast(EVENTS.POOL_AIMING, { ...v.aim, id: clientId }, clientId);
    return true;
  }

  const v = validatePoolShot(payload);
  if (!myTurn || !v.ok || payload.n !== match.shotNo) {
    // The page already started its own animation: put it back in step
    ctx.sendTo(clientId, EVENTS.POOL_TURN, packetFor(gs, clientId));
    return true;
  }
  let place = null;
  if (match.ballInHand && v.place) {
    place = { x: v.place.x / PLACE_UNIT, y: v.place.y / PLACE_UNIT };
    if (!canPlaceCue(match, place.x, place.y)) {
      ctx.sendTo(clientId, EVENTS.POOL_TURN, packetFor(gs, clientId));
      return true;
    }
  }

  const { cueId } = match;
  const sim = simulateShot(match, v.shot, place);
  const before = sim.layout();
  sim.run();
  const result = applyShot(match, sim);
  const durationMs = Math.round(sim.time * 1000);
  gs.phase = 'rolling';
  gs.shot = { by: clientId, cueId, before, input: v.shot, n: payload.n, startedAt: Date.now(), durationMs, result };
  gs.last = null;
  ctx.saveRoom(room);
  publish(ctx, room, EVENTS.POOL_SHOT);
  await ctx.scheduleAlarm(durationMs + (result.rackEnd && !match.winners ? RACK_PAUSE_MS : TURN_PAUSE_MS), {
    type: 'pool_next',
    shotNo: match.shotNo,
  });
  return true;
}

export async function handlePoolAlarm(ctx, room, meta) {
  const gs = room.gameState;
  if (room.status !== 'playing' || !gs?.match) return;
  const { match } = gs;
  if (meta.type === 'pool_next' && gs.phase === 'rolling') {
    if (match.winners) await finishPool(ctx, room);
    else await startTurn(ctx, room);
    return;
  }
  if (meta.type !== 'pool_timeout' || gs.phase !== 'aiming' || meta.shotNo !== match.shotNo) return;

  const { by, count, out } = applyTimeout(match);
  const name = room.players[by]?.name || 'Người chơi';
  if (out) {
    ctx.broadcast(EVENTS.SYSTEM_MSG, ctx.sysMsg(`${name} hết giờ 3 lần liên tiếp nên bị xử thua.`));
    await eliminatePoolPlayer(ctx, room, by, 'idle');
    return;
  }
  gs.last = { type: 'timeout', by, count, shotNo: match.shotNo };
  if (match.winners) await finishPool(ctx, room);
  else await startTurn(ctx, room);
}

/** A player forfeited, left, timed out or stopped playing. */
export async function eliminatePoolPlayer(ctx, room, removedId, reason = 'forfeit') {
  const gs = room.gameState;
  if (room.status !== 'playing' || !gs?.match) return;
  const { match } = gs;
  const hadTurn = match.turn === removedId;
  if (!removePlayer(match, removedId, reason)) return;
  if (match.winners) {
    await finishPool(ctx, room);
    return;
  }
  gs.last = { type: 'quit', by: removedId, shotNo: match.shotNo };
  if (gs.phase === 'aiming' && hadTurn) {
    await startTurn(ctx, room);
    return;
  }
  ctx.saveRoom(room);
  if (gs.phase === 'aiming') publish(ctx, room, EVENTS.POOL_TURN); // Same turn, the clock keeps running
}

export async function forfeitPool(ctx, room, forfeiterId) {
  const match = room.gameState?.match;
  if (!match || match.winners || match.quit[forfeiterId]) return;
  const name = room.players[forfeiterId]?.name || 'Người chơi';
  ctx.broadcast(EVENTS.SYSTEM_MSG, ctx.sysMsg(`${name} đã đầu hàng trận bida.`));
  await eliminatePoolPlayer(ctx, room, forfeiterId, 'forfeit');
}
