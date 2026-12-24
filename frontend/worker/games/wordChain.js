import { DEFAULT_SETTINGS, EVENTS, GAME_TYPES } from '../../shared/protocol.js';
import { getRandomStarter, isValidWord } from '../wordChainRules.js';

export async function initWordChain(ctx, room) {
  const settings = {
    ...DEFAULT_SETTINGS.word_chain,
    ...(room.settings?.[GAME_TYPES.WORD_CHAIN] || {}),
  };
  const maxHp = settings.maxHp || 3;
  const starterWord = getRandomStarter();
  const initialHp = {};
  const playerIds = Object.keys(room.players);
  for (const id of playerIds) initialHp[id] = maxHp;

  const hostId = playerIds.find((id) => room.players[id].role === 'host') || playerIds[0];
  const guestId = playerIds.find((id) => id !== hostId);
  const matchNumber = room.gameCounts?.[GAME_TYPES.WORD_CHAIN] || 0;
  const firstPlayerId = matchNumber % 2 === 0 ? hostId : guestId;
  room.gameCounts = { ...(room.gameCounts || {}), [GAME_TYPES.WORD_CHAIN]: matchNumber + 1 };

  room.gameState = {
    hp: initialHp,
    maxHp,
    usedWords: [starterWord],
    wordHistory: [{ word: starterWord, by: null }],
    currentWord: starterWord,
    activePlayerId: firstPlayerId,
    lastWinnerId: null,
    lastReason: null,
    settings,
    rematchRequests: {},
    lobbyRequests: {},
  };
  ctx.saveRoom(room);

  ctx.broadcast(EVENTS.GAME_STARTED, {
    gameType: GAME_TYPES.WORD_CHAIN,
    maxHp,
    turnDuration: settings.turnMs,
    settings,
  });
  ctx.broadcast(
    EVENTS.SYSTEM_MSG,
    ctx.sysMsg(
      `Bắt đầu Nối Từ. Lượt đầu: ${room.players[firstPlayerId].name}. Chữ cái cần nối: "${starterWord.slice(-1).toUpperCase()}".`
    )
  );
  await startWordChainRound(ctx, room);
}

export async function startWordChainRound(ctx, room) {
  const gs = room.gameState;
  if (!gs) return;
  await ctx.clearAlarm();

  const activePlayer = room.players[gs.activePlayerId];
  if (!activePlayer) return;

  const requiredLetter = gs.currentWord.slice(-1).toLowerCase();
  const turnMs = gs.settings?.turnMs ?? DEFAULT_SETTINGS.word_chain.turnMs;
  const now = Date.now();
  gs.turnStartedAt = now;
  ctx.saveRoom(room);

  ctx.broadcast(EVENTS.WORD_ROUND_STARTED, {
    activePlayerId: gs.activePlayerId,
    currentWord: gs.currentWord,
    requiredLetter,
    hp: gs.hp,
    maxHp: gs.maxHp,
    wordList: gs.usedWords,
    wordHistory: gs.wordHistory,
    turnDuration: turnMs,
  });
  ctx.broadcast(EVENTS.TURN_TIMER, { timestamp: now, duration: turnMs });
  await ctx.scheduleAlarm(turnMs, { type: 'word_chain_timeout' });
}

async function endWordChainGame(ctx, room, loserId, reason = 'hp_zero') {
  await ctx.clearAlarm();
  room.status = 'finished';
  const playerIds = Object.keys(room.players);
  const winnerId = playerIds.find((id) => id !== loserId);
  const winner = room.players[winnerId];
  if (room.gameState) {
    room.gameState.lastWinnerId = winnerId;
    room.gameState.lastReason = reason;
  }
  ctx.recordWin(room, winnerId);
  ctx.saveRoom(room);

  const longestWord = (room.gameState?.usedWords || []).reduce(
    (best, w) => (w.length > best.length ? w : best),
    ''
  );

  ctx.broadcast(EVENTS.WORD_GAME_OVER, {
    winnerId,
    winnerName: winner ? winner.name : 'Đối thủ',
    reason,
    stats: {
      totalWords: room.gameState?.usedWords?.length || 0,
      longestWord,
    },
    players: room.players,
  });
  if (winner) {
    ctx.broadcast(EVENTS.SYSTEM_MSG, ctx.sysMsg(`${winner.name} đã chiến thắng Nối Từ.`));
  }
}

