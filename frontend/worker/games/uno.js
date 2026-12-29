import { EVENTS, GAME_TYPES, TEAM_LABELS } from '../../shared/protocol.js';
import { alternateTeams, balanceTeams, teamCountOf } from '../../shared/teams.js';
import {
  CATCH_GRACE_MS,
  act,
  applyTimeout,
  createUnoMatch,
  removeUnoPlayer,
  startHand,
  viewEvents,
  viewUno,
} from '../../shared/unoRules.js';
import { unoShowMs } from '../../shared/unoText.js';
import { sanitizeSettings, validateUnoAction } from '../validators.js';

const LATE_MS = 700; // A card played in the last moment may still be on its way
const HAND_PAUSE_MS = 7_000; // Time to read the points of a hand
const AUTO_MS = 2_500; // The turn of somebody who sleeps
const JUMP_WAIT_MS = 500; // At a full table whoever gets the penalty may answer before others jump in
const TUNE_FROM = 6;

/**
 * From six people on the host starts from settings that keep the table moving, and gets the old ones back when people
 * leave. Once somebody chose the time or the jumping in by hand (see noteByHand) nothing changes by itself any more.
 * Returns true when something changed.
 */
export function tuneUno(room) {
  if (room.selectedGame !== GAME_TYPES.UNO) return false;
  const s = room.settings?.[GAME_TYPES.UNO];
  const crowd = Object.keys(room.players).length >= TUNE_FROM;
  if (!s || s.tuned === 'hand' || crowd === Boolean(s.tuned)) return false;
  const next = crowd
    ? { ...s, turnMs: s.turnMs === 20_000 ? 12_000 : s.turnMs, jumpIn: true, tuned: true }
    : { ...s, turnMs: s.turnMs === 12_000 ? 20_000 : s.turnMs, jumpIn: false, tuned: false };
  room.settings = { ...room.settings, [GAME_TYPES.UNO]: next };
  return true;
}

/** New settings from the page: marks them when one of the tuned values was changed by a person. */
export function noteByHand(before, next) {
  if (before && (before.tuned === 'hand' || before.turnMs !== next.turnMs || before.jumpIn !== next.jumpIn)) next.tuned = 'hand';
}

const isAuto = (match) => match.phase !== 'hand_over' && Boolean(match.auto?.[match.turn]);
const turnTime = (match) => (isAuto(match) ? AUTO_MS : match.settings.turnMs);

function seatOrder(room) {
  return Object.values(room.players)
    .sort((a, b) => (a.slotIndex ?? 0) - (b.slotIndex ?? 0))
    .map((p) => p.id);
}

function packetFor(gs, playerId, events = []) {
  return {
    view: viewUno(gs.match, playerId),
    events: viewEvents(events, playerId),
    msLeft: Math.max(0, gs.deadline - Date.now()),
    turnMs: turnTime(gs.match),
  };
}

const audience = (room) => Object.keys({ ...room.players, ...room.spectators });

function publish(ctx, room, events) {
  for (const id of audience(room)) ctx.sendTo(id, EVENTS.UNO_STATE, packetFor(room.gameState, id, events));
}

export function buildUnoClientSnapshot(room, clientId) {
  return room.gameState?.match ? packetFor(room.gameState, clientId) : null;
}

export async function initUno(ctx, room) {
  await ctx.clearAlarm();
  const settings = sanitizeSettings(GAME_TYPES.UNO, room.settings?.[GAME_TYPES.UNO]);
  const played = room.gameCounts?.[GAME_TYPES.UNO] || 0;
  room.gameCounts = { ...(room.gameCounts || {}), [GAME_TYPES.UNO]: played + 1 };
  const ids = seatOrder(room);
  const teamCount = teamCountOf(GAME_TYPES.UNO, settings, ids.length);
  const teams = teamCount ? balanceTeams(ids, room.teams, teamCount) : null;
  const match = createUnoMatch(alternateTeams(ids, teams), settings, { teams, starter: played });
  room.gameState = {
    match,
    settings,
    teamMap: teams,
    deadline: 0,
    riskAt: 0,
    clock: 0, // Number of the running turn clock, so an old alarm cannot end a new turn
    lastWinnerId: null,
    lastWinnerTeam: null,
    lastWinnerName: '',
    lastReason: null,
    lastStats: null,
  };
  ctx.broadcast(EVENTS.GAME_STARTED, { gameType: GAME_TYPES.UNO });
  ctx.broadcast(
    EVENTS.SYSTEM_MSG,
    ctx.sysMsg(`Bắt đầu UNO${settings.mode === 'nomercy' ? ' No Mercy' : ''}! ${room.players[match.turn].name} đi trước.`)
  );
  await afterChange(ctx, room, [{ t: 'deal', few: match.big }], true);
}

/** Saves, tells everybody, and winds the right clock. */
async function afterChange(ctx, room, events, newTurn) {
  const gs = room.gameState;
  const { match } = gs;
  if (match.phase === 'over') {
    await finishUno(ctx, room, events);
    return;
  }
  if (newTurn) {
    const pause = match.phase === 'hand_over' ? HAND_PAUSE_MS : turnTime(match);
    const ms = unoShowMs(events, match.order.length) + pause;
    gs.deadline = Date.now() + ms;
    gs.clock += 1;
    await ctx.scheduleAlarm(ms + (match.phase === 'hand_over' ? 0 : LATE_MS), { type: 'uno_clock', clock: gs.clock });
  }
  ctx.saveRoom(room);
  publish(ctx, room, events);
}

