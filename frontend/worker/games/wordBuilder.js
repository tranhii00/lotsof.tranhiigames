import { DEFAULT_SETTINGS, EVENTS, GAME_TYPES } from '../../shared/protocol.js';
import { findExampleWord, isValidWord } from '../wordChainRules.js';

const COMMON_LETTERS = 'abcdefghiklmnoprstuw';

function randomFriendlyLetter() {
  return COMMON_LETTERS[Math.floor(Math.random() * COMMON_LETTERS.length)];
}

function zeroScores(players) {
  return Object.keys(players).reduce((acc, id) => {
    acc[id] = 0;
    return acc;
  }, {});
}

export async function initWordBuilder(ctx, room) {
  const settings = {
    ...DEFAULT_SETTINGS.english_word_builder,
    ...(room.settings?.[GAME_TYPES.ENGLISH_WORD_BUILDER] || {}),
  };
  const matchNumber = room.gameCounts?.[GAME_TYPES.ENGLISH_WORD_BUILDER] || 0;
  room.gameCounts = { ...(room.gameCounts || {}), [GAME_TYPES.ENGLISH_WORD_BUILDER]: matchNumber + 1 };

  room.gameState = {
    targetScore: settings.targetScore || 10,
    scores: zeroScores(room.players),
    usedWords: [],
    round: 0,
    swapParity: matchNumber % 2,
    phase: 'setting', // 'setting' | 'solving' | 'round_end'
    firstLetter: null,
    lastLetter: null,
    lettersSubmitted: {},
    firstLetterPlayerId: null,
    lastLetterPlayerId: null,
    skippedFirstPlayerId: null,
    skipTimerStart: null,
    skipDuration: 15_000,
    lastWinnerId: null,
    lastReason: null,
    settings,
    rematchRequests: {},
    lobbyRequests: {},
  };
  ctx.saveRoom(room);

  ctx.broadcast(EVENTS.GAME_STARTED, {
    gameType: GAME_TYPES.ENGLISH_WORD_BUILDER,
    targetScore: room.gameState.targetScore,
    settings,
  });
  ctx.broadcast(
    EVENTS.SYSTEM_MSG,
    ctx.sysMsg(`Bắt đầu Tạo Từ Tiếng Anh. Ai đạt ${room.gameState.targetScore} điểm trước sẽ thắng.`)
  );
  await startEwbRound(ctx, room);
}

export async function startEwbRound(ctx, room) {
  const gs = room.gameState;
  if (!gs) return;

  gs.round += 1;
  gs.phase = 'setting';
  gs.firstLetter = null;
  gs.lastLetter = null;
  gs.lettersSubmitted = {};
  gs.skippedFirstPlayerId = null;
  gs.skipTimerStart = null;

  await ctx.clearAlarm();

  const hostId = Object.keys(room.players).find((id) => room.players[id].role === 'host');
  const guestId = Object.keys(room.players).find((id) => room.players[id].role === 'guest');
  const isHostFirst = (Math.floor((gs.round - 1) / 3) + (gs.swapParity || 0)) % 2 === 0;

  gs.firstLetterPlayerId = isHostFirst ? hostId : guestId;
  gs.lastLetterPlayerId = isHostFirst ? guestId : hostId;

  const settingMs = gs.settings?.settingMs ?? DEFAULT_SETTINGS.english_word_builder.settingMs;
  const now = Date.now();
  gs.settingStartedAt = settingMs > 0 ? now : null;
  ctx.saveRoom(room);

  ctx.broadcast(EVENTS.EWB_ROUND_STARTED, {
    round: gs.round,
    targetScore: gs.targetScore,
    firstLetterPlayerId: gs.firstLetterPlayerId,
    lastLetterPlayerId: gs.lastLetterPlayerId,
    scores: gs.scores,
    minLength: gs.settings?.minLength ?? 2,
    settingDuration: settingMs,
  });

  if (settingMs > 0) {
    ctx.broadcast(EVENTS.TURN_TIMER, { timestamp: now, duration: settingMs });
    await ctx.scheduleAlarm(settingMs, { type: 'ewb_setting_timeout', round: gs.round });
  } else {
    ctx.broadcast(EVENTS.TURN_TIMER, null);
  }
}