async function deductHpAndAdvance(ctx, room, activeId, reasonLabel) {
  const gs = room.gameState;
  const activePlayer = room.players[activeId];
  if (!gs || !activePlayer) return;

  gs.hp[activeId] = Math.max(0, gs.hp[activeId] - 1);
  ctx.broadcast(EVENTS.WORD_HP_UPDATE, { hp: gs.hp, damagedPlayerId: activeId, reason: reasonLabel });
  ctx.broadcast(EVENTS.SYSTEM_MSG, ctx.sysMsg(`${reasonLabel} ${activePlayer.name} mất 1 HP.`));

  if (gs.hp[activeId] <= 0) {
    await endWordChainGame(ctx, room, activeId, 'hp_zero');
  } else {
    const nextId = Object.keys(room.players).find((id) => id !== activeId);
    gs.activePlayerId = nextId;

    const freshWord = getRandomStarter(gs.usedWords);
    gs.currentWord = freshWord;
    if (!gs.usedWords.includes(freshWord)) {
      gs.usedWords.push(freshWord);
    }
    gs.wordHistory.push({ word: freshWord, by: null });
    ctx.saveRoom(room);

    ctx.broadcast(
      EVENTS.SYSTEM_MSG,
      ctx.sysMsg(`Từ mới: "${freshWord.toUpperCase()}". Tới lượt ${room.players[nextId].name}.`)
    );
    await startWordChainRound(ctx, room);
  }
}

export async function handleWordChainEvent(ctx, room, clientId, event, payload, origin) {
  if (event !== EVENTS.WORD_SUBMIT_ANSWER) return false;
  if (room.status !== 'playing') return true;

  const gs = room.gameState;
  if (!gs || gs.activePlayerId !== clientId) return true;

  const rawWord = String(payload?.word || '').trim().toLowerCase();
  const requiredLetter = gs.currentWord.slice(-1).toLowerCase();

  const reject = async (reason) => {
    ctx.sendTo(clientId, EVENTS.WORD_VALIDATION_RESULT, { correct: false, reason });
    if (gs.settings?.hardMode) {
      await deductHpAndAdvance(ctx, room, clientId, 'Nhập sai từ (Chế độ Khó).');
    }
  };

  if (!/^[a-z]+$/.test(rawWord)) {
    await reject('Chỉ được nhập chữ cái tiếng Anh (A–Z)!');
    return true;
  }

  if (rawWord[0] !== requiredLetter) {
    await reject(`Từ phải bắt đầu bằng chữ "${requiredLetter.toUpperCase()}"!`);
    return true;
  }

  if (rawWord.length < 3) {
    await reject('Từ phải có ít nhất 3 chữ cái!');
    return true;
  }

  if (gs.usedWords.includes(rawWord)) {
    await reject(`Từ "${rawWord.toUpperCase()}" đã được dùng rồi!`);
    return true;
  }

  const valid = await isValidWord(rawWord, {
    assetsFetcher: ctx.env.ASSETS,
    origin,
    minLength: 3,
  });

  // Re-verify state after async asset lookup
  const freshRoom = ctx.loadRoom();
  if (!freshRoom || freshRoom.status !== 'playing' || freshRoom.gameState?.activePlayerId !== clientId) {
    return true;
  }

  if (!valid) {
    await reject(`"${rawWord.toUpperCase()}" không có trong từ điển tiếng Anh!`);
    return true;
  }

  ctx.sendTo(clientId, EVENTS.WORD_VALIDATION_RESULT, { correct: true });

  freshRoom.gameState.usedWords.push(rawWord);
  freshRoom.gameState.wordHistory.push({ word: rawWord, by: clientId });
  freshRoom.gameState.currentWord = rawWord;
  freshRoom.gameState.activePlayerId = Object.keys(freshRoom.players).find((id) => id !== clientId);
  ctx.saveRoom(freshRoom);

  await startWordChainRound(ctx, freshRoom);
  return true;
}

export async function handleWordChainAlarm(ctx, room, meta) {
  if (meta.type !== 'word_chain_timeout') return false;
  if (room.status !== 'playing') return true;
  await deductHpAndAdvance(ctx, room, room.gameState.activePlayerId, 'Hết giờ.');
  return true;
}

export async function forfeitWordChain(ctx, room, forfeiterId) {
  await endWordChainGame(ctx, room, forfeiterId, 'forfeit');
  ctx.broadcast(EVENTS.SYSTEM_MSG, ctx.sysMsg(`${room.players[forfeiterId]?.name} đã đầu hàng.`));
}
