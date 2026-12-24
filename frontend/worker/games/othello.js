import { DEFAULT_SETTINGS, EVENTS, GAME_TYPES } from '../../shared/protocol.js';
import {
  applyOthelloMove,
  countOthelloDiscs,
  createInitialOthelloBoard,
  normalizeOthelloSize,
  othelloCoordLabel,
} from '../../shared/othelloRules.js';
import { sanitizeSettings, validateOthelloMove } from '../validators.js';

function playerIdForColor(gs, color) {
  if (!gs) return null;
  if (color === 'B') return gs.blackPlayerId;
  if (color === 'W') return gs.whitePlayerId;
  return null;
}

export function buildOthelloSnapshot(room) {
  const gs = room.gameState;
  if (!gs) return null;
  return {
    size: gs.size,
    board: gs.board,
    turn: gs.turn,
    blackPlayerId: gs.blackPlayerId,
    whitePlayerId: gs.whitePlayerId,
    counts: gs.counts || countOthelloDiscs(gs.board),
    lastMove: gs.lastMove || null,
    lastFlips: gs.lastFlips || [],
    moveCount: gs.moveCount || 0,
    biggestFlip: gs.biggestFlip || 0,
    passCount: gs.passCount || 0,
    turnDuration: gs.settings?.turnMs ?? DEFAULT_SETTINGS.othello.turnMs,
    settings: gs.settings,
  };
}

export async function initOthello(ctx, room) {
  const settings = sanitizeSettings(
    GAME_TYPES.OTHELLO,
    room.settings?.[GAME_TYPES.OTHELLO] || DEFAULT_SETTINGS.othello
  );
  const size = normalizeOthelloSize(settings.boardSize);
  const playerIds = Object.keys(room.players);
  const hostId = playerIds.find((id) => room.players[id].role === 'host') || playerIds[0];
  const guestId = playerIds.find((id) => id !== hostId);
  if (!hostId || !guestId) return;

  // Alternate who plays Black ('B', first move) across rematches for fairness
  const matchNumber = room.gameCounts?.[GAME_TYPES.OTHELLO] || 0;
  const blackPlayerId = matchNumber % 2 === 0 ? hostId : guestId;
  const whitePlayerId = blackPlayerId === hostId ? guestId : hostId;
  room.gameCounts = { ...(room.gameCounts || {}), [GAME_TYPES.OTHELLO]: matchNumber + 1 };

  const board = createInitialOthelloBoard(size);
  const counts = countOthelloDiscs(board);

  room.gameState = {
    size,
    board,
    turn: 'B',
    blackPlayerId,
    whitePlayerId,
    counts,
    lastMove: null,
    lastFlips: [],
    moveCount: 0,
    passCount: 0,
    biggestFlip: 0,
    turnStartedAt: null,
    lastWinner: null,
    lastWinnerId: null,
    lastReason: null,
    lastStats: null,
    settings,
    rematchRequests: {},
    lobbyRequests: {},
  };
  ctx.saveRoom(room);

  ctx.broadcast(EVENTS.GAME_STARTED, {
    gameType: GAME_TYPES.OTHELLO,
    size,
    board,
    counts,
    turn: 'B',
    blackPlayerId,
    whitePlayerId,
    turnDuration: settings.turnMs,
    settings,
  });
  ctx.broadcast(
    EVENTS.SYSTEM_MSG,
    ctx.sysMsg(
      `Bắt đầu Cờ Lật Othello (${size}×${size}). ${room.players[blackPlayerId].name} (Đen) đi trước.`
    )
  );
  await startOthelloTimer(ctx, room);
}

export async function startOthelloTimer(ctx, room) {
  const gs = room.gameState;
  const turnMs = gs?.settings?.turnMs ?? DEFAULT_SETTINGS.othello.turnMs;
  await ctx.clearAlarm();
  if (!gs || turnMs <= 0) {
    if (gs) {
      gs.turnStartedAt = null;
      ctx.saveRoom(room);
    }
    ctx.broadcast(EVENTS.TURN_TIMER, null);
    return;
  }

  const now = Date.now();
  gs.turnStartedAt = now;
  ctx.saveRoom(room);
  ctx.broadcast(EVENTS.TURN_TIMER, { timestamp: now, duration: turnMs });
  await ctx.scheduleAlarm(turnMs, {
    type: 'othello_timeout',
    moveSeq: gs.moveCount,
  });
}

