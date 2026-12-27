// Rules of 2048, following the original by Gabriele Cirulli (MIT, github.com/gabrielecirulli/2048):
// two starting tiles, 90% "2" / 10% "4", a tile merges at most once per move, a merge scores its new value.
// Pure functions: every call returns a new state, and the random generator lives in the state, so taking a
// move back and repeating it brings the same new tile instead of a second chance at a better one.

export const SIZE = 4;
export const GOAL = 2048;
export const UNDO_LIMIT = 3;

const DIRECTIONS = ['up', 'right', 'down', 'left'];

/** mulberry32: one step of a small seeded generator. Returns [number in 0..1, next seed]. */
function nextRandom(seed) {
  const next = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(next ^ (next >>> 15), 1 | next);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return [((t ^ (t >>> 14)) >>> 0) / 4294967296, next];
}

function spawn(state) {
  const taken = new Set(state.tiles.map((t) => t.r * SIZE + t.c));
  const empty = [];
  for (let i = 0; i < SIZE * SIZE; i++) if (!taken.has(i)) empty.push(i);
  if (empty.length === 0) return state;
  const [roll, afterRoll] = nextRandom(state.seed);
  const [pick, seed] = nextRandom(afterRoll);
  const cell = empty[Math.floor(pick * empty.length)];
  const tile = { id: state.nextId, value: roll < 0.9 ? 2 : 4, r: Math.floor(cell / SIZE), c: cell % SIZE, kind: 'new' };
  return { ...state, tiles: [...state.tiles, tile], nextId: state.nextId + 1, seed };
}

/**
 * `nextId` keeps counting between games, so the screen never mistakes a new tile for an old one.
 * `bestBefore` is the record this game has to beat.
 */
export function newGame(seed, nextId = 1, bestBefore = 0) {
  const empty = {
    tiles: [],
    leaving: [], // Tiles swallowed by the last move; the screen slides them under the merged tile
    score: 0,
    gained: 0,
    moves: 0,
    won: false,
    keepPlaying: false,
    over: false,
    undosLeft: UNDO_LIMIT,
    history: [],
    seed: seed | 0,
    nextId,
    bestBefore,
  };
  return spawn(spawn(empty));
}

export function canMove(tiles) {
  if (tiles.length < SIZE * SIZE) return true;
  const grid = toGrid(tiles);
  return grid.some((v, i) => (i % SIZE < SIZE - 1 && v === grid[i + 1]) || (i + SIZE < grid.length && v === grid[i + SIZE]));
}

export function isWaiting(state) {
  return state.over || (state.won && !state.keepPlaying);
}

/** Pushes all tiles to one side. */
function slide(tiles, dir, firstId) {
  const vertical = dir === 'up' || dir === 'down';
  const reverse = dir === 'right' || dir === 'down';
  const depth = (t) => (reverse ? SIZE - 1 - (vertical ? t.r : t.c) : vertical ? t.r : t.c); // Distance to the wall
  const place = (line, d) => {
    const p = reverse ? SIZE - 1 - d : d;
    return vertical ? { r: p, c: line } : { r: line, c: p };
  };
  const kept = [];
  const leaving = [];
  let nextId = firstId;
  let gained = 0;
  let moved = false;
  let best = 0;

  for (let line = 0; line < SIZE; line++) {
    const row = tiles.filter((t) => (vertical ? t.c : t.r) === line).sort((a, b) => depth(a) - depth(b));
    let slot = 0;
    let open = null; // Last tile put down, as long as it has not merged yet
    for (const t of row) {
      if (open && open.value === t.value) {
        const at = place(line, slot - 1);
        const value = t.value * 2;
        kept.pop();
        leaving.push(open, { id: t.id, value: t.value, ...at });
        kept.push({ id: nextId++, value, ...at, kind: 'merged' });
        gained += value;
        best = Math.max(best, value);
        open = null;
        moved = true;
      } else {
        if (depth(t) !== slot) moved = true;
        open = { id: t.id, value: t.value, ...place(line, slot++) };
        kept.push(open);
      }
    }
  }
  return { tiles: kept, leaving, nextId, gained, moved, best };
}

