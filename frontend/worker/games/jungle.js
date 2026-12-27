// Cờ Thú in a room: the server owns the board and the clock.
import { EVENTS, GAME_TYPES } from '../../shared/protocol.js';
import { quickMove } from '../../shared/jungleAI.js';
import { createMatch, eventMs, playMove, viewOf } from '../../shared/jungleRules.js';
import { sanitizeSettings, validateJungleMove } from '../validators.js';

const LATE_MS = 700; // A tap in the last moment may still be on its way
const MAX_IDLE = 3; // Turns in a row that somebody lets the clock play for them

const packet = (gs, events = []) => ({
  view: viewOf(gs.match),
  sides: gs.sides, // sides[0] began
  blue: gs.blue, // The side with the blue pieces: everybody keeps their colour in the next game
  people: gs.people,
  events,
  msLeft: Math.max(0, gs.deadline - Date.now()),
  turnMs: gs.settings.turnMs,
});

export const buildJungleClientSnapshot = (room) => (room.gameState?.match ? packet(room.gameState) : null);

export async function initJungle(ctx, room) {
  await ctx.clearAlarm();
  const settings = sanitizeSettings(GAME_TYPES.JUNGLE, room.settings?.[GAME_TYPES.JUNGLE]);
  const played = room.gameCounts?.[GAME_TYPES.JUNGLE] || 0;
  room.gameCounts = { ...(room.gameCounts || {}), [GAME_TYPES.JUNGLE]: played + 1 };
  const ids = Object.values(room.players)
    .sort((a, b) => (a.slotIndex ?? 0) - (b.slotIndex ?? 0))
    .map((p) => p.id)
    .slice(0, 2);
  if (ids.length < 2) return;
  const blue = played % 2;
  const sides = blue === 0 ? ids : ids.reverse(); // Whoever went second begins the next game
  room.gameState = {
    match: createMatch(),
    sides,
    blue,
    // Name and face of both, also of one who leaves the room later
    people: Object.fromEntries(sides.map((id) => [id, { id, name: room.players[id].name, avatar: room.players[id].avatar }])),
    settings,
    idle: [0, 0],
    startedAt: Date.now(),
    deadline: 0,
    clock: 0, // Number of the running turn clock, so an old alarm cannot end a new turn
    lastWinnerId: null,
    lastWinnerName: '',
    lastReason: null,
    lastStats: null,
  };
  ctx.broadcast(EVENTS.GAME_STARTED, { gameType: GAME_TYPES.JUNGLE });
  ctx.broadcast(EVENTS.SYSTEM_MSG, ctx.sysMsg(`Bắt đầu Cờ Thú! ${room.players[sides[0]].name} đi trước.`));
  await afterChange(ctx, room, []);
}

/** Saves, tells everybody, and winds the clock. */
async function afterChange(ctx, room, events) {
  const gs = room.gameState;
  if (gs.match.over) {
    await finishJungle(ctx, room, events);
    return;
  }
  const ms = events.reduce((sum, e) => sum + eventMs(e), 0) + gs.settings.turnMs;
  gs.deadline = Date.now() + ms;
  gs.clock += 1;
  await ctx.scheduleAlarm(ms + LATE_MS, { type: 'jungle_clock', clock: gs.clock });
  ctx.saveRoom(room);
  ctx.broadcast(EVENTS.JUNGLE_STATE, packet(gs, events));
}

async function finishJungle(ctx, room, events) {
  const gs = room.gameState;
  if (room.status !== 'playing') return;
  await ctx.clearAlarm();
  room.status = 'finished';
  const { over, taken, n } = gs.match;
  const winnerId = over.winner === null ? null : gs.sides[over.winner];
  if (winnerId && room.players[winnerId]) ctx.recordWin(room, winnerId);
  gs.lastWinnerId = winnerId;
  gs.lastWinnerName = winnerId ? gs.people[winnerId].name : '';
  gs.lastReason = over.how;
  gs.lastStats = { how: over.how, sides: gs.sides, taken, moves: n, seconds: Math.round((Date.now() - gs.startedAt) / 1000) };
  gs.deadline = 0;
  ctx.saveRoom(room);
  ctx.broadcast(EVENTS.JUNGLE_GAME_OVER, {
    ...packet(gs, events),
    winnerId,
    winnerName: gs.lastWinnerName,
    reason: gs.lastReason,
    stats: gs.lastStats,
    players: room.players,
  });
  ctx.broadcast(EVENTS.SYSTEM_MSG, ctx.sysMsg(winnerId ? `${gs.lastWinnerName} thắng ván Cờ Thú!` : 'Ván Cờ Thú hòa!'));
}

export async function handleJungleEvent(ctx, room, clientId, event, payload) {
  if (event !== EVENTS.JUNGLE_MOVE) return false;
  const gs = room.gameState;
  if (room.status !== 'playing' || !gs?.match) return true;
  const side = gs.sides.indexOf(clientId);
  if (side < 0) return true;
  const move = validateJungleMove(payload);
  const result = !move
    ? { error: 'Nước đi không hợp lệ.' }
    : side !== gs.match.turn
      ? { error: 'Chưa tới lượt bạn.' }
      : playMove(gs.match, move.from, move.to);
  if (!result.ok) {
    ctx.sendTo(clientId, EVENTS.JUNGLE_STATE, { ...packet(gs), error: result.error });
    return true;
  }
  gs.idle[side] = 0;
  await afterChange(ctx, room, [result.event]);
  return true;
}

export async function handleJungleAlarm(ctx, room, meta) {
  const gs = room.gameState;
  if (room.status !== 'playing' || !gs?.match || meta.type !== 'jungle_clock' || meta.clock !== gs.clock) return;
  const side = gs.match.turn;
  const id = gs.sides[side];
  gs.idle[side] += 1;
  if (gs.idle[side] >= MAX_IDLE) {
    ctx.broadcast(EVENTS.SYSTEM_MSG, ctx.sysMsg(`${gs.people[id].name} hết giờ ${MAX_IDLE} lần liên tiếp nên thua ván này.`));
    await eliminateJunglePlayer(ctx, room, id, 'idle');
    return;
  }
  const { from, to } = quickMove(gs.match);
  const { event } = playMove(gs.match, from, to);
  await afterChange(ctx, room, [{ ...event, auto: true }]);
}

/** A player gave up, left, lost the connection or stopped playing: the other one wins. */
export async function eliminateJunglePlayer(ctx, room, removedId, reason = 'forfeit') {
  const gs = room.gameState;
  const side = gs?.sides?.indexOf(removedId) ?? -1;
  if (room.status !== 'playing' || side < 0 || gs.match.over) return;
  gs.match.over = { winner: 1 - side, how: reason };
  await afterChange(ctx, room, []);
}

export async function forfeitJungle(ctx, room, forfeiterId) {
  const gs = room.gameState;
  if (room.status !== 'playing' || !gs?.sides?.includes(forfeiterId)) return;
  ctx.broadcast(EVENTS.SYSTEM_MSG, ctx.sysMsg(`${gs.people[forfeiterId].name} đã đầu hàng ván Cờ Thú.`));
  await eliminateJunglePlayer(ctx, room, forfeiterId, 'forfeit');
}
