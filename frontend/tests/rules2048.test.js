import { describe, expect, it } from 'vitest';
import {
  GOAL,
  UNDO_LIMIT,
  canMove,
  canUndo,
  deserialize,
  fromGrid,
  isWaiting,
  keepPlaying,
  move,
  newGame,
  serialize,
  toGrid,
  undo,
} from '../src/utils/rules2048.js';

/** A game in progress on the given board. */
const at = (grid, extra = {}) => ({ ...newGame(7), tiles: fromGrid(grid, 100), nextId: 200, ...extra });
/** The board after a move, without the tile that was added. */
const settled = (state) => toGrid(state.tiles.filter((t) => t.kind !== 'new'));
const top = (...row) => [...row, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
const FULL = [2, 4, 2, 4, 4, 2, 4, 2, 2, 4, 2, 4, 4, 2, 4, 2]; // No move left

describe('2048: sliding and merging', () => {
  it.each([
    ['closes gaps', [0, 2, 0, 4], [2, 4, 0, 0], 0],
    ['merges a pair', [2, 0, 0, 2], [4, 0, 0, 0], 4],
    ['merges the pair nearest the wall', [2, 2, 2, 0], [4, 2, 0, 0], 4],
    ['merges two pairs, not all four', [2, 2, 2, 2], [4, 4, 0, 0], 8],
    ['never merges a tile twice', [4, 2, 2, 0], [4, 4, 0, 0], 4],
    ['does not merge across another tile', [2, 4, 2, 0], [2, 4, 2, 0], 0],
  ])('%s', (_, before, after, gained) => {
    const start = at(top(...before));
    const next = move(start, 'left');
    expect(settled(next)).toEqual(top(...after));
    expect(next.score - start.score).toBe(gained);
  });

  it('gives the mirrored result in all four directions', () => {
    const cells = {
      left: (line, d) => line * 4 + d,
      right: (line, d) => line * 4 + 3 - d,
      up: (line, d) => d * 4 + line,
      down: (line, d) => (3 - d) * 4 + line,
    };
    for (const [dir, cell] of Object.entries(cells)) {
      const before = Array(16).fill(0);
      const after = Array(16).fill(0);
      [2, 2, 2, 8].forEach((v, d) => (before[cell(1, d)] = v));
      [4, 2, 8, 0].forEach((v, d) => (after[cell(1, d)] = v));
      expect(settled(move(at(before), dir)), dir).toEqual(after);
    }
  });

  it('does nothing, not even add a tile, when no tile can go that way', () => {
    const start = at(top(2, 4, 0, 0));
    expect(move(start, 'left')).toBe(start);
    expect(move(start, 'up')).toBe(start);
    expect(move(start, 'sideways')).toBe(start);
  });

  it('keeps tile ids so the screen can slide them, and gives merged tiles a new one', () => {
    const start = at(top(2, 2, 8, 0));
    const next = move(start, 'left');
    expect(next.leaving.map((t) => [t.id, t.r, t.c])).toEqual([[100, 0, 0], [101, 0, 0]]);
    expect(next.tiles.find((t) => t.id === 102)).toMatchObject({ value: 8, r: 0, c: 1 });
    expect(next.tiles.find((t) => t.kind === 'merged').id).toBe(200);
  });
});

describe('2048: new tiles', () => {
  it('starts with two tiles in different cells', () => {
    for (let seed = 0; seed < 300; seed++) expect(toGrid(newGame(seed).tiles).filter(Boolean)).toHaveLength(2);
  });

  it('adds about 90% twos, spread over every cell', () => {
    const cells = Array(16).fill(0);
    let fours = 0;
    const games = 8000;
    for (let i = 0; i < games; i++) {
      for (const t of newGame(i * 7919).tiles) {
        cells[t.r * 4 + t.c]++;
        if (t.value === 4) fours++;
      }
    }
    expect(fours / (games * 2)).toBeGreaterThan(0.085);
    expect(fours / (games * 2)).toBeLessThan(0.115);
    for (const n of cells) expect(Math.abs(n / 1000 - 1)).toBeLessThan(0.15);
  });
});

describe('2048: end of the game', () => {
  it('knows when no move is left', () => {
    expect(canMove(fromGrid(FULL))).toBe(false);
    expect(canMove(fromGrid(FULL.with(15, 4)))).toBe(true); // Pair at the right edge
    expect(canMove(fromGrid(FULL.with(15, 0)))).toBe(true);
    // The end of one row and the start of the next are not neighbours
    expect(canMove(fromGrid([2, 4, 8, 16, 16, 8, 4, 2, 2, 4, 8, 16, 16, 8, 4, 2]))).toBe(false);
  });

  it('ends as soon as the new tile fills the last cell without a pair', () => {
    // Sliding left leaves the last cell for the new tile: a 2 or a 4 next to 16 and 32 is stuck
    const grid = [2, 4, 8, 16, 16, 8, 4, 2, 2, 4, 8, 16, 0, 8, 64, 32];
    const next = move(at(grid), 'left');
    expect(next.tiles).toHaveLength(16);
    expect(next.over).toBe(true);
    expect(move(next, 'right')).toBe(next);
  });

  it('stops at 2048 until the player chooses to go on, and does not ask again', () => {
    const won = move(at(top(1024, 1024, 0, 0)), 'left');
    expect(won).toMatchObject({ won: true, over: false, score: GOAL });
    expect(isWaiting(won)).toBe(true);
    expect(move(won, 'right')).toBe(won);
    const on = keepPlaying(won);
    expect(isWaiting(on)).toBe(false);
    expect(isWaiting(move(on, 'right'))).toBe(false);
  });
});

describe('2048: winning on the last possible move', () => {
  it('counts as won and over at once', () => {
    const s = move(at([2, 4, 8, 16, 16, 8, 4, 2, 2, 4, 8, 16, 1024, 1024, 64, 32]), 'left');
    expect(s).toMatchObject({ won: true, keepPlaying: false, over: true });
  });
});

describe('2048: taking moves back', () => {
  it('restores board and score, and the same move then brings the same tile', () => {
    const start = at(top(2, 2, 4, 0));
    const next = move(start, 'left');
    const back = undo(next);
    expect(toGrid(back.tiles)).toEqual(toGrid(start.tiles));
    expect(back.score).toBe(start.score);
    expect(toGrid(move(back, 'left').tiles)).toEqual(toGrid(next.tiles));
  });

  it('works three times per game, also after the game is over', () => {
    let s = at(top(2, 0, 0, 0));
    for (const dir of ['right', 'left', 'right', 'left', 'right', 'left']) s = move(s, dir);
    s = { ...s, over: true };
    for (let i = 0; i < UNDO_LIMIT; i++) {
      expect(canUndo(s)).toBe(true);
      s = undo(s);
      expect(s.over).toBe(false);
    }
    s = move(move(s, 'right'), 'left');
    expect(s.history.length).toBeGreaterThan(0);
    expect(canUndo(s)).toBe(false);
    expect(undo(s)).toBe(s);
  });

  it('never reuses a tile id', () => {
    const next = move(at(top(2, 2, 0, 0)), 'left');
    const seen = new Set(next.tiles.map((t) => t.id));
    const added = move(undo(next), 'left').tiles.filter((t) => t.kind);
    expect(added.some((t) => seen.has(t.id))).toBe(false);
  });
});

describe('2048: saving', () => {
  it('continues a saved game exactly, undo included', () => {
    let s = newGame(42);
    for (const dir of ['left', 'up', 'right', 'down', 'left', 'up']) s = move(s, dir);
    const loaded = deserialize(JSON.parse(JSON.stringify(serialize(s))));
    expect(toGrid(loaded.tiles)).toEqual(toGrid(s.tiles));
    expect(loaded.score).toBe(s.score);
    expect(toGrid(undo(loaded).tiles)).toEqual(toGrid(undo(s).tiles));
    const dir = ['left', 'up', 'right', 'down'].find((d) => move(s, d) !== s);
    expect(toGrid(move(loaded, dir).tiles)).toEqual(toGrid(move(s, dir).tiles));
    const ids = [...loaded.tiles, ...loaded.history.flatMap((h) => h.tiles)].map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(loaded.nextId).toBeGreaterThan(Math.max(...ids));
  });

  it('remembers the record to beat', () => {
    const s = move(newGame(42, 1, 500), 'left');
    expect(deserialize(serialize(s)).bestBefore).toBe(500);
    expect(undo(s).bestBefore).toBe(500);
    expect(deserialize({ ...serialize(s), bestBefore: 'x' }).bestBefore).toBe(0);
  });

  it('refuses damaged data', () => {
    const good = serialize(newGame(1));
    for (const bad of [
      null,
      {},
      'x',
      { ...good, v: 2 },
      { ...good, grid: [2, 2] },
      { ...good, grid: good.grid.with(0, 3) },
      { ...good, grid: Array(16).fill(0) },
      { ...good, score: 'NaN' },
      { ...good, seed: null },
    ]) {
      expect(deserialize(bad)).toBeNull();
    }
    expect(deserialize({ ...good, history: 'oops', undosLeft: 99 })).toMatchObject({ history: [], undosLeft: UNDO_LIMIT });
  });
});

describe('2048: whole games', () => {
  it('keeps every rule over 200 played games', () => {
    const dirs = ['left', 'down', 'right', 'up'];
    const sum = (tiles) => tiles.reduce((n, t) => n + t.value, 0);
    for (let seed = 0; seed < 200; seed++) {
      let s = newGame(seed);
      let turns = 0;
      const broken = []; // Collected instead of one expect() per turn, which took seconds
      while (!s.over && !broken.length) {
        if (isWaiting(s)) s = keepPlaying(s);
        let next = s;
        for (const d of dirs) if (next === s) next = move(s, d);
        if (next === s) broken.push('stuck without being over');
        else if (sum(next.tiles) !== sum(s.tiles) + next.tiles.find((t) => t.kind === 'new').value) broken.push('sum');
        else if (new Set(next.tiles.map((t) => t.r * 4 + t.c)).size !== next.tiles.length) broken.push('two tiles in one cell');
        s = next;
        turns++;
      }
      expect(broken, `seed ${seed}`).toEqual([]);
      expect(turns).toBeGreaterThan(15);
      expect(dirs.every((d) => move({ ...s, over: false }, d).tiles === s.tiles)).toBe(true);
    }
  });
});
