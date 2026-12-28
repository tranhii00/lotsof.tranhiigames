import { EVENTS, GAME_TYPES, TEAM_LABELS } from '../../shared/protocol.js';
import { alternateTeams, balanceTeams, usesTeams } from '../../shared/teams.js';
import { actWall, createWallMatch, removeWallPlayer, stepsLeft, wallShowMs, wallTimeout } from '../../shared/wallRules.js';
import { sanitizeSettings, validateWallAction } from '../validators.js';

const LATE_MS = 700; // A tap in the last moment may still be on its way

const packet = (gs, events = []) => ({
  view: gs.match, // Everybody sees the whole board
  people: gs.people,
  events,
  msLeft: Math.max(0, gs.deadline - Date.now()),
  turnMs: gs.match.settings.turnMs,
});

export const buildWallClientSnapshot = (room) => (room.gameState?.match ? packet(room.gameState) : null);

export async function initWallChess(ctx, room) {
  await ctx.clearAlarm();
  const settings = sanitizeSettings(GAME_TYPES.WALL_CHESS, room.settings?.[GAME_TYPES.WALL_CHESS]);
  const played = room.gameCounts?.[GAME_TYPES.WALL_CHESS] || 0;
  room.gameCounts = { ...(room.gameCounts || {}), [GAME_TYPES.WALL_CHESS]: played + 1 };
  const ids = Object.values(room.players)
    .sort((a, b) => (a.slotIndex ?? 0) - (b.slotIndex ?? 0))
    .map((p) => p.id);
  const teams = usesTeams(GAME_TYPES.WALL_CHESS, settings, ids.length) ? balanceTeams(ids, room.teams) : null;
  const match = createWallMatch(alternateTeams(ids, teams), settings, { teams, starter: played });
  room.gameState = {
    match,
    // Name, face and colour of everybody at the board, also of those who leave the room later
    people: Object.fromEntries(ids.map((id) => [id, { id, name: room.players[id].name, avatar: room.players[id].avatar, slotIndex: room.players[id].slotIndex }])),
    settings,
    teamMap: teams,
    deadline: 0,
    clock: 0, // Number of the running turn clock, so an old alarm cannot end a new turn
    lastWinnerId: null,
    lastWinnerTeam: null,
    lastWinnerName: '',
    lastReason: null,
    lastStats: null,
  };
  ctx.broadcast(EVENTS.GAME_STARTED, { gameType: GAME_TYPES.WALL_CHESS });
  ctx.broadcast(EVENTS.SYSTEM_MSG, ctx.sysMsg(`Bắt đầu Cờ Chặn Tường! ${room.players[match.turn].name} đi trước.`));
  await afterChange(ctx, room, []);
}

/** Saves, tells everybody, and winds the clock. */
async function afterChange(ctx, room, events) {
  const gs = room.gameState;
  if (gs.match.phase === 'over') {
    await finishWallChess(ctx, room, events);
    return;
  }
  const ms = wallShowMs(events) + gs.match.settings.turnMs;
  gs.deadline = Date.now() + ms;
  gs.clock += 1;
  await ctx.scheduleAlarm(ms + LATE_MS, { type: 'wall_clock', clock: gs.clock });
  ctx.saveRoom(room);
  ctx.broadcast(EVENTS.WALL_STATE, packet(gs, events));
}

async function finishWallChess(ctx, room, events) {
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
    winners.map((id) => room.players[id].name).join(' & ') || (gs.lastWinnerTeam ? TEAM_LABELS[gs.lastWinnerTeam] : '');
  gs.lastReason = match.how;
  gs.lastStats = { quit: match.quit, how: match.how, built: match.built, steps: stepsLeft(match), mode: match.settings.mode, winners };
  gs.deadline = 0;
  ctx.saveRoom(room);
  ctx.broadcast(EVENTS.WALL_GAME_OVER, {
    ...packet(gs, events),
    winnerId: gs.lastWinnerId,
    winnerTeam: gs.lastWinnerTeam,
    winnerName: gs.lastWinnerName,
    reason: gs.lastReason,
    stats: gs.lastStats,
    teamMap: match.teams,
    players: room.players,
  });
  ctx.broadcast(EVENTS.SYSTEM_MSG, ctx.sysMsg(winners.length ? `${gs.lastWinnerName} thắng ván Cờ Chặn Tường!` : 'Ván Cờ Chặn Tường hòa.'));
}

export async function handleWallEvent(ctx, room, clientId, event, payload) {
  if (event !== EVENTS.WALL_ACTION) return false;
  const gs = room.gameState;
  if (!gs?.match) return true;
  const action = validateWallAction(payload);
  const { ok, error, events } = action ? actWall(gs.match, clientId, action) : { error: 'Thao tác không hợp lệ.' };
  if (ok) await afterChange(ctx, room, events);
  else ctx.sendTo(clientId, EVENTS.WALL_STATE, { ...packet(gs), error });
  return true;
}

export async function handleWallAlarm(ctx, room, meta) {
  const gs = room.gameState;
  if (room.status !== 'playing' || !gs?.match || meta.type !== 'wall_clock' || meta.clock !== gs.clock) return;
  const { by, out, events } = wallTimeout(gs.match);
  if (out) {
    ctx.broadcast(
      EVENTS.SYSTEM_MSG,
      ctx.sysMsg(`${room.players[by]?.name || 'Người chơi'} hết giờ 3 lần liên tiếp nên bị loại khỏi ván.`)
    );
    await eliminateWallPlayer(ctx, room, by, 'idle');
    return;
  }
  await afterChange(ctx, room, events);
}

/** A player forfeited, left, timed out or stopped playing. */
export async function eliminateWallPlayer(ctx, room, removedId, reason = 'forfeit') {
  const gs = room.gameState;
  if (room.status !== 'playing' || !gs?.match) return;
  const { turn } = gs.match;
  const events = removeWallPlayer(gs.match, removedId, reason);
  if (!events) return;
  if (gs.match.phase === 'over' || gs.match.turn !== turn) await afterChange(ctx, room, events);
  else {
    // Somebody else's turn goes on with the time they had
    ctx.saveRoom(room);
    ctx.broadcast(EVENTS.WALL_STATE, packet(gs, events));
  }
}

export async function forfeitWallChess(ctx, room, forfeiterId) {
  const match = room.gameState?.match;
  if (!match || match.winners || match.quit[forfeiterId]) return;
  ctx.broadcast(EVENTS.SYSTEM_MSG, ctx.sysMsg(`${room.players[forfeiterId]?.name || 'Người chơi'} đã đầu hàng ván Cờ Chặn Tường.`));
  await eliminateWallPlayer(ctx, room, forfeiterId, 'forfeit');
}
