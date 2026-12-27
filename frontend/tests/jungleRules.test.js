import { describe, expect, it } from 'vitest';
import { OPPONENTS, Search, chooseMove, quickMove } from '../shared/jungleAI.js';
import {
  CAT, DENS, DOG, ELEPHANT, LEOPARD, LION, QUIET_LIMIT, RAT, SQUARES, TIGER, TRAP_OF, WATER, WOLF,
  aboutAnimal, applyEvent, at, canEat, createBoard, createMatch, eventMs, legalMoves, movesFrom, piece, playMove, pointsOf, rankOf, reachable, sideOf, squaresInDanger, viewOf,
} from '../shared/jungleRules.js';

/** put({ '4,0': [side, rank] }) */
function put(pieces, turn = 0) {
  const board = new Array(SQUARES).fill(0);
  for (const [where, [side, rank]] of Object.entries(pieces)) {
    const [r, c] = where.split(',').map(Number);
    board[at(r, c)] = piece(side, rank);
  }
  return createMatch({ board, turn });
}
const go = (match, from, to) => playMove(match, at(...from), at(...to));

describe('the board', () => {
  it('starts with eight animals each, the same for both when turned around', () => {
    const board = createBoard();
    for (const side of [0, 1]) expect(board.filter((p) => p && sideOf(p) === side).map(rankOf).sort()).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    board.forEach((p, sq) => expect(p ? rankOf(p) : 0).toBe(board[62 - sq] ? rankOf(board[62 - sq]) : 0));
    expect(rankOf(board[at(8, 6)])).toBe(LION);
    expect(rankOf(board[at(8, 0)])).toBe(TIGER);
    expect(rankOf(board[at(6, 0)])).toBe(ELEPHANT);
    expect(rankOf(board[at(6, 6)])).toBe(RAT);
  });

  it('has two lakes of six squares, two dens and three traps each', () => {
    expect(WATER.filter(Boolean)).toHaveLength(12);
    expect(TRAP_OF.filter((s) => s === 0)).toHaveLength(3);
    expect(TRAP_OF.filter((s) => s === 1)).toHaveLength(3);
    expect(DENS).toEqual([at(8, 3), at(0, 3)]);
  });
});

describe('who eats whom', () => {
  it('stronger or equal eats weaker, except between rat and elephant', () => {
    for (let h = 1; h <= 8; h++) {
      for (let p = 1; p <= 8; p++) {
        const m = put({ '2,0': [0, h], '2,1': [1, p] });
        const want = h === RAT && p === ELEPHANT ? true : h === ELEPHANT && p === RAT ? false : h >= p;
        expect(canEat(m.board, at(2, 0), at(2, 1)), `${h} eats ${p}`).toBe(want);
      }
    }
    expect([WOLF < DOG, DOG < LEOPARD, CAT < WOLF]).toEqual([true, true, true]);
  });

  it('nobody eats across the bank; two rats in the water can', () => {
    const wet = put({ '3,1': [0, RAT], '3,0': [1, ELEPHANT], '2,1': [1, CAT], '3,2': [1, RAT] });
    expect(canEat(wet.board, at(3, 1), at(3, 0))).toBe(false);
    expect(canEat(wet.board, at(2, 1), at(3, 1))).toBe(false);
    expect(canEat(wet.board, at(3, 1), at(3, 2))).toBe(true);
  });

  it('anybody eats an animal caught in their own trap, but not one in the trap of the other side', () => {
    const mine = put({ '7,3': [1, ELEPHANT], '6,3': [0, CAT] });
    expect(canEat(mine.board, at(6, 3), at(7, 3))).toBe(true);
    const theirs = put({ '1,3': [1, LION], '2,3': [0, CAT] });
    expect(canEat(theirs.board, at(2, 3), at(1, 3))).toBe(false);
    const rat = put({ '7,3': [1, RAT], '6,3': [0, ELEPHANT] });
    expect(canEat(rat.board, at(6, 3), at(7, 3))).toBe(true);
  });
});

