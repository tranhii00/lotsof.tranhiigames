import { describe, it, expect } from 'vitest';
import { emptyBoard, getWinningLine, checkDraw } from '../worker/games/caro.js';
import { SENTENCES, shuffleDifferent, normalizeSentence, getMatchSentences } from '../worker/sentenceScrambleRules.js';
import { initSentenceScramble, handleSentenceScrambleEvent } from '../worker/games/sentenceScramble.js';
import { STARTERS, getRandomStarter, isValidWord, findExampleWord } from '../worker/wordChainRules.js';
import { endEwbRound, handleWordBuilderEvent } from '../worker/games/wordBuilder.js';
import { sanitizeSettings, validateCreateRoom } from '../worker/validators.js';
import { DEFAULT_SETTINGS, EVENTS, GAME_CATEGORIES, GAME_META, GAME_TYPES } from '../shared/protocol.js';

describe('Caro rules (getWinningLine & blocked-two-ends)', () => {
  it('wins on open 5-in-a-row', () => {
    const b = emptyBoard();
    for (let c = 3; c < 8; c++) b[7][c] = 'X';
    const line = getWinningLine(b, 7, 7, 'X', { blockTwoEnds: true });
    expect(line).toHaveLength(5);
  });

  it('does NOT win when 5-in-a-row is blocked at BOTH ends by opponent', () => {
    const b = emptyBoard();
    b[7][2] = 'O';
    for (let c = 3; c < 8; c++) b[7][c] = 'X';
    b[7][8] = 'O';
    expect(getWinningLine(b, 7, 5, 'X', { blockTwoEnds: true })).toBeNull();
    // Same position WINS when blockTwoEnds is disabled
    expect(getWinningLine(b, 7, 5, 'X', { blockTwoEnds: false })).toHaveLength(5);
  });

  it('wins when only ONE end is blocked', () => {
    const b = emptyBoard();
    b[7][2] = 'O';
    for (let c = 3; c < 8; c++) b[7][c] = 'X';
    expect(getWinningLine(b, 7, 5, 'X', { blockTwoEnds: true })).toHaveLength(5);
  });

  it('wins when 5-in-a-row touches board edge and only inner end is blocked', () => {
    const b = emptyBoard();
    for (let c = 0; c < 5; c++) b[0][c] = 'X';
    b[0][5] = 'O';
    expect(getWinningLine(b, 0, 2, 'X', { blockTwoEnds: true })).toHaveLength(5);
  });

  it('detects diagonal blocked-two-ends across 6-stone overline', () => {
    const b = emptyBoard();
    b[1][1] = 'O';
    for (let d = 2; d <= 7; d++) b[d][d] = 'X';
    b[8][8] = 'O';
    expect(getWinningLine(b, 4, 4, 'X', { blockTwoEnds: true })).toBeNull();
  });

  it('detects full board draw', () => {
    const b = emptyBoard();
    expect(checkDraw(b)).toBe(false);
    for (let r = 0; r < 15; r++) {
      for (let c = 0; c < 15; c++) b[r][c] = (r + c) % 2 === 0 ? 'X' : 'O';
    }
    expect(checkDraw(b)).toBe(true);
  });
});

