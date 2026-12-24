import { describe, it, expect } from 'vitest';
import {
  applyOthelloMove,
  countOthelloDiscs,
  createInitialOthelloBoard,
  getOthelloFlips,
  getValidOthelloMovesMap,
  hasAnyValidOthelloMove,
  othelloCoordLabel,
} from '../shared/othelloRules.js';
import {
  buildOthelloSnapshot,
  forfeitOthello,
  handleOthelloAlarm,
  handleOthelloEvent,
  initOthello,
} from '../worker/games/othello.js';
import { sanitizeSettings, validateOthelloMove } from '../worker/validators.js';
import { EVENTS, GAME_META, GAME_TYPES } from '../shared/protocol.js';
import { buildResultModal, createInitialState, gameReducer } from '../src/state/gameReducer.js';

function blankBoard(size = 8) {
  return Array.from({ length: size }, () => Array(size).fill(null));
}

function makeMockCtx() {
  const broadcasts = [];
  const alarms = [];
  let clearedCount = 0;
  let saveCount = 0;
  return {
    broadcasts,
    alarms,
    get clearedCount() {
      return clearedCount;
    },
    get saveCount() {
      return saveCount;
    },
    broadcast(event, payload) {
      broadcasts.push({ event, payload });
    },
    sysMsg(text) {
      return { text, system: true };
    },
    saveRoom() {
      saveCount += 1;
    },
    recordWin(room, winnerId) {
      if (room.players[winnerId]) {
        room.players[winnerId].score = (room.players[winnerId].score || 0) + 1;
      }
    },
    async clearAlarm() {
      clearedCount += 1;
    },
    async scheduleAlarm(delayMs, meta) {
      alarms.push({ delayMs, meta });
    },
  };
}

function makeRoom(overrides = {}) {
  return {
    id: 'OTH001',
    status: 'playing',
    selectedGame: GAME_TYPES.OTHELLO,
    players: {
      p1: { id: 'p1', name: 'An', role: 'host', score: 0 },
      p2: { id: 'p2', name: 'Bình', role: 'guest', score: 0 },
    },
    settings: {
      [GAME_TYPES.OTHELLO]: { boardSize: 8, turnMs: 30_000, showHints: true },
    },
    gameCounts: {},
    gameState: null,
    ...overrides,
  };
}

