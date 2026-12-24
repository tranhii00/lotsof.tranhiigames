import { DEFAULT_SETTINGS, EVENTS, GAME_TYPES } from '../../shared/protocol.js';
import { getMatchSentences, getRandomSentence, normalizeSentence } from '../sentenceScrambleRules.js';

function zeroScores(players) {
  return Object.keys(players).reduce((acc, id) => {
    acc[id] = 0;
    return acc;
  }, {});
}

function initPlayerStates(players) {
  return Object.keys(players).reduce((acc, id) => {
    acc[id] = { sentenceIndex: 0, completed: 0, lastSkipAt: 0 };
    return acc;
  }, {});
}

function ensureSentenceAt(gs, idx) {
  if (!Array.isArray(gs.matchSentences)) gs.matchSentences = [];
  if (!Array.isArray(gs.usedSentenceIds)) {
    gs.usedSentenceIds = gs.matchSentences.map((s) => s.id);
  }
  while (gs.matchSentences.length <= idx) {
    let next = getRandomSentence(gs.usedSentenceIds);
    if (!next) {
      gs.usedSentenceIds = [];
      next = getRandomSentence(gs.usedSentenceIds);
    }
    if (!next) break;
    gs.matchSentences.push(next);
    gs.usedSentenceIds.push(next.id);
  }
  return gs.matchSentences[idx] || null;
}

export function emitSentenceRoundToPlayer(ctx, clientId, gs) {
  const playerState = gs.playersState[clientId];
  if (!playerState) return;
  const sentence = ensureSentenceAt(gs, playerState.sentenceIndex);
  if (!sentence) return;

  ctx.sendTo(clientId, EVENTS.SENTENCE_ROUND_STARTED, {
    round: playerState.sentenceIndex + 1,
    totalRounds: gs.targetScore,
    words: sentence.words,
  });
}

export async function initSentenceScramble(ctx, room) {
  const settings = {
    ...DEFAULT_SETTINGS.sentence_scramble,
    ...(room.settings?.[GAME_TYPES.SENTENCE_SCRAMBLE] || {}),
  };
  const targetScore = settings.targetScore || 5;
  const matchSentences = getMatchSentences(targetScore);

  room.gameState = {
    targetScore,
    matchSentences,
    usedSentenceIds: matchSentences.map((s) => s.id),
    lastWinnerId: null,
    lastReason: null,
    settings,
    rematchRequests: {},
    lobbyRequests: {},
    scores: zeroScores(room.players),
    playersState: initPlayerStates(room.players),
  };
  ctx.saveRoom(room);

  ctx.broadcast(EVENTS.GAME_STARTED, {
    gameType: GAME_TYPES.SENTENCE_SCRAMBLE,
    targetScore,
    settings,
  });
  ctx.broadcast(
    EVENTS.SYSTEM_MSG,
    ctx.sysMsg(`Bắt đầu Đua Xếp Câu! Ai xếp đúng ${targetScore} câu trước sẽ thắng.`)
  );

  for (const id of Object.keys(room.players)) {
    emitSentenceRoundToPlayer(ctx, id, room.gameState);
  }
}