async function enterSolvingPhase(ctx, room) {
  const gs = room.gameState;
  gs.phase = 'solving';
  ctx.saveRoom(room);
  await ctx.clearAlarm();
  ctx.broadcast(EVENTS.TURN_TIMER, null);
  ctx.broadcast(EVENTS.EWB_SOLVING_START, {
    firstLetter: gs.firstLetter,
    lastLetter: gs.lastLetter,
    minLength: gs.settings?.minLength ?? 2,
  });
}

export async function endEwbRound(ctx, room, winnerId, reason, correctWord = null, origin = null) {
  const gs = room.gameState;
  if (!gs || gs.phase === 'round_end') return; // CRITICAL guard: prevents double-scoring race!

  // Immediately lock phase BEFORE any async work so concurrent submissions cannot double-score
  gs.phase = 'round_end';
  await ctx.clearAlarm();
  ctx.broadcast(EVENTS.TURN_TIMER, null);

  if (winnerId) {
    gs.scores[winnerId] = (gs.scores[winnerId] || 0) + 1;
  }
  if (correctWord && !gs.usedWords.includes(correctWord)) {
    gs.usedWords.push(correctWord);
  }
  ctx.saveRoom(room);

  // Suggest an example word when round ends without a valid answer
  let exampleWord = null;
  if (!correctWord && gs.firstLetter && gs.lastLetter) {
    exampleWord = await findExampleWord(gs.firstLetter, gs.lastLetter, {
      assetsFetcher: ctx.env.ASSETS,
      origin,
      minLength: gs.settings?.minLength ?? 2,
      excludeWords: gs.usedWords,
    });
    // Someone may have forfeited, left or started a rematch while the dictionary was loading
    if (ctx.loadRoom() !== room || room.status !== 'playing' || room.gameState !== gs) return;
  }

  ctx.broadcast(EVENTS.EWB_ROUND_END, {
    winnerId,
    reason,
    scores: gs.scores,
    firstLetter: gs.firstLetter,
    lastLetter: gs.lastLetter,
    correctWord,
    exampleWord,
  });

  const playerIds = Object.keys(room.players);
  const topWinnerId = playerIds.find((id) => (gs.scores[id] || 0) >= gs.targetScore);

  if (topWinnerId) {
    room.status = 'finished';
    gs.lastWinnerId = topWinnerId;
    gs.lastReason = 'win';
    ctx.recordWin(room, topWinnerId);
    ctx.saveRoom(room);
    ctx.broadcast(EVENTS.EWB_GAME_OVER, {
      winnerId: topWinnerId,
      winnerName: room.players[topWinnerId].name,
      scores: gs.scores,
      players: room.players,
    });
    ctx.broadcast(EVENTS.SYSTEM_MSG, ctx.sysMsg(`${room.players[topWinnerId].name} đã chiến thắng Tạo Từ.`));
  } else {
    const nextDelay = exampleWord ? 2200 : 1600;
    await ctx.scheduleAlarm(nextDelay, { type: 'ewb_next_round', round: gs.round });
  }
}