describe('moving', () => {
  it('one square straight; only the rat swims; nobody enters their own den', () => {
    const m = put({ '2,1': [0, DOG], '6,1': [0, RAT], '8,2': [0, WOLF], '0,0': [1, CAT] });
    expect(reachable(m.board, at(2, 1)).sort((a, b) => a - b)).toEqual([at(1, 1), at(2, 0), at(2, 2)]);
    expect(reachable(m.board, at(6, 1))).toContain(at(5, 1));
    expect(reachable(m.board, at(8, 2))).not.toContain(at(8, 3));
  });

  it('lion and tiger leap both ways, never over a rat, and eat where they land', () => {
    for (const cat of [LION, TIGER]) {
      const m = put({ '6,1': [0, cat], '2,1': [1, LEOPARD], '4,3': [0, cat] });
      expect(reachable(m.board, at(6, 1))).toContain(at(2, 1));
      expect(reachable(m.board, at(4, 3))).toEqual(expect.arrayContaining([at(4, 0), at(4, 6)]));
      for (const [r, side] of [[3, 0], [4, 1], [5, 0]]) {
        const blocked = put({ '6,1': [0, cat], [`${r},1`]: [side, RAT] });
        expect(reachable(blocked.board, at(6, 1))).not.toContain(at(2, 1));
      }
    }
    expect(reachable(put({ '6,1': [0, TIGER], '2,1': [1, LION] }).board, at(6, 1))).not.toContain(at(2, 1));
    expect(reachable(put({ '6,1': [0, LEOPARD] }).board, at(6, 1))).not.toContain(at(2, 1));
  });

  it('refuses the wrong turn, other people\'s animals, empty squares and nonsense', () => {
    const m = createMatch();
    expect(go(m, [2, 0], [3, 0]).error).toBeTruthy();
    expect(go(m, [5, 3], [4, 3]).error).toBeTruthy();
    expect(go(m, [6, 0], [4, 0]).error).toBeTruthy();
    expect(playMove(m, -1, 900).error).toBeTruthy();
    expect(m.n).toBe(0);
    expect(go(m, [6, 0], [5, 0]).ok).toBe(true);
    expect(m.turn).toBe(1);
  });

  it('tells what happened, and the page can play it back', () => {
    const m = put({ '6,1': [0, LION], '2,1': [1, WOLF], '0,0': [1, CAT] });
    const before = viewOf(m);
    const { event } = go(m, [6, 1], [2, 1]);
    expect(event).toMatchObject({ t: 'move', side: 0, leap: true, prey: piece(1, WOLF) });
    expect(eventMs(event)).toBeGreaterThan(eventMs({ t: 'move' }));
    const after = applyEvent(before, event);
    expect(after.board).toEqual(m.board);
    expect(after.taken).toEqual([[piece(1, WOLF)], []]);
    expect(before.board[at(2, 1)]).toBe(piece(1, WOLF)); // The view before is left alone
    expect(viewOf(m).seen).toBeUndefined();
  });
});

describe('the end', () => {
  it('the den, the last animal, or nowhere to go', () => {
    const den = put({ '1,3': [0, CAT], '5,0': [1, LION] });
    go(den, [1, 3], [0, 3]);
    expect(den.over).toEqual({ winner: 0, how: 'den' });
    expect(legalMoves(den)).toEqual([]);
    expect(go(den, [5, 0], [6, 0]).error).toBeTruthy();

    const wiped = put({ '2,0': [0, DOG], '2,1': [1, CAT] });
    go(wiped, [2, 0], [2, 1]);
    expect(wiped.over).toEqual({ winner: 0, how: 'wiped' });

    const stuck = put({ '0,0': [1, CAT], '1,0': [0, DOG], '0,2': [0, DOG] });
    go(stuck, [0, 2], [0, 1]);
    expect(stuck.over).toEqual({ winner: 0, how: 'stuck' });
  });

  it('forbids bringing back the same position a third time, then lets the game go on', () => {
    const m = put({ '8,0': [0, DOG], '0,0': [1, DOG] });
    const round = [[[8, 0], [7, 0]], [[0, 0], [1, 0]], [[7, 0], [8, 0]], [[1, 0], [0, 0]]];
    for (let i = 0; i < 7; i++) expect(go(m, ...round[i % 4]).ok).toBe(true);
    expect(m.banned).toEqual([[at(1, 0), at(0, 0)]]);
    expect(movesFrom(m, at(1, 0))).not.toContain(at(0, 0));
    expect(go(m, [1, 0], [0, 0]).error).toMatch(/lặp lại/);
    expect(go(m, [1, 0], [2, 0]).ok).toBe(true);
  });

  it('counts the eaten animals when nobody eats for a long time', () => {
    const play = (taken) => {
      const m = put({ '8,0': [0, DOG], '0,0': [1, DOG] });
      m.taken = taken;
      m.quiet = QUIET_LIMIT - 1;
      go(m, [8, 0], [7, 0]);
      return m.over;
    };
    expect(play([[], []])).toEqual({ winner: null, how: 'quiet' });
    expect(play([[piece(1, CAT)], [piece(0, LION)]])).toEqual({ winner: 1, how: 'quiet' });
    expect(play([[piece(1, ELEPHANT)], [piece(0, LION)]])).toEqual({ winner: 0, how: 'quiet' });
    expect(pointsOf([piece(1, ELEPHANT), piece(1, RAT)])).toBe(9);
  });
});