async function finishUno(ctx, room, events) {
  const gs = room.gameState;
  if (room.status !== 'playing') return;
  await ctx.clearAlarm();
  const { match } = gs;
  room.status = 'finished';
  const winners = match.winners.filter((id) => room.players[id]);
  for (const id of winners) ctx.recordWin(room, id);
  gs.lastWinnerId = !match.teams && winners.length === 1 ? winners[0] : null;
  gs.lastWinnerTeam = match.teams && winners.length > 0 ? match.teams[winners[0]] : null;
  gs.lastWinnerName =
    (winners.length < 3 && winners.map((id) => room.players[id].name).join(' & ')) || (gs.lastWinnerTeam ? TEAM_LABELS[gs.lastWinnerTeam] : '');
  gs.lastReason = match.how === 'win' || match.how === 'mercy' ? 'win' : 'forfeit';
  gs.lastStats = {
    quit: match.quit,
    out: match.out,
    how: match.how,
    by: match.result?.by ?? null,
    points: match.settings.target > 0,
    limit: match.limit,
    winners,
  };
  gs.scores = match.scores;
  gs.deadline = 0;
  ctx.saveRoom(room);
  for (const id of audience(room)) {
    ctx.sendTo(id, EVENTS.UNO_GAME_OVER, {
      ...packetFor(gs, id, events),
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
  ctx.broadcast(EVENTS.SYSTEM_MSG, ctx.sysMsg(`${gs.lastWinnerName || 'Không ai'} thắng ván UNO!`));
}

export async function handleUnoEvent(ctx, room, clientId, event, payload) {
  if (event !== EVENTS.UNO_ACTION) return false;
  const gs = room.gameState;
  if (!gs?.match) return true;
  const { match } = gs;
  const refuse = (error) =>
    ctx.sendTo(clientId, EVENTS.UNO_STATE, { ...packetFor(gs, clientId), error });
  const action = validateUnoAction(payload);
  if (!action) {
    refuse('Thao tác không hợp lệ.');
    return true;
  }
  if (action.t === 'catch' && Date.now() < gs.riskAt + CATCH_GRACE_MS) {
    refuse('Chờ một chút đã!');
    return true;
  }
  if (action.t === 'play' && match.turn !== clientId && Date.now() < (gs.jumpFrom || 0)) {
    refuse('Chờ một chút đã!');
    return true;
  }
  const before = `${match.turn}/${match.phase}`;
  const riskBefore = match.risk?.id;
  const { ok, error, events } = act(match, clientId, action);
  if (!ok) {
    refuse(error);
    return true;
  }
  if (match.risk && (match.risk.id !== riskBefore || action.t === 'play')) gs.riskAt = Date.now();
  if (match.big && action.t === 'play' && match.pending > 0) gs.jumpFrom = Date.now() + JUMP_WAIT_MS;
  // Waking up during my own turn gives me the whole time for it; at any other moment the clock belongs to somebody else
  const aside = action.t === 'uno' || action.t === 'catch' || (action.t === 'back' && match.turn !== clientId);
  await afterChange(ctx, room, events, !aside || before !== `${match.turn}/${match.phase}`);
  return true;
}

export async function handleUnoAlarm(ctx, room, meta) {
  const gs = room.gameState;
  if (room.status !== 'playing' || !gs?.match || meta.type !== 'uno_clock' || meta.clock !== gs.clock) return;
  const { match } = gs;
  if (match.phase === 'hand_over') {
    startHand(match);
    await afterChange(ctx, room, [{ t: 'deal', few: match.big }], true);
    return;
  }
  const { by, out, events } = applyTimeout(match);
  if (out) {
    const name = room.players[by]?.name || 'Người chơi';
    ctx.broadcast(EVENTS.SYSTEM_MSG, ctx.sysMsg(`${name} hết giờ 3 lần liên tiếp nên bị loại khỏi ván.`));
    await eliminateUnoPlayer(ctx, room, by, 'idle');
    return;
  }
  if (match.risk) gs.riskAt = Date.now();
  await afterChange(ctx, room, events, true);
}

/** A player forfeited, left, timed out or stopped playing. */
export async function eliminateUnoPlayer(ctx, room, removedId, reason = 'forfeit') {
  const gs = room.gameState;
  if (room.status !== 'playing' || !gs?.match) return;
  const { match } = gs;
  const before = match.turn;
  const phase = match.phase;
  const events = removeUnoPlayer(match, removedId, reason);
  if (events) await afterChange(ctx, room, events, match.turn !== before || match.phase !== phase);
}

export async function forfeitUno(ctx, room, forfeiterId) {
  const match = room.gameState?.match;
  if (!match || match.winners || match.quit[forfeiterId]) return;
  const name = room.players[forfeiterId]?.name || 'Người chơi';
  ctx.broadcast(EVENTS.SYSTEM_MSG, ctx.sysMsg(`${name} đã đầu hàng ván UNO.`));
  await eliminateUnoPlayer(ctx, room, forfeiterId, 'forfeit');
}