describe('Othello WOF pure rules (shared/othelloRules.js)', () => {
  it('initializes standard 8x8 WOF starting board with 4 legal opening moves (C4, D3, E6, F5)', () => {
    const b = createInitialOthelloBoard(8);
    expect(b).toHaveLength(8);
    expect(b[3][3]).toBe('W'); // D4
    expect(b[3][4]).toBe('B'); // E4
    expect(b[4][3]).toBe('B'); // D5
    expect(b[4][4]).toBe('W'); // E5
    expect(countOthelloDiscs(b)).toEqual({ B: 2, W: 2, empty: 60 });

    const moves = getValidOthelloMovesMap(b, 'B');
    const coords = Object.keys(moves)
      .map((k) => {
        const [r, c] = k.split('-').map(Number);
        return othelloCoordLabel(r, c);
      })
      .sort();
    expect(coords).toEqual(['C4', 'D3', 'E6', 'F5']);
    for (const flips of Object.values(moves)) {
      expect(flips).toHaveLength(1);
    }
  });

  it('initializes 6x6 fast board with 4 center discs (C3=W, D3=B, C4=B, D4=W)', () => {
    const b = createInitialOthelloBoard(6);
    expect(b).toHaveLength(6);
    expect(b[2][2]).toBe('W');
    expect(b[2][3]).toBe('B');
    expect(b[3][2]).toBe('B');
    expect(b[3][3]).toBe('W');
    expect(countOthelloDiscs(b)).toEqual({ B: 2, W: 2, empty: 32 });
    expect(Object.keys(getValidOthelloMovesMap(b, 'B'))).toHaveLength(4);
  });

  it('rejects occupied cells, out-of-bounds coordinates, and non-flanking empty cells', () => {
    const b = createInitialOthelloBoard(8);
    expect(getOthelloFlips(b, 3, 3, 'B')).toEqual([]); // occupied
    expect(getOthelloFlips(b, -1, 0, 'B')).toEqual([]);
    expect(getOthelloFlips(b, 8, 8, 'B')).toEqual([]);
    expect(getOthelloFlips(b, 0, 0, 'B')).toEqual([]); // empty non-flanking
    expect(getOthelloFlips(b, 3.5, 2, 'B')).toEqual([]);
    expect(applyOthelloMove(b, 0, 0, 'B')).toEqual({ ok: false });
  });

  it('flips simultaneously across horizontal, vertical, and diagonal directions without mutating input', () => {
    const b = blankBoard(8);
    // Target (4, 4) for Black:
    // Horizontal right: (4,5)=W, (4,6)=W, (4,7)=B -> flips 2
    b[4][5] = 'W';
    b[4][6] = 'W';
    b[4][7] = 'B';
    // Vertical up: (3,4)=W, (2,4)=B -> flips 1
    b[3][4] = 'W';
    b[2][4] = 'B';
    // Diagonal up-left: (3,3)=W, (2,2)=W, (1,1)=B -> flips 2
    b[3][3] = 'W';
    b[2][2] = 'W';
    b[1][1] = 'B';
    // Broken line down: (5,4)=W, (6,4)=null, (7,4)=B -> must NOT flip
    b[5][4] = 'W';
    b[7][4] = 'B';

    const res = applyOthelloMove(b, 4, 4, 'B');
    expect(res.ok).toBe(true);
    expect(res.flips).toHaveLength(5);
    // Input board untouched
    expect(b[4][4]).toBeNull();
    expect(b[4][5]).toBe('W');
    // Output board updated only on valid bracketed lines
    expect(res.board[4][4]).toBe('B');
    expect(res.board[4][5]).toBe('B');
    expect(res.board[4][6]).toBe('B');
    expect(res.board[3][4]).toBe('B');
    expect(res.board[3][3]).toBe('B');
    expect(res.board[2][2]).toBe('B');
    expect(res.board[5][4]).toBe('W'); // NOT flipped because of gap at (6,4)
  });

  it('does NOT trigger secondary chain-reaction flips from newly flipped discs', () => {
    const b = blankBoard(6);
    // Direct horizontal bracket for Black at (2, 0): (2,1)=W, (2,2)=B
    b[2][1] = 'W';
    b[2][2] = 'B';
    // Perpendicular line through newly flipped (2,1): (1,1)=W, (0,1)=B
    // Under WOF rules, (1,1) MUST stay 'W' because only discs bracketed with (2,0) flip!
    b[1][1] = 'W';
    b[0][1] = 'B';

    const res = applyOthelloMove(b, 2, 0, 'B');
    expect(res.ok).toBe(true);
    expect(res.flips).toEqual([{ r: 2, c: 1 }]);
    expect(res.board[2][1]).toBe('B');
    expect(res.board[1][1]).toBe('W');
  });

  it('handles Forced Pass when opponent has 0 legal moves but current player can still play', () => {
    const b = blankBoard(6);
    // Row 0: [null, W, B, B, W, null]
    // Black plays (0, 0) -> flips (0, 1) to B => [B, B, B, B, W, null]
    // Now White has NO legal moves (0,5 is adjacent to W, no flank),
    // while Black CAN play (0, 5) to flip (0, 4)!
    b[0][1] = 'W';
    b[0][2] = 'B';
    b[0][3] = 'B';
    b[0][4] = 'W';

    const res = applyOthelloMove(b, 0, 0, 'B');
    expect(res.ok).toBe(true);
    expect(res.isGameOver).toBe(false);
    expect(res.passedColor).toBe('W');
    expect(res.nextTurn).toBe('B');
    expect(hasAnyValidOthelloMove(res.board, 'W')).toBe(false);
    expect(hasAnyValidOthelloMove(res.board, 'B')).toBe(true);
  });

  it('supports consecutive Forced Passes (2 turns in a row)', () => {
    const b = blankBoard(6);
    // Row 0: [null, W, B, W, null, null]
    // Row 2: [B, W, null, null, null, null]
    b[0][1] = 'W';
    b[0][2] = 'B';
    b[0][3] = 'W';
    b[2][0] = 'B';
    b[2][1] = 'W';

    // Move 1: Black at (0,0) flips (0,1) -> White still has 0 moves, Black can play (0,4) and (2,2)
    const r1 = applyOthelloMove(b, 0, 0, 'B');
    expect(r1.ok).toBe(true);
    expect(r1.passedColor).toBe('W');
    expect(r1.nextTurn).toBe('B');

    // Move 2: Black at (0,4) flips (0,3) -> White STILL has 0 moves, Black can play (2,2)
    const r2 = applyOthelloMove(r1.board, 0, 4, 'B');
    expect(r2.ok).toBe(true);
    expect(r2.passedColor).toBe('W');
    expect(r2.nextTurn).toBe('B');

    // Move 3: Black at (2,2) flips (2,1) -> Wipeout!
    const r3 = applyOthelloMove(r2.board, 2, 2, 'B');
    expect(r3.ok).toBe(true);
    expect(r3.isGameOver).toBe(true);
    expect(r3.endReason).toBe('wipeout');
    expect(r3.winner).toBe('B');
    expect(r3.counts.W).toBe(0);
  });

  it('detects wipeout even when board still has empty squares', () => {
    const b = blankBoard(6);
    b[0][0] = 'B';
    b[0][1] = 'W';
    const res = applyOthelloMove(b, 0, 2, 'B');
    expect(res.ok).toBe(true);
    expect(res.isGameOver).toBe(true);
    expect(res.endReason).toBe('wipeout');
    expect(res.winner).toBe('B');
    expect(res.counts).toEqual({ B: 3, W: 0, empty: 33 });
  });

  it('detects full_board draw when B === W and no empty cells remain', () => {
    // 6x6 = 36 cells -> 18 B vs 18 W after last move
    const b = Array.from({ length: 6 }, () => Array(6).fill('W'));
    // Fill 16 cells with B (leaving 19 W and 1 empty at (0,0))
    // Placing B at (0,0) flipping ONLY (0,1) produces 16 + 1 + 1 = 18 B and 18 W!
    b[0][0] = null;
    b[0][1] = 'W';
    b[0][2] = 'B';
    b[1][0] = 'B';
    b[1][1] = 'B';
    let placedB = 3;
    for (let r = 2; r < 6 && placedB < 16; r++) {
      for (let c = 0; c < 6 && placedB < 16; c++) {
        b[r][c] = 'B';
        placedB += 1;
      }
    }
    expect(countOthelloDiscs(b)).toEqual({ B: 16, W: 19, empty: 1 });
    const res = applyOthelloMove(b, 0, 0, 'B');
    expect(res.ok).toBe(true);
    expect(res.flips).toEqual([{ r: 0, c: 1 }]);
    expect(res.isGameOver).toBe(true);
    expect(res.endReason).toBe('full_board');
    expect(res.winner).toBeNull();
    expect(res.counts).toEqual({ B: 18, W: 18, empty: 0 });
  });

  it('detects no_moves early game end when neither side can move with empty squares remaining', () => {
    const b = blankBoard(6);
    // Top-left cluster: B at (0,0), W at (0,1), empty at (0,2); isolated W at (5,5)
    b[0][0] = 'B';
    b[0][1] = 'W';
    b[5][5] = 'W';
    b[5][4] = 'W';
    b[4][5] = 'W';
    b[4][4] = 'W';
    // Black plays (0,2) flips (0,1) -> cluster becomes B,B,B; isolated 2x2 W block far away
    const res = applyOthelloMove(b, 0, 2, 'B');
    expect(res.ok).toBe(true);
    expect(res.isGameOver).toBe(true);
    expect(res.endReason).toBe('no_moves');
    expect(res.counts.B).toBe(3);
    expect(res.counts.W).toBe(4);
    expect(res.counts.empty).toBe(29);
    expect(res.winner).toBe('W');
  });
});