describe('the computer', () => {
  /** A game of random moves; `each` sees every position. */
  function wander(seed, each) {
    let s = seed;
    const random = () => (s = (s * 16807) % 2147483647) / 2147483647;
    const m = createMatch();
    while (!m.over && m.n < 160) {
      each(m);
      const moves = legalMoves(m);
      const eat = moves.filter(([, to]) => m.board[to]);
      const pick = eat.length && random() < 0.6 ? eat : moves;
      playMove(m, ...pick[Math.floor(random() * pick.length)]);
    }
  }

  it('knows exactly the same moves as the rules, and undoes them without a trace', () => {
    for (let seed = 1; seed <= 12; seed++) {
      wander(seed, (m) => {
        const s = new Search(m, 64);
        const mine = s.generate().sort((a, b) => a - b);
        const rules = [];
        m.board.forEach((p, from) => p && sideOf(p) === m.turn && reachable(m.board, from).forEach((to) => rules.push(from * 64 + to)));
        expect(mine).toEqual(rules.sort((a, b) => a - b));
        const before = [s.h1, s.h2, ...s.score, ...s.count, s.board.join()];
        for (const move of mine) s.unmake(move >> 6, move & 63, s.make(move >> 6, move & 63));
        expect([s.h1, s.h2, ...s.score, ...s.count, s.board.join()]).toEqual(before);
      });
    }
  });

  it('only makes legal moves, at every strength', () => {
    wander(77, (m) => {
      if (m.n % 12) return;
      for (const level of OPPONENTS) {
        const { from, to } = chooseMove(m, { ...level, depth: Math.min(4, level.depth), ms: 30 });
        expect(movesFrom(m, from)).toContain(to);
      }
      expect(quickMove(m)).toBeTruthy();
    });
  });

  it('walks into an open den, stops others from doing so, and does not give the lion away', () => {
    const strong = { depth: 4, ms: 2000, slip: 0 };
    const win = put({ '1,3': [0, CAT], '2,0': [1, LION], '4,0': [0, DOG] });
    expect(chooseMove(win, strong)).toMatchObject({ from: at(1, 3), to: at(0, 3) });
    const guard = put({ '7,3': [1, CAT], '6,3': [0, DOG], '4,3': [0, LION], '0,0': [1, WOLF] });
    expect(chooseMove(guard, strong)).toMatchObject({ from: at(6, 3), to: at(7, 3) });
    const careful = put({ '4,0': [0, LION], '3,0': [1, ELEPHANT], '8,2': [0, WOLF], '0,0': [1, CAT] });
    const m = chooseMove(careful, strong);
    playMove(careful, m.from, m.to);
    expect(squaresInDanger(careful.board, 0)).toEqual([]);
  });

  it('gets stronger from one opponent to the next', () => {
    const force = OPPONENTS.map((o) => o.depth * 1000 - o.slip);
    expect(force).toEqual([...force].sort((a, b) => a - b));
    expect(OPPONENTS).toHaveLength(8);
  });
});

it('has a line about every animal', () => {
  for (let rank = 1; rank <= 8; rank++) expect(aboutAnimal(rank).length).toBeGreaterThan(8);
});