export async function handleSentenceScrambleEvent(ctx, room, clientId, event, payload) {
  if (event === EVENTS.SENTENCE_SKIP) {
    if (room.status !== 'playing') return true;
    const player = room.players[clientId];
    const gs = room.gameState;
    const pState = gs?.playersState?.[clientId];
    if (!player || !gs || !pState) return true;

    const now = Date.now();
    if (pState.lastSkipAt && now - pState.lastSkipAt < 400) return true;

    const currentSentence = ensureSentenceAt(gs, pState.sentenceIndex);
    const skippedAnswer = currentSentence ? currentSentence.answer : '';

    pState.sentenceIndex += 1;
    pState.lastSkipAt = now;
    const nextSentence = ensureSentenceAt(gs, pState.sentenceIndex);
    ctx.saveRoom(room);

    ctx.sendTo(clientId, EVENTS.SENTENCE_SKIP_RESULT, {
      skippedAnswer,
      round: pState.sentenceIndex + 1,
      totalRounds: gs.targetScore,
      words: nextSentence ? nextSentence.words : [],
    });
    return true;
  }

  if (event !== EVENTS.SENTENCE_SUBMIT_ANSWER) return false;
  if (room.status !== 'playing') return true;

  const { words } = payload || {};
  const player = room.players[clientId];
  const gs = room.gameState;
  if (!player || !gs || !Array.isArray(words) || words.length === 0 || words.length > 30) return true;

  const pState = gs.playersState[clientId];
  if (!pState) return true;
  const currentSentence = ensureSentenceAt(gs, pState.sentenceIndex);
  if (!currentSentence) return true;

  const submittedText = normalizeSentence(words.join(' '));
  const targetText = normalizeSentence(currentSentence.answer);

  if (submittedText === targetText) {
    pState.completed += 1;
    gs.scores[clientId] = pState.completed;
    ctx.broadcast(EVENTS.SENTENCE_SCORE_UPDATE, { scores: gs.scores });

    if (pState.completed >= gs.targetScore) {
      room.status = 'finished';
      gs.lastWinnerId = clientId;
      gs.lastReason = 'win';
      ctx.recordWin(room, clientId);
      ctx.saveRoom(room);

      // Reveal remaining sentence answer to opponent too
      const opponentId = Object.keys(room.players).find((id) => id !== clientId);
      const oppState = opponentId ? gs.playersState[opponentId] : null;
      const oppCurrentAnswer = oppState ? gs.matchSentences[oppState.sentenceIndex]?.answer : null;

      ctx.broadcast(EVENTS.SENTENCE_GAME_OVER, {
        winnerId: clientId,
        winnerName: player.name,
        scores: gs.scores,
        lastAnswer: oppCurrentAnswer || currentSentence.answer,
        players: room.players,
      });
      ctx.broadcast(EVENTS.SYSTEM_MSG, ctx.sysMsg(`${player.name} đã chiến thắng Đua Xếp Câu.`));
    } else {
      const solvedAnswer = currentSentence.answer;
      pState.sentenceIndex += 1;
      const nextSentence = ensureSentenceAt(gs, pState.sentenceIndex);
      ctx.saveRoom(room);

      ctx.sendTo(clientId, EVENTS.SENTENCE_SUBMIT_RESULT, {
        correct: true,
        solvedAnswer,
        round: pState.sentenceIndex + 1,
        totalRounds: gs.targetScore,
        words: nextSentence ? nextSentence.words : [],
      });
    }
  } else {
    ctx.sendTo(clientId, EVENTS.SENTENCE_SUBMIT_RESULT, {
      correct: false,
      reason: 'Thứ tự từ chưa đúng, thử xếp lại nhé!',
    });
  }
  return true;
}

export function forfeitSentenceScramble(ctx, room, forfeiterId) {
  const gs = room.gameState;
  const winnerId = Object.keys(room.players).find((id) => id !== forfeiterId);
  const forfeiterState = gs?.playersState?.[forfeiterId];
  const currentAnswer = forfeiterState ? gs.matchSentences[forfeiterState.sentenceIndex]?.answer : null;
  room.status = 'finished';
  if (gs) {
    gs.lastWinnerId = winnerId;
    gs.lastReason = 'forfeit';
  }
  ctx.recordWin(room, winnerId);
  ctx.saveRoom(room);

  ctx.broadcast(EVENTS.SENTENCE_GAME_OVER, {
    winnerId,
    winnerName: room.players[winnerId]?.name || '',
    scores: gs?.scores || {},
    reason: 'forfeit',
    lastAnswer: currentAnswer,
    players: room.players,
  });
  ctx.broadcast(EVENTS.SYSTEM_MSG, ctx.sysMsg(`${room.players[forfeiterId]?.name} đã đầu hàng.`));
}