/** Returns the same object when nothing can move that way. */
export function move(state, dir) {
  if (isWaiting(state) || !DIRECTIONS.includes(dir)) return state;
  const s = slide(state.tiles, dir, state.nextId);
  if (!s.moved) return state;
  const { tiles, score, won, keepPlaying, seed } = state;
  const next = spawn({
    ...state,
    tiles: s.tiles,
    leaving: s.leaving,
    nextId: s.nextId,
    score: score + s.gained,
    gained: s.gained,
    moves: state.moves + 1,
    won: won || s.best >= GOAL,
    history: [...state.history, { tiles, score, won, keepPlaying, seed }].slice(-UNDO_LIMIT),
  });
  return { ...next, over: !canMove(next.tiles) };
}

export function canUndo(state) {
  return state.undosLeft > 0 && state.history.length > 0;
}

export function undo(state) {
  if (!canUndo(state)) return state;
  const back = state.history[state.history.length - 1];
  return {
    ...state,
    ...back,
    tiles: back.tiles.map(({ id, value, r, c }) => ({ id, value, r, c })),
    leaving: [],
    gained: 0,
    moves: state.moves + 1, // Counts screen changes, not turns: never repeats a number
    over: false,
    undosLeft: state.undosLeft - 1,
    history: state.history.slice(0, -1),
  };
}

export function keepPlaying(state) {
  return { ...state, keepPlaying: true };
}

export function toGrid(tiles) {
  const grid = Array(SIZE * SIZE).fill(0);
  for (const t of tiles) grid[t.r * SIZE + t.c] = t.value;
  return grid;
}

export function fromGrid(grid, firstId = 1) {
  const tiles = [];
  grid.forEach((value, i) => {
    if (value) tiles.push({ id: firstId + tiles.length, value, r: Math.floor(i / SIZE), c: i % SIZE });
  });
  return tiles;
}

/** Small plain object for localStorage. */
export function serialize(state) {
  const pack = ({ tiles, score, won, keepPlaying: keep, seed }) => ({ grid: toGrid(tiles), score, won, keep, seed });
  return { v: 1, ...pack(state), undosLeft: state.undosLeft, bestBefore: state.bestBefore, history: state.history.map(pack) };
}

const isGrid = (g) =>
  Array.isArray(g) &&
  g.length === SIZE * SIZE &&
  g.every((v) => v === 0 || (Number.isInteger(v) && v >= 2 && v <= 131072 && (v & (v - 1)) === 0)) &&
  g.some(Boolean);
const isPacked = (p) => Boolean(p) && isGrid(p.grid) && Number.isInteger(p.score) && p.score >= 0 && Number.isInteger(p.seed);

/** Back from `serialize`, or null when the saved data is missing or damaged. */
export function deserialize(data) {
  if (data?.v !== 1 || !isPacked(data)) return null;
  let nextId = 1;
  const unpack = (p) => {
    const tiles = fromGrid(p.grid, nextId);
    nextId += tiles.length;
    return { tiles, score: p.score, won: Boolean(p.won), keepPlaying: Boolean(p.keep), seed: p.seed };
  };
  const now = unpack(data);
  const history = (Array.isArray(data.history) ? data.history : []).filter(isPacked).slice(-UNDO_LIMIT).map(unpack);
  const undosLeft = Number.isInteger(data.undosLeft) ? Math.max(0, Math.min(UNDO_LIMIT, data.undosLeft)) : 0;
  const bestBefore = Number.isInteger(data.bestBefore) ? data.bestBefore : 0;
  return { ...now, leaving: [], gained: 0, moves: 0, over: !canMove(now.tiles), undosLeft, bestBefore, history, nextId };
}
