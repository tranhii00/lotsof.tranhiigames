import { BOARD_SIZE, DEFAULT_SETTINGS, EVENTS, GAME_TYPES } from '../../shared/protocol.js';
import { validateMove } from '../validators.js';

export function emptyBoard() {
  return Array.from({ length: BOARD_SIZE }, () => Array(BOARD_SIZE).fill(null));
}

/**
 * Checks whether placing `role` at `(r, c)` forms a winning 5+ line.
 * When `blockTwoEnds` is true (standard Vietnamese Caro rule):
 * a contiguous run of 5 stones blocked at BOTH ends by opponent stones does NOT win.
 */
export function getWinningLine(board, r, c, role, { blockTwoEnds = true } = {}) {
  const opponent = role === 'X' ? 'O' : 'X';
  const dirs = [
    [0, 1],
    [1, 0],
    [1, 1],
    [1, -1],
  ];

  for (const [dr, dc] of dirs) {
    const forward = [];
    let d = 1;
    while (true) {
      const nr = r + dr * d;
      const nc = c + dc * d;
      if (nr < 0 || nr >= BOARD_SIZE || nc < 0 || nc >= BOARD_SIZE || board[nr][nc] !== role) break;
      forward.push({ r: nr, c: nc });
      d++;
    }
    const end1R = r + dr * d;
    const end1C = c + dc * d;

    const backward = [];
    d = 1;
    while (true) {
      const nr = r - dr * d;
      const nc = c - dc * d;
      if (nr < 0 || nr >= BOARD_SIZE || nc < 0 || nc >= BOARD_SIZE || board[nr][nc] !== role) break;
      backward.push({ r: nr, c: nc });
      d++;
    }
    const end2R = r - dr * d;
    const end2C = c - dc * d;

    const line = [...backward.reverse(), { r, c }, ...forward];
    if (line.length >= 5) {
      if (blockTwoEnds) {
        const end1Blocked =
          end1R >= 0 &&
          end1R < BOARD_SIZE &&
          end1C >= 0 &&
          end1C < BOARD_SIZE &&
          board[end1R][end1C] === opponent;
        const end2Blocked =
          end2R >= 0 &&
          end2R < BOARD_SIZE &&
          end2C >= 0 &&
          end2C < BOARD_SIZE &&
          board[end2R][end2C] === opponent;

        if (end1Blocked && end2Blocked) {
          continue; // Blocked at both ends — does not count!
        }
      }
      return line;
    }
  }
  return null;
}

export function checkDraw(board) {
  return board.every((row) => row.every((cell) => cell !== null));
}

export async function initCaro(ctx, room) {
  const settings = { ...DEFAULT_SETTINGS.caro, ...(room.settings?.[GAME_TYPES.CARO] || {}) };
  const playerIds = Object.keys(room.players);
  const hostId = playerIds.find((id) => room.players[id].role === 'host') || playerIds[0];
  const guestId = playerIds.find((id) => id !== hostId);
  if (!hostId || !guestId) return;

  // Alternate who plays X (first move) on rematches!
  const matchNumber = (room.gameCounts?.[GAME_TYPES.CARO] || 0);
  const xPlayerId = matchNumber % 2 === 0 ? hostId : guestId;
  const oPlayerId = xPlayerId === hostId ? guestId : hostId;

  room.players[xPlayerId].caroRole = 'X';
  room.players[oPlayerId].caroRole = 'O';
  room.gameCounts = { ...(room.gameCounts || {}), [GAME_TYPES.CARO]: matchNumber + 1 };

  room.gameState = {
    board: emptyBoard(),
    turn: 'X',
    xPlayerId,
    oPlayerId,
    lastMove: null,
    winningLine: null,
    lastWinner: null,
    lastWinnerId: null,
    lastReason: null,
    settings,
    rematchRequests: {},
    lobbyRequests: {},
  };
  ctx.saveRoom(room);

  ctx.broadcast(EVENTS.GAME_STARTED, {
    gameType: GAME_TYPES.CARO,
    turn: 'X',
    xPlayerId,
    oPlayerId,
    turnDuration: settings.turnMs,
    settings,
  });
  ctx.broadcast(
    EVENTS.SYSTEM_MSG,
    ctx.sysMsg(`Bắt đầu Cờ Caro. ${room.players[xPlayerId].name} (✕) đi trước.`)
  );
  await startCaroTimer(ctx, room);
}