export async function handleWordBuilderEvent(ctx, room, clientId, event, payload, origin) {
  const gs = room.gameState;
  if (!gs) return false;

  // ── SUBMIT LETTER ──────────────────────────────────────────
  if (event === EVENTS.EWB_SUBMIT_LETTER) {
    if (room.status !== 'playing' || gs.phase !== 'setting') return true;

    const isFirst = clientId === gs.firstLetterPlayerId;
    const isLast = clientId === gs.lastLetterPlayerId;
    if (!isFirst && !isLast) return true;
    if (gs.lettersSubmitted[clientId]) return true; // Prevent double-submitting letter

    const cleanLetter = String(payload?.letter || '').trim().toLowerCase();
    if (!/^[a-z]$/.test(cleanLetter)) return true;

    if (isFirst) gs.firstLetter = cleanLetter;
    else gs.lastLetter = cleanLetter;
    gs.lettersSubmitted[clientId] = true;
    ctx.saveRoom(room);

    ctx.broadcast(EVENTS.EWB_LETTER_SUBMITTED, { playerId: clientId });

    if (gs.firstLetter && gs.lastLetter) {
      await enterSolvingPhase(ctx, room);
    }
    return true;
  }

  // ── SUBMIT WORD ────────────────────────────────────────────
  if (event === EVENTS.EWB_SUBMIT_WORD) {
    if (room.status !== 'playing' || gs.phase !== 'solving') return true;
    const currentRound = gs.round;
    const minLength = gs.settings?.minLength ?? 2;

    if (gs.skippedFirstPlayerId === clientId) {
      ctx.sendTo(clientId, EVENTS.EWB_WORD_RESULT, {
        correct: false,
        reason: 'Bạn đã bấm Bỏ qua và không thể nhập từ vòng này!',
      });
      return true;
    }

    const rawWord = String(payload?.word || '').trim().toLowerCase();
    const handleInvalid = async (reason) => {
      ctx.sendTo(clientId, EVENTS.EWB_WORD_RESULT, { correct: false, reason });
      // After opponent has skipped, a wrong attempt awards the round to the skipper
      const fresh = ctx.loadRoom();
      if (fresh?.status === 'playing' && fresh.gameState?.phase === 'solving' && fresh.gameState.skippedFirstPlayerId) {
        const elapsed = Date.now() - (fresh.gameState.skipTimerStart || 0);
        // Only penalize once the 5s mutual-skip grace window has passed (matching rules!),
        // or warn cleanly during first 5s? Wait: README says "5s đầu có thể Skip để hòa; 10s sau bắt buộc nhập từ. Nhập đúng +1đ, sai thì điểm cho đối phương."
        if (elapsed > 5000) {
          await endEwbRound(ctx, fresh, fresh.gameState.skippedFirstPlayerId, 'opponent_invalid_word', null, origin);
        }
      }
    };

    if (!/^[a-z]+$/.test(rawWord)) {
      await handleInvalid('Chỉ được nhập chữ cái tiếng Anh (A–Z)!');
      return true;
    }

    if (rawWord.length < minLength) {
      await handleInvalid(`Từ phải dài tối thiểu ${minLength} chữ cái!`);
      return true;
    }

    if (rawWord.charAt(0) !== gs.firstLetter || rawWord.charAt(rawWord.length - 1) !== gs.lastLetter) {
      await handleInvalid(
        `Từ phải bắt đầu bằng "${gs.firstLetter.toUpperCase()}" và kết thúc bằng "${gs.lastLetter.toUpperCase()}"!`
      );
      return true;
    }

    if (gs.settings?.noRepeat && gs.usedWords.includes(rawWord)) {
      await handleInvalid(`Từ "${rawWord.toUpperCase()}" đã dùng ở vòng trước rồi!`);
      return true;
    }

    const valid = await isValidWord(rawWord, {
      assetsFetcher: ctx.env.ASSETS,
      origin,
      minLength,
    });

    // Re-check room, round, and phase after async dictionary lookup (prevents double-score race!)
    const freshRoom = ctx.loadRoom();
    if (
      !freshRoom ||
      freshRoom.status !== 'playing' ||
      freshRoom.gameState?.phase !== 'solving' ||
      freshRoom.gameState.round !== currentRound
    ) {
      return true;
    }

    if (!valid) {
      await handleInvalid(`"${rawWord.toUpperCase()}" không có trong từ điển tiếng Anh!`);
      return true;
    }

    ctx.sendTo(clientId, EVENTS.EWB_WORD_RESULT, { correct: true });
    await endEwbRound(ctx, freshRoom, clientId, 'correct_word', rawWord, origin);
    return true;
  }

  // ── SKIP ───────────────────────────────────────────────────
  if (event === EVENTS.EWB_SKIP) {
    if (room.status !== 'playing' || gs.phase !== 'solving') return true;
    if (gs.skippedFirstPlayerId === clientId) return true;

    if (!gs.skippedFirstPlayerId) {
      gs.skippedFirstPlayerId = clientId;
      gs.skipTimerStart = Date.now();
      gs.skipDuration = 15_000;
      ctx.saveRoom(room);

      await ctx.clearAlarm();
      ctx.broadcast(EVENTS.EWB_SKIP_UPDATE, {
        skippedFirstPlayerId: gs.skippedFirstPlayerId,
        timeLeftMs: 15_000,
        canOpponentSkip: true,
      });
      await ctx.scheduleAlarm(1000, {
        type: 'ewb_skip_tick',
        skipperId: clientId,
        round: gs.round,
      });
    } else {
      const elapsed = Date.now() - gs.skipTimerStart;
      if (elapsed <= 5200) {
        await endEwbRound(ctx, room, null, 'both_skip', null, origin);
      }
    }
    return true;
  }

  return false;
}

