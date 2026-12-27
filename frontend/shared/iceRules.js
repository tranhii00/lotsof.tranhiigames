// Ice and fruit rules shared by the server and the client's prediction. Walking comes from the bomb game.
import { ICE_CONFIG } from './protocol.js';
import { DIRS, FLOOR, cellAt, cellIndex } from './bombRules.js';

const { COLS, ROWS } = ICE_CONFIG;
const EPS = 1e-6;

export const ICE = 'i';
export const ROCK = '#';
export const HOUSE = 'H';

export const ICE_MODES = ['coop', 'hunt', 'ffa'];

/** still = stays put; kiwi hops around; pine runs away; cherry jumps to another place. */
export const STILL_FRUITS = ['banana', 'grape', 'melon', 'orange', 'berry'];
export const MOVING_FRUITS = ['kiwi', 'pine', 'cherry'];
export const FRUIT_NAMES = {
  banana: 'Chuối',
  grape: 'Nho',
  melon: 'Dưa hấu',
  orange: 'Cam',
  berry: 'Dâu',
  kiwi: 'Kiwi',
  pine: 'Dứa',
  cherry: 'Cherry',
};
export const fruitPoints = (mode, kind) => (mode !== 'coop' && MOVING_FRUITS.includes(kind) ? 2 : 1);

export const MOB_NAMES = {
  yeti: 'Tuyết Lông',
  ram: 'Cừu Lơ Ngơ',
  drill: 'Chuột Khoan',
  bat: 'Dơi Tuyết',
  roller: 'Nhím Lăn',
};

/** Does a body at (x, y) stand in cell (c, r), even a little? */
export const touchesCell = (body, c, r) => Math.abs(body.x - c) < 0.95 && Math.abs(body.y - r) < 0.95;

/** The cell a walker counts as standing in when looking in direction d: the last one the body reaches into. */
export function footCell(p, d) {
  const dir = DIRS[d];
  const snap = (v, step) => (step > 0 ? Math.ceil(v - EPS) : step < 0 ? Math.floor(v + EPS) : Math.round(v));
  return { c: snap(p.x, dir.x), r: snap(p.y, dir.y) };
}

/**
 * What the button does from cell (c, r) looking in direction d: breaks the row of ice in front, or fills
 * the free cells in front with ice until something is in the way.
 * hot: Set of cells where ice melts. isTaken(c, r): somebody stands there. smash: break one block only.
 */
export function iceLine(grid, hot, isTaken, { c, r, d }, smash = false) {
  const dir = DIRS[d];
  const cells = [];
  if (!d || !dir) return { make: false, cells };
  let cc = c + dir.x;
  let rr = r + dir.y;
  const make = cellAt(grid, cc, rr) === FLOOR;
  if (make && smash) return { make, cells };
  const fits = make
    ? () => cellAt(grid, cc, rr) === FLOOR && !hot.has(cellIndex(cc, rr)) && !isTaken(cc, rr)
    : () => cellAt(grid, cc, rr) === ICE;
  while (fits()) {
    cells.push([cc, rr]);
    if (smash) break;
    cc += dir.x;
    rr += dir.y;
  }
  return { make, cells };
}

/** grid with one ice line applied; works on strings and arrays and returns the same kind. */
export function withLine(grid, { make, cells }) {
  const out = [...grid];
  for (const [c, r] of cells) out[cellIndex(c, r)] = make ? ICE : FLOOR;
  return typeof grid === 'string' ? out.join('') : out;
}

export const allCells = Array.from({ length: COLS * ROWS }, (_, i) => [i % COLS, Math.floor(i / COLS)]);

/**
 * Cheapest way from one cell to everywhere. cost(c, r, cell) = price of stepping there, Infinity = closed.
 * Returns { dist, from } indexed by cell; from holds the direction taken into each cell.
 */
export function spread(grid, start, cost, limit = Infinity) {
  const dist = new Float64Array(COLS * ROWS).fill(Infinity);
  const from = new Uint8Array(COLS * ROWS);
  const open = [];
  for (const [c, r] of start) {
    dist[cellIndex(c, r)] = 0;
    open.push([c, r]);
  }
  const queued = new Uint8Array(COLS * ROWS);
  while (open.length > 0) {
    const [c, r] = open.shift();
    const i = cellIndex(c, r);
    queued[i] = 0;
    for (let d = 1; d <= 4; d++) {
      const cc = c + DIRS[d].x;
      const rr = r + DIRS[d].y;
      if (cc < 0 || rr < 0 || cc >= COLS || rr >= ROWS) continue;
      const j = cellIndex(cc, rr);
      const next = dist[i] + cost(cc, rr, grid[j]);
      if (next >= dist[j] - 1e-9 || next > limit) continue;
      dist[j] = next;
      from[j] = d;
      if (!queued[j]) {
        queued[j] = 1;
        open.push([cc, rr]);
      }
    }
  }
  return { dist, from };
}

/** First step of the way found by spread() to cell (c, r); 0 when already there or unreachable. */
export function firstStep({ dist, from }, c, r) {
  let i = cellIndex(c, r);
  if (!Number.isFinite(dist[i])) return 0;
  let d = 0;
  while (dist[i] > 0) {
    d = from[i];
    i -= DIRS[d].x + DIRS[d].y * COLS;
  }
  return d;
}