function finishOthelloGame(ctx, room, { winner, winnerId, reason }) {
  const gs = room.gameState;
  room.status = 'finished';

  const counts = gs?.counts || countOthelloDiscs(gs?.board);
  const stats = {
    counts,
    totalMoves: gs?.moveCount || 0,
    biggestFlip: gs?.biggestFlip || 0,
    passCount: gs?.passCount || 0,
  };

  if (gs) {
    gs.turn = null;
    gs.turnStartedAt = null;
    gs.lastWinner = winner;
    gs.lastWinnerId = winnerId;
    gs.lastReason = reason;
    gs.lastStats = stats;
  }

  if (winnerId) {
    ctx.recordWin(room, winnerId);
  }
  ctx.saveRoom(room);

  const winnerName = winnerId ? room.players[winnerId]?.name || '' : '';
  ctx.broadcast(EVENTS.OTHELLO_GAME_OVER, {
    winner,
    winnerId,
    winnerName,
    reason,
    counts,
    stats,
    players: room.players,
  });

  if (winnerId && winnerName) {
    const scoreTag = `${counts.B}–${counts.W}`;
    const note =
      reason === 'wipeout'
        ? `${winnerName} quét sạch bàn cờ Othello (${scoreTag})!`
        : reason === 'timeout'
          ? `${winnerName} thắng Othello do đối thủ hết giờ.`
          : reason === 'forfeit'
            ? `${winnerName} thắng Othello do đối thủ đầu hàng.`
            : `${winnerName} thắng ván Othello (${scoreTag}).`;
    ctx.broadcast(EVENTS.SYSTEM_MSG, ctx.sysMsg(note));
  } else {
    ctx.broadcast(
      EVENTS.SYSTEM_MSG,
      ctx.sysMsg(`Trận Cờ Lật Othello hòa ${counts.B}–${counts.W}!`)
    );
  }
}

export async function handleOthelloEvent(ctx, room, clientId, event, payload) {
  if (event !== EVENTS.OTHELLO_MOVE) return false;
  if (room.status !== 'playing') return true;

  const gs = room.gameState;
  if (!gs) return true;

  const playerColor =
    clientId === gs.blackPlayerId ? 'B' : clientId === gs.whitePlayerId ? 'W' : null;
  if (!playerColor || gs.turn !== playerColor) return true;

  const v = validateOthelloMove(payload, gs.size);
  if (!v.ok) return true;

  const { r, c } = payload;
  const result = applyOthelloMove(gs.board, r, c, playerColor);
  if (!result.ok) return true;

  await ctx.clearAlarm();

  gs.board = result.board;
  gs.counts = result.counts;
  gs.lastMove = { r, c };
  gs.lastFlips = result.flips;
  gs.moveCount = (gs.moveCount || 0) + 1;
  gs.biggestFlip = Math.max(gs.biggestFlip || 0, result.flips.length);

  let passed = null;
  if (result.passedColor) {
    gs.passCount = (gs.passCount || 0) + 1;
    const passedId = playerIdForColor(gs, result.passedColor);
    const activeName = room.players[clientId]?.name || 'Đối thủ';
    const passedName = passedId ? room.players[passedId]?.name || 'Đối thủ' : 'Đối thủ';
    passed = {
      color: result.passedColor,
      playerId: passedId,
      playerName: passedName,
      nextPlayerId: clientId,
      nextPlayerName: activeName,
    };
  }

  ctx.broadcast(EVENTS.OTHELLO_MOVE_MADE, {
    r,
    c,
    coord: othelloCoordLabel(r, c),
    color: playerColor,
    flips: result.flips,
    counts: result.counts,
    nextTurn: result.nextTurn,
    moveCount: gs.moveCount,
    passed,
  });

  if (passed) {
    ctx.broadcast(
      EVENTS.SYSTEM_MSG,
      ctx.sysMsg(
        `${passed.playerName} không còn nước đi hợp lệ — mất lượt! ${passed.nextPlayerName} tiếp tục đi.`
      )
    );
  }

  if (result.isGameOver) {
    const winnerId = result.winner ? playerIdForColor(gs, result.winner) : null;
    finishOthelloGame(ctx, room, {
      winner: result.winner,
      winnerId,
      reason: result.endReason,
    });
  } else {
    gs.turn = result.nextTurn;
    ctx.saveRoom(room);
    await startOthelloTimer(ctx, room);
  }

  return true;
}

export async function handleOthelloAlarm(ctx, room, meta) {
  if (meta?.type !== 'othello_timeout') return false;
  if (room.status !== 'playing') return true;

  const gs = room.gameState;
  if (!gs) return true;

  // Guard against stale alarm firing right after a valid move
  if (typeof meta.moveSeq === 'number' && meta.moveSeq !== gs.moveCount) {
    return true;
  }

  await ctx.clearAlarm();
  const winnerColor = gs.turn === 'B' ? 'W' : 'B';
  const winnerId = playerIdForColor(gs, winnerColor);
  finishOthelloGame(ctx, room, {
    winner: winnerColor,
    winnerId,
    reason: 'timeout',
  });
  return true;
}

export function forfeitOthello(ctx, room, forfeiterId) {
  const gs = room.gameState;
  const winnerId =
    gs && gs.blackPlayerId === forfeiterId
      ? gs.whitePlayerId
      : gs && gs.whitePlayerId === forfeiterId
        ? gs.blackPlayerId
        : Object.keys(room.players).find((id) => id !== forfeiterId) || null;
  const winnerColor =
    gs && winnerId === gs.blackPlayerId ? 'B' : gs && winnerId === gs.whitePlayerId ? 'W' : null;

  finishOthelloGame(ctx, room, {
    winner: winnerColor,
    winnerId,
    reason: 'forfeit',
  });
}