export async function handleWordBuilderAlarm(ctx, room, meta) {
  const gs = room.gameState;
  if (!gs) return false;

  if (meta.type === 'ewb_setting_timeout') {
    if (room.status !== 'playing' || gs.phase !== 'setting' || gs.round !== meta.round) return true;
    if (!gs.firstLetter) {
      gs.firstLetter = randomFriendlyLetter();
      gs.lettersSubmitted[gs.firstLetterPlayerId] = true;
    }
    if (!gs.lastLetter) {
      gs.lastLetter = randomFriendlyLetter();
      gs.lettersSubmitted[gs.lastLetterPlayerId] = true;
    }
    ctx.broadcast(EVENTS.SYSTEM_MSG, ctx.sysMsg('Hết giờ chọn chữ — hệ thống tự chọn ngẫu nhiên.'));
    await enterSolvingPhase(ctx, room);
    return true;
  }

  if (meta.type === 'ewb_next_round') {
    if (room.status !== 'playing' || gs.phase !== 'round_end' || gs.round !== meta.round) return true;
    await startEwbRound(ctx, room);
    return true;
  }

  if (meta.type === 'ewb_skip_tick') {
    if (room.status !== 'playing' || gs.phase !== 'solving' || !gs.skippedFirstPlayerId) {
      await ctx.clearAlarm();
      return true;
    }
    const elapsed = Date.now() - gs.skipTimerStart;
    const timeLeft = Math.max(0, gs.skipDuration - elapsed);
    const canOpponentSkip = timeLeft > 10_000;

    ctx.broadcast(EVENTS.EWB_SKIP_UPDATE, {
      skippedFirstPlayerId: gs.skippedFirstPlayerId,
      timeLeftMs: timeLeft,
      canOpponentSkip,
    });

    if (timeLeft <= 0) {
      await endEwbRound(ctx, room, meta.skipperId, 'opponent_timeout');
    } else {
      await ctx.scheduleAlarm(Math.min(1000, timeLeft), {
        type: 'ewb_skip_tick',
        skipperId: meta.skipperId,
        round: gs.round,
      });
    }
    return true;
  }

  return false;
}

export async function forfeitWordBuilder(ctx, room, forfeiterId) {
  await ctx.clearAlarm();
  const gs = room.gameState;
  const winnerId = Object.keys(room.players).find((id) => id !== forfeiterId);
  if (gs) {
    gs.phase = 'round_end';
    gs.lastWinnerId = winnerId;
    gs.lastReason = 'forfeit';
  }
  room.status = 'finished';
  ctx.recordWin(room, winnerId);
  ctx.saveRoom(room);

  ctx.broadcast(EVENTS.EWB_GAME_OVER, {
    winnerId,
    winnerName: room.players[winnerId]?.name || '',
    scores: gs?.scores || {},
    reason: 'forfeit',
    players: room.players,
  });
  ctx.broadcast(EVENTS.SYSTEM_MSG, ctx.sysMsg(`${room.players[forfeiterId]?.name} đã đầu hàng.`));
}
