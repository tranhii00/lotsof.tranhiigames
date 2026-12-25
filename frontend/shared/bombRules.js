// Grid rules shared by the server simulation and the client's movement prediction
import { BOMB_CONFIG } from './protocol.js';

const { COLS, ROWS } = BOMB_CONFIG;
const EPS = 1e-6;

export const FLOOR = '.';
export const PILLAR = '#';
export const CRATE = 'x';
export const STONE = 'S'; // Fell during sudden death

export const ITEM_KINDS = ['bomb', 'fire', 'speed', 'kick', 'shield'];

// Direction codes used on the wire: 0 = standing still
export const UP = 1;
export const RIGHT = 2;
export const DOWN = 3;
export const LEFT = 4;
export const DIRS = [
  { x: 0, y: 0 },
  { x: 0, y: -1 },
  { x: 1, y: 0 },
  { x: 0, y: 1 },
  { x: -1, y: 0 },
];

export const cellIndex = (c, r) => r * COLS + c;

/** grid is a string or an array of cell characters; everything outside the board is solid. */
export function cellAt(grid, c, r) {
  return c >= 0 && r >= 0 && c < COLS && r < ROWS ? grid[cellIndex(c, r)] : PILLAR;
}

/** A bomb between two cells (kicked) covers both of them. */
export function bombCovers(bomb, c, r) {
  return Math.abs(bomb.x - c) < 0.99 && Math.abs(bomb.y - r) < 0.99;
}

export function walkSpeed(speedLevel) {
  return BOMB_CONFIG.BASE_SPEED + BOMB_CONFIG.SPEED_STEP * speedLevel;
}

/**
 * Where a walker heading in direction d goes next: the center of a neighboring cell, or null if stuck.
 * Walkers are always centered on at least one axis, so they can never clip a corner. Turning between
 * two cells first slides to whichever opening is there, which makes corners forgiving.
 */
function nextStop(p, d, grid, bombs) {
  const dir = DIRS[d];
  if (!d || !dir) return null;
  const along = dir.x ? 'x' : 'y';
  const across = dir.x ? 'y' : 'x';
  const at = (alongPos, line) => (dir.x ? [alongPos, line] : [line, alongPos]);
  const open = (cell) => cellAt(grid, cell[0], cell[1]) === FLOOR;
  const free = (cell) => open(cell) && !bombs.some((b) => bombCovers(b, cell[0], cell[1]));

  const line = Math.round(p[across]);
  const off = p[across] - line;
  const here = Math.round(p[along]);
  const step = dir[along];

  if (Math.abs(off) > EPS) {
    const canTurnAt = (ln) => open(at(here, ln)) && free(at(here + step, ln));
    if (canTurnAt(line)) return { axis: across, target: line };
    const other = line + Math.sign(off);
    if (1 - Math.abs(off) <= BOMB_CONFIG.TURN_ASSIST && canTurnAt(other)) {
      return { axis: across, target: other };
    }
    return null;
  }

  // Between two cells the body already overlaps the one ahead, so a bomb there does not trap anyone
  if (Math.abs(p[along] - here) > EPS) {
    const target = step > 0 ? Math.ceil(p[along]) : Math.floor(p[along]);
    return open(at(target, line)) ? { axis: along, target } : null;
  }
  return free(at(here + step, line)) ? { axis: along, target: here + step } : null;
}

export function canBombEnter(bomb, c, r, grid, bombs, players) {
  return (
    cellAt(grid, c, r) === FLOOR &&
    !bombs.some((b) => b !== bomb && bombCovers(b, c, r)) &&
    !players.some((p) => p.alive && Math.abs(p.x - c) < 1 && Math.abs(p.y - r) < 1)
  );
}

/** The bomb p would kick by pushing in direction d, or null. Standing a bit off its line is fine. */
export function findKick(p, d, grid, bombs, players) {
  const dir = DIRS[d];
  if (!p.kick || !d || !dir || !Number.isInteger(dir.x ? p.x : p.y)) return null;
  const c = Math.round(p.x) + dir.x;
  const r = Math.round(p.y) + dir.y;
  const bomb = bombs.find((b) => !b.slide && b.x === c && b.y === r);
  return bomb && canBombEnter(bomb, c + dir.x, r + dir.y, grid, bombs, players) ? bomb : null;
}

/**
 * Move p = { x, y } up to dist cells. d is the wanted direction; d2 is a second held direction used
 * while d is blocked, so holding two keys turns at the next opening.
 * kick(dir) goes first, so nobody slips around a bomb they push against; true stops p there.
 * Returns the direction actually walked (0 = did not move).
 */
export function walk(p, d, d2, dist, grid, bombs, kick = null) {
  let left = dist;
  let walked = 0;
  for (let i = 0; i < 6 && left > EPS; i++) {
    if (kick?.(d)) break;
    let used = d;
    let stop = nextStop(p, d, grid, bombs);
    if (!stop) {
      if (kick?.(d2)) break;
      used = d2;
      stop = nextStop(p, d2, grid, bombs);
    }
    if (!stop) break;
    const gap = stop.target - p[stop.axis];
    const move = Math.min(Math.abs(gap), left);
    p[stop.axis] = move >= Math.abs(gap) - EPS ? stop.target : p[stop.axis] + Math.sign(gap) * move;
    left -= move;
    walked = used;
  }
  return walked;
}

/** Flame reach in each direction [up, right, down, left], plus the crates it breaks. */
export function computeBlast(grid, c, r, range) {
  const cells = [[c, r]];
  const broken = [];
  const arms = [UP, RIGHT, DOWN, LEFT].map((d) => {
    for (let i = 1; i <= range; i++) {
      const cc = c + DIRS[d].x * i;
      const rr = r + DIRS[d].y * i;
      const cell = cellAt(grid, cc, rr);
      if (cell === PILLAR || cell === STONE) return i - 1;
      cells.push([cc, rr]);
      if (cell === CRATE) {
        broken.push([cc, rr]);
        return i;
      }
    }
    return range;
  });
  return { arms, cells, broken };
}

/**
 * Sudden death order: a spiral from the edge inwards, dropping one stone and its mirror image at a
 * time so no corner is punished first. Pillars never change, so any snapshot gives the same plan.
 */
export function buildStonePlan(grid) {
  const seen = new Set();
  const plan = [];
  let [x0, y0, x1, y1] = [0, 0, COLS - 1, ROWS - 1];
  const spiral = [];
  while (x0 <= x1 && y0 <= y1) {
    for (let c = x0; c <= x1; c++) spiral.push([c, y0]);
    for (let r = y0 + 1; r <= y1; r++) spiral.push([x1, r]);
    if (y1 > y0) for (let c = x1 - 1; c >= x0; c--) spiral.push([c, y1]);
    if (x1 > x0) for (let r = y1 - 1; r > y0; r--) spiral.push([x0, r]);
    x0++;
    y0++;
    x1--;
    y1--;
  }
  for (const [c, r] of spiral) {
    const group = [];
    for (const [cc, rr] of [[c, r], [COLS - 1 - c, ROWS - 1 - r]]) {
      const idx = cellIndex(cc, rr);
      if (seen.has(idx)) continue;
      seen.add(idx);
      if (cellAt(grid, cc, rr) !== PILLAR) group.push([cc, rr]);
    }
    if (group.length > 0) plan.push(group);
  }
  return plan;
}