describe('Othello Durable Object engine & validators', () => {
  it('enforces strictly 2-player metadata (minPlayers=2, maxPlayers=2)', () => {
    expect(GAME_META[GAME_TYPES.OTHELLO].minPlayers).toBe(2);
    expect(GAME_META[GAME_TYPES.OTHELLO].maxPlayers).toBe(2);
  });

  it('sanitizes settings and validates move payloads safely', () => {
    expect(sanitizeSettings(GAME_TYPES.OTHELLO, { boardSize: 6, turnMs: 15_000, showHints: false }))
      .toEqual({ boardSize: 6, turnMs: 15_000, showHints: false });
    expect(sanitizeSettings(GAME_TYPES.OTHELLO, { boardSize: 99, turnMs: 9999, showHints: 'nope' }))
      .toEqual({ boardSize: 8, turnMs: 30_000, showHints: true });
    expect(sanitizeSettings(GAME_TYPES.OTHELLO, { turnMs: 0 }).turnMs).toBe(0);

    expect(validateOthelloMove({ r: 2, c: 3 }, 8).ok).toBe(true);
    expect(validateOthelloMove({ r: 6, c: 0 }, 6).ok).toBe(false);
    expect(validateOthelloMove({ r: '2', c: 3 }, 8).ok).toBe(false);
    expect(validateOthelloMove(null, 8).ok).toBe(false);
  });

  it('alternates Black (first mover) across rematches via room.gameCounts', async () => {
    const ctx = makeMockCtx();
    const room = makeRoom();

    await initOthello(ctx, room);
    expect(room.gameState.blackPlayerId).toBe('p1');
    expect(room.gameState.whitePlayerId).toBe('p2');
    expect(room.gameState.turn).toBe('B');

    await initOthello(ctx, room);
    expect(room.gameState.blackPlayerId).toBe('p2');
    expect(room.gameState.whitePlayerId).toBe('p1');
  });

  it('rejects wrong-turn moves, accepts legal move, and ignores stale timeout alarms', async () => {
    const ctx = makeMockCtx();
    const room = makeRoom();
    await initOthello(ctx, room);

    expect(ctx.alarms[0]).toEqual({
      delayMs: 30_000,
      meta: { type: 'othello_timeout', moveSeq: 0 },
    });

    // White (p2) tries to move on Black's turn -> ignored
    await handleOthelloEvent(ctx, room, 'p2', EVENTS.OTHELLO_MOVE, { r: 2, c: 3 });
    expect(room.gameState.moveCount).toBe(0);

    // Black (p1) plays D3 (r=2, c=3) -> legal, flips D4 (3,3)
    await handleOthelloEvent(ctx, room, 'p1', EVENTS.OTHELLO_MOVE, { r: 2, c: 3 });
    expect(room.gameState.moveCount).toBe(1);
    expect(room.gameState.turn).toBe('W');
    expect(room.gameState.counts).toEqual({ B: 4, W: 1, empty: 59 });
    expect(room.gameState.biggestFlip).toBe(1);

    // Stale alarm from moveSeq 0 fires -> MUST be ignored!
    await handleOthelloAlarm(ctx, room, { type: 'othello_timeout', moveSeq: 0 });
    expect(room.status).toBe('playing');

    // Current alarm for moveSeq 1 fires -> White (p2) times out, Black (p1) wins
    await handleOthelloAlarm(ctx, room, { type: 'othello_timeout', moveSeq: 1 });
    expect(room.status).toBe('finished');
    expect(room.gameState.lastWinner).toBe('B');
    expect(room.gameState.lastWinnerId).toBe('p1');
    expect(room.gameState.lastReason).toBe('timeout');
    expect(room.players.p1.score).toBe(1);
    expect(room.gameState.lastStats).toEqual({
      counts: { B: 4, W: 1, empty: 59 },
      totalMoves: 1,
      biggestFlip: 1,
      passCount: 0,
    });
  });

  it('handles forfeit cleanly and awards win to opponent', async () => {
    const ctx = makeMockCtx();
    const room = makeRoom();
    await initOthello(ctx, room);
    forfeitOthello(ctx, room, 'p1');
    expect(room.status).toBe('finished');
    expect(room.gameState.lastWinner).toBe('W');
    expect(room.gameState.lastWinnerId).toBe('p2');
    expect(room.gameState.lastReason).toBe('forfeit');
    expect(room.players.p2.score).toBe(1);
    const overEvt = ctx.broadcasts.find((b) => b.event === EVENTS.OTHELLO_GAME_OVER);
    expect(overEvt?.payload?.stats?.counts).toEqual({ B: 2, W: 2, empty: 60 });
    expect(buildOthelloSnapshot(room).turn).toBeNull();
  });

  it('restores finished Othello board and detailed stats modal via ROOM_STATE_SYNC in gameReducer', () => {
    const init = createInitialState();
    const board = createInitialOthelloBoard(6);
    const next = gameReducer(init, {
      type: 'ROOM_STATE_SYNC',
      myId: 'p1',
      payload: {
        roomId: 'OTH001',
        hostId: 'p1',
        status: 'finished',
        selectedGame: GAME_TYPES.OTHELLO,
        players: {
          p1: { id: 'p1', name: 'An', role: 'host', score: 1 },
          p2: { id: 'p2', name: 'Bình', role: 'guest', score: 0 },
        },
        gameSnapshot: {
          size: 6,
          board,
          turn: null,
          blackPlayerId: 'p1',
          whitePlayerId: 'p2',
          counts: { B: 22, W: 14, empty: 0 },
          moveCount: 32,
          lastMove: { r: 0, c: 0 },
          lastFlips: [{ r: 0, c: 1 }],
          turnDuration: 30_000,
          settings: { boardSize: 6, turnMs: 30_000, showHints: true },
        },
        finishedInfo: {
          winner: 'B',
          winnerId: 'p1',
          winnerName: 'An',
          reason: 'full_board',
          stats: {
            counts: { B: 22, W: 14, empty: 0 },
            totalMoves: 32,
            biggestFlip: 6,
            passCount: 1,
          },
          rematchRequests: {},
          lobbyRequests: {},
        },
      },
    });
    expect(next.screen).toBe(GAME_TYPES.OTHELLO);
    expect(next.othello.size).toBe(6);
    expect(next.othello.myColor).toBe('B');
    expect(next.othello.gameEnded).toBe(true);
    expect(next.modal?.type).toBe('win');
    expect(next.modal?.canReviewBoard).toBe(true);
    expect(next.modal?.detail).toContain('Đen 22 – 14 Trắng');
    expect(next.modal?.detail).toContain('Lật nhiều nhất: 6 quân');
    expect(next.modal?.detail).toContain('1 lần mất lượt');

    const drawModal = buildResultModal({
      gameType: GAME_TYPES.OTHELLO,
      reason: 'full_board',
      winner: null,
      winnerId: null,
      myId: 'p1',
      myOthelloColor: 'B',
      stats: { counts: { B: 32, W: 32, empty: 0 }, biggestFlip: 4, passCount: 0 },
    });
    expect(drawModal.type).toBe('draw');
    expect(drawModal.canReviewBoard).toBe(true);
  });
});