export async function startCaroTimer(ctx, room) {
  const turnMs = room.gameState?.settings?.turnMs ?? DEFAULT_SETTINGS.caro.turnMs;
  await ctx.clearAlarm();
  if (turnMs <= 0) {
    ctx.broadcast(EVENTS.TURN_TIMER, null);
    return;
  }
  const now = Date.now();
  room.gameState.turnStartedAt = now;
  ctx.saveRoom(room);
  ctx.broadcast(EVENTS.TURN_TIMER, { timestamp: now, duration: turnMs });
  await ctx.scheduleAlarm(turnMs, { type: 'caro_timeout' });
}

export async function handleCaroEvent(ctx, room, clientId, event, payload) {
  if (event !== EVENTS.MAKE_MOVE) return false;
  if (room.status !== 'playing') return true;

  const v = validateMove(payload);
  if (!v.ok) return true;

  const gs = room.gameState;
  const player = room.players[clientId];
  if (!gs || !player || gs.turn !== player.caroRole) return true;

  const { r, c } = payload;
  if (gs.board[r][c] !== null) return true;

  await ctx.clearAlarm();
  gs.board[r][c] = player.caroRole;
  gs.lastMove = { r, c };
  ctx.broadcast(EVENTS.MOVE_MADE, { r, c, role: player.caroRole });

  const line = getWinningLine(gs.board, r, c, player.caroRole, {
    blockTwoEnds: gs.settings?.blockTwoEnds ?? true,
  });

  if (line) {
    room.status = 'finished';
    gs.winningLine = line;
    gs.lastWinner = player.caroRole;
    gs.lastWinnerId = clientId;
    gs.lastReason = 'win';
    ctx.recordWin(room, clientId);
    ctx.saveRoom(room);
    ctx.broadcast(EVENTS.GAME_OVER, {
      winner: player.caroRole,
      winnerId: clientId,
      winnerName: player.name,
      reason: 'win',
      winningLine: line,
      players: room.players,
    });
    ctx.broadcast(EVENTS.SYSTEM_MSG, ctx.sysMsg(`${player.name} thắng ván Cờ Caro.`));
  } else if (checkDraw(gs.board)) {
    room.status = 'finished';
    gs.lastWinner = null;
    gs.lastWinnerId = null;
    gs.lastReason = 'draw';
    ctx.saveRoom(room);
    ctx.broadcast(EVENTS.GAME_OVER, {
      winner: null,
      winnerId: null,
      reason: 'draw',
      winningLine: null,
      players: room.players,
    });
    ctx.broadcast(EVENTS.SYSTEM_MSG, ctx.sysMsg('Trận hòa — bàn cờ đã kín.'));
  } else {
    gs.turn = player.caroRole === 'X' ? 'O' : 'X';
    ctx.saveRoom(room);
    ctx.broadcast(EVENTS.TURN_UPDATE, gs.turn);
    await startCaroTimer(ctx, room);
  }
  return true;
}

export async function handleCaroAlarm(ctx, room, meta) {
  if (meta.type !== 'caro_timeout') return false;
  if (room.status !== 'playing') return true;

  await ctx.clearAlarm();
  const gs = room.gameState;
  const winnerSymbol = gs.turn === 'X' ? 'O' : 'X';
  const winnerId = winnerSymbol === 'X' ? gs.xPlayerId : gs.oPlayerId;
  room.status = 'finished';
  gs.lastWinner = winnerSymbol;
  gs.lastWinnerId = winnerId;
  gs.lastReason = 'timeout';
  ctx.recordWin(room, winnerId);
  ctx.saveRoom(room);

  ctx.broadcast(EVENTS.GAME_OVER, {
    winner: winnerSymbol,
    winnerId,
    winnerName: room.players[winnerId]?.name || '',
    reason: 'timeout',
    winningLine: null,
    players: room.players,
  });
  ctx.broadcast(EVENTS.SYSTEM_MSG, ctx.sysMsg('Hết giờ suy nghĩ — trận đấu kết thúc.'));
  return true;
}

export function forfeitCaro(ctx, room, forfeiterId) {
  const gs = room.gameState;
  const winnerId = Object.keys(room.players).find((id) => id !== forfeiterId);
  const winnerSymbol = room.players[winnerId]?.caroRole || null;
  room.status = 'finished';
  if (gs) {
    gs.lastWinner = winnerSymbol;
    gs.lastWinnerId = winnerId;
    gs.lastReason = 'forfeit';
  }
  ctx.recordWin(room, winnerId);
  ctx.saveRoom(room);
  ctx.broadcast(EVENTS.GAME_OVER, {
    winner: winnerSymbol,
    winnerId,
    winnerName: room.players[winnerId]?.name || '',
    reason: 'forfeit',
    winningLine: null,
    players: room.players,
  });
  ctx.broadcast(EVENTS.SYSTEM_MSG, ctx.sysMsg(`${room.players[forfeiterId]?.name} đã đầu hàng.`));
}