describe('Sentence Scramble dataset & shuffle hygiene', () => {
  it('has clean sentences with no glued punctuation or OCR typos', () => {
    expect(SENTENCES.length).toBeGreaterThan(900);
    for (const s of SENTENCES) {
      expect(s).not.toMatch(/[a-z]{2,}[.?!][A-Z]/);
      expect(s).not.toMatch(/Good moming|lawyers'office|have't/);
      expect(s).toMatch(/[.?!"]$/);
    }
  });

  it('shuffleDifferent always changes token order for multi-word sentences', () => {
    const tokens = ['Hello', 'world', 'today'];
    for (let i = 0; i < 30; i++) {
      const out = shuffleDifferent(tokens);
      expect(out).toHaveLength(tokens.length);
      expect(out.join(' ')).not.toBe(tokens.join(' '));
    }
  });

  it('normalizes punctuation and spacing cleanly', () => {
    expect(normalizeSentence('  Hello,  World!  ')).toBe('hello world');
    expect(getMatchSentences(5)).toHaveLength(5);
  });
});

describe('Word Chain & EWB dictionary', () => {
  it('has clean starters and excludes already-used words', () => {
    expect(STARTERS.length).toBe(100);
    for (const w of STARTERS) {
      expect(w).toMatch(/^[a-z]{4,}$/);
    }
    const exclude = STARTERS.slice(0, 99);
    expect(getRandomStarter(exclude)).toBe(STARTERS[99]);
  });

  it('supports 2-letter words when minLength is 2 and rejects when minLength is 3', async () => {
    expect(await isValidWord('go', { minLength: 2 })).toBe(true);
    expect(await isValidWord('go', { minLength: 3 })).toBe(false);
    expect(await isValidWord('apple', { minLength: 3 })).toBe(true);
    expect(await isValidWord('1234', { minLength: 2 })).toBe(false);
  });

  it('finds a friendly example word for EWB hint', async () => {
    const hint = await findExampleWord('a', 'e', { minLength: 3 });
    expect(hint).toBeTruthy();
    expect(hint[0]).toBe('a');
    expect(hint[hint.length - 1]).toBe('e');
  });
});

describe('English Word Builder concurrency & phase locking', () => {
  it('prevents double-scoring when endEwbRound is called twice in same round', async () => {
    const broadcasts = [];
    const room = {
      id: 'TEST01',
      status: 'playing',
      selectedGame: GAME_TYPES.ENGLISH_WORD_BUILDER,
      players: {
        p1: { id: 'p1', name: 'P1', role: 'host', score: 0 },
        p2: { id: 'p2', name: 'P2', role: 'guest', score: 0 },
      },
      gameState: {
        targetScore: 10,
        scores: { p1: 0, p2: 0 },
        usedWords: [],
        round: 1,
        phase: 'solving',
        firstLetter: 'a',
        lastLetter: 'e',
        settings: { minLength: 2, noRepeat: true },
      },
    };
    const mockCtx = {
      env: { ASSETS: null },
      saveRoom: () => {},
      clearAlarm: async () => {},
      scheduleAlarm: async () => {},
      recordWin: () => {},
      sysMsg: (t) => ({ system: true, message: t }),
      broadcast: (event, payload) => broadcasts.push({ event, payload }),
      sendTo: () => {},
      loadRoom: () => room,
    };

    // Simulate concurrent valid submissions from both players!
    await Promise.all([
      handleWordBuilderEvent(mockCtx, room, 'p1', EVENTS.EWB_SUBMIT_WORD, { word: 'apple' }, null),
      handleWordBuilderEvent(mockCtx, room, 'p2', EVENTS.EWB_SUBMIT_WORD, { word: 'alive' }, null),
    ]);

    const totalPoints = room.gameState.scores.p1 + room.gameState.scores.p2;
    expect(totalPoints).toBe(1);
    expect(room.gameState.phase).toBe('round_end');

    // Subsequent endEwbRound call in round_end must be a no-op
    await endEwbRound(mockCtx, room, 'p2', 'correct_word', 'alive');
    expect(room.gameState.scores.p1 + room.gameState.scores.p2).toBe(1);
  });
});

describe('Validators & Settings sanitization', () => {
  it('sanitizes oversized/untrusted avatar payloads to known whitelist', () => {
    const res = validateCreateRoom({
      playerName: '  Huy  ',
      avatar: { id: 'hacked', huge: 'x'.repeat(50000) },
    });
    expect(res.ok).toBe(true);
    expect(res.playerName).toBe('Huy');
    expect(res.avatar.id).toBe('fox');
    expect(res.avatar.huge).toBeUndefined();
  });

  it('rejects arbitrary out-of-range settings', () => {
    const s = sanitizeSettings(GAME_TYPES.CARO, { blockTwoEnds: 'yes', turnMs: 999999 });
    expect(s.blockTwoEnds).toBe(true);
    expect(s.turnMs).toBe(30_000);
  });
});

describe('Sentence Scramble skip flow & dynamic sentence pool', () => {
  it('awards 0 points on skip, reveals answer, and dynamically extends pool past targetScore', async () => {
    const sentToP1 = [];
    const broadcasts = [];
    const room = {
      id: 'SS0001',
      status: 'playing',
      selectedGame: GAME_TYPES.SENTENCE_SCRAMBLE,
      settings: { [GAME_TYPES.SENTENCE_SCRAMBLE]: { targetScore: 5 } },
      players: {
        p1: { id: 'p1', name: 'Huy', role: 'host', score: 0 },
        p2: { id: 'p2', name: 'Kiet', role: 'guest', score: 0 },
      },
      gameState: null,
    };
    const mockCtx = {
      saveRoom: () => {},
      recordWin: (_r, id) => {
        if (room.players[id]) room.players[id].score += 1;
      },
      sysMsg: (t) => ({ system: true, message: t }),
      broadcast: (event, payload) => broadcasts.push({ event, payload }),
      sendTo: (id, event, payload) => {
        if (id === 'p1') sentToP1.push({ event, payload });
      },
    };

    await initSentenceScramble(mockCtx, room);
    expect(room.gameState.matchSentences).toHaveLength(5);

    // Skip 6 sentences in a row (beyond initial 5!) — bypass cooldown timestamp for test speed
    for (let i = 0; i < 6; i++) {
      room.gameState.playersState.p1.lastSkipAt = 0;
      const expectedAnswer = room.gameState.matchSentences[i].answer;
      await handleSentenceScrambleEvent(mockCtx, room, 'p1', EVENTS.SENTENCE_SKIP, {});
      const skipEvt = [...sentToP1].reverse().find((x) => x.event === EVENTS.SENTENCE_SKIP_RESULT);
      expect(skipEvt).toBeTruthy();
      expect(skipEvt.payload.skippedAnswer).toBe(expectedAnswer);
      expect(skipEvt.payload.round).toBe(i + 2);
      expect(skipEvt.payload.words.length).toBeGreaterThan(0);
    }

    // Score MUST still be 0 after 6 skips, while pool grew dynamically
    expect(room.gameState.scores.p1).toBe(0);
    expect(room.gameState.playersState.p1.completed).toBe(0);
    expect(room.gameState.matchSentences.length).toBeGreaterThanOrEqual(7);

    // Solve next sentence cleanly and confirm round advances + score increments
    const currentIdx = room.gameState.playersState.p1.sentenceIndex;
    const targetAnswer = room.gameState.matchSentences[currentIdx].answer;
    await handleSentenceScrambleEvent(
      mockCtx,
      room,
      'p1',
      EVENTS.SENTENCE_SUBMIT_ANSWER,
      { words: targetAnswer.split(' ') }
    );
    expect(room.gameState.scores.p1).toBe(1);
    const submitEvt = [...sentToP1].reverse().find((x) => x.event === EVENTS.SENTENCE_SUBMIT_RESULT);
    expect(submitEvt.payload.correct).toBe(true);
    expect(submitEvt.payload.words.length).toBeGreaterThan(0);
  });
});

describe('Streamlined UI metadata, categories & locked defaults', () => {
  it('covers every GAME_TYPES entry exactly once across GAME_CATEGORIES', () => {
    const categorized = GAME_CATEGORIES.flatMap((c) => c.games);
    const allGames = Object.values(GAME_TYPES);
    expect(categorized).toHaveLength(allGames.length);
    expect(new Set(categorized)).toEqual(new Set(allGames));
  });

  it('keeps concise <= 2 rules per game and preserves locked defaults', () => {
    for (const gt of Object.values(GAME_TYPES)) {
      const rules = GAME_META[gt].getRules(DEFAULT_SETTINGS[gt]);
      expect(rules.length).toBeGreaterThanOrEqual(1);
      expect(rules.length).toBeLessThanOrEqual(2);
      for (const line of rules) {
        expect(typeof line).toBe('string');
        expect(line.trim().length).toBeGreaterThan(10);
      }
    }

    expect(DEFAULT_SETTINGS[GAME_TYPES.CARO]).toEqual({ blockTwoEnds: true, turnMs: 30_000 });
    expect(DEFAULT_SETTINGS[GAME_TYPES.OTHELLO]).toEqual({
      boardSize: 8,
      turnMs: 30_000,
      showHints: true,
    });
    expect(DEFAULT_SETTINGS[GAME_TYPES.WORD_CHAIN].turnMs).toBe(10_000);
    expect(DEFAULT_SETTINGS[GAME_TYPES.WORD_CHAIN].maxHp).toBe(3);
    expect(DEFAULT_SETTINGS[GAME_TYPES.ENGLISH_WORD_BUILDER].minLength).toBe(3);
  });
});
