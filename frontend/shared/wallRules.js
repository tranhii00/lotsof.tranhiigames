// Cờ Chặn Tường: rules shared by the server, the page and the computer players. The idea is the board game Quoridor.
//
// A square is one number, row * size + column; row 0 is the far edge. A fence is two squares long and lies in the
// grooves. It has one number as well: (vertical ? k * k : 0) + row * k + column with k = size - 1, where row and
// column name the crossing of grooves in its middle (the crossing right below square row, column).

export const WALL_MODES = ['race', 'crown'];
export const WALL_SIZES = [9, 7];
/** Fences each, by board size and number of players. */
export const FENCES = { 9: { 2: 10, 3: 7, 4: 5 }, 7: { 2: 7, 3: 5, 4: 4 } };
export const MAX_TIMEOUTS = 3;
/** Moves per player after which whoever is closest wins: two stubborn people could dance forever. */
export const MAX_ROUNDS = 70;
export const FAR = 999;

/** Edges in turn order, clockwise: 0 near, 1 left, 2 far, 3 right. */
const SIDES = { 1: [0], 2: [0, 2], 3: [0, 1, 2], 4: [0, 1, 2, 3] };

export const rowOf = (cell, size) => Math.floor(cell / size);
export const colOf = (cell, size) => cell % size;

export function startCell(side, size) {
  const mid = (size - 1) / 2;
  return [(size - 1) * size + mid, mid * size, mid, mid * size + size - 1][side];
}

export function isGoal(view, id, cell) {
  const { size, mode } = view.settings;
  if (mode === 'crown') return cell === (size * size - 1) / 2;
  const side = view.sides[id];
  if (side === 0) return cell < size;
  if (side === 1) return cell % size === size - 1;
  if (side === 2) return cell >= size * (size - 1);
  return cell % size === 0;
}

// ── Fences ──────────────────────────────────────────────────────

export const fenceId = (r, c, vertical, size) => (vertical ? (size - 1) ** 2 : 0) + r * (size - 1) + c;
export const fenceCount = (size) => 2 * (size - 1) ** 2;

export function fenceAt(id, size) {
  const k = size - 1;
  const vertical = id >= k * k;
  const n = vertical ? id - k * k : id;
  return { r: Math.floor(n / k), c: n % k, vertical };
}

/** The same fence turned by 90 degrees around its middle. */
export const turned = (id, size) => (id + (size - 1) ** 2) % fenceCount(size);

/**
 * Which steps are blocked: down[cell] is 1 when a fence lies below that square, right[cell] when one stands to its
 * right. taken holds the numbers of all fences.
 */
export function gridOf(fences, size) {
  const grid = { size, down: new Uint8Array(size * size), right: new Uint8Array(size * size), taken: new Uint8Array(fenceCount(size)) };
  for (const f of fences) setFence(grid, typeof f === 'number' ? f : f.id, 1);
  return grid;
}

export function setFence(grid, id, on) {
  const { size, down, right, taken } = grid;
  const { r, c, vertical } = fenceAt(id, size);
  const cell = r * size + c;
  taken[id] = on;
  if (vertical) {
    right[cell] = on;
    right[cell + size] = on;
  } else {
    down[cell] = on;
    down[cell + 1] = on;
  }
}

/** Does it overlap or cross a fence that is already there? */
export function fenceFits(grid, id) {
  const { size, down, right, taken } = grid;
  if (taken[turned(id, size)]) return false;
  const { r, c, vertical } = fenceAt(id, size);
  const cell = r * size + c;
  return vertical ? !right[cell] && !right[cell + size] : !down[cell] && !down[cell + 1];
}

/** The neighbour in one direction (0 up, 1 right, 2 down, 3 left), or -1 behind a fence or the edge. */
export function step(grid, cell, dir) {
  const { size, down, right } = grid;
  if (dir === 0) return cell >= size && !down[cell - size] ? cell - size : -1;
  if (dir === 1) return cell % size < size - 1 && !right[cell] ? cell + 1 : -1;
  if (dir === 2) return cell < size * (size - 1) && !down[cell] ? cell + size : -1;
  return cell % size > 0 && !right[cell - 1] ? cell - 1 : -1;
}

/** Can a fence there cut anything off? Only one that touches others or the edge in two of its three places can. */
export function mayCut(grid, id) {
  const { size, taken } = grid;
  const k = size - 1;
  const { r, c, vertical } = fenceAt(id, size);
  const has = (rr, cc, v) => rr >= 0 && cc >= 0 && rr < k && cc < k && taken[(v ? k * k : 0) + rr * k + cc] === 1;
  let touches = 0;
  if (vertical) {
    if (r === 0 || has(r - 1, c, false) || has(r - 1, c - 1, false) || has(r - 1, c + 1, false) || has(r - 2, c, true)) touches += 1;
    if (r === k - 1 || has(r + 1, c, false) || has(r + 1, c - 1, false) || has(r + 1, c + 1, false) || has(r + 2, c, true)) touches += 1;
    if (has(r, c - 1, false) || has(r, c + 1, false)) touches += 1;
  } else {
    if (c === 0 || has(r, c - 1, true) || has(r - 1, c - 1, true) || has(r + 1, c - 1, true) || has(r, c - 2, false)) touches += 1;
    if (c === k - 1 || has(r, c + 1, true) || has(r - 1, c + 1, true) || has(r + 1, c + 1, true) || has(r, c + 2, false)) touches += 1;
    if (has(r - 1, c, true) || has(r + 1, c, true)) touches += 1;
  }
  return touches >= 2;
}

// ── Ways ────────────────────────────────────────────────────────

/** Steps from every square to the goal of one player; other pawns do not count. FAR where there is no way. */
export function distances(view, grid, id) {
  const { size } = grid;
  const dist = new Int16Array(size * size).fill(FAR);
  const queue = [];
  for (let cell = 0; cell < size * size; cell++) {
    if (!isGoal(view, id, cell)) continue;
    dist[cell] = 0;
    queue.push(cell);
  }
  for (let i = 0; i < queue.length; i++) {
    const cell = queue[i];
    for (let dir = 0; dir < 4; dir++) {
      const next = step(grid, cell, dir);
      if (next < 0 || dist[next] !== FAR) continue;
      dist[next] = dist[cell] + 1;
      queue.push(next);
    }
  }
  return dist;
}

/** A shortest way as a list of squares, starting where the pawn stands. */
export function wayOf(view, grid, id) {
  const dist = distances(view, grid, id);
  const way = [view.pawns[id]];
  while (dist[way.at(-1)] > 0 && dist[way.at(-1)] !== FAR) {
    const here = way.at(-1);
    // Straight on where that is as good as turning
    const back = way.length > 1 ? here - way.at(-2) : 0;
    const options = [0, 1, 2, 3].map((dir) => step(grid, here, dir)).filter((n) => n >= 0 && dist[n] === dist[here] - 1);
    way.push(options.find((n) => n - here === back) ?? options[0]);
  }
  return way;
}

export const alive = (view) => view.order.filter((id) => !view.quit[id]);

/** Everybody's steps to go: { id: number }. */
export function stepsLeft(view, grid = gridOf(view.fences, view.settings.size)) {
  return Object.fromEntries(alive(view).map((id) => [id, distances(view, grid, id)[view.pawns[id]]]));
}

/** Squares the pawn may go to: one step, or over a pawn next to it; sideways past it when the way behind it is closed. */
export function pawnMoves(view, id, grid = gridOf(view.fences, view.settings.size)) {
  const here = view.pawns[id];
  const others = new Set(alive(view).filter((x) => x !== id).map((x) => view.pawns[x]));
  const moves = [];
  for (let dir = 0; dir < 4; dir++) {
    const next = step(grid, here, dir);
    if (next < 0) continue;
    if (!others.has(next)) {
      moves.push(next);
      continue;
    }
    const over = step(grid, next, dir);
    if (over >= 0 && !others.has(over)) {
      moves.push(over);
      continue;
    }
    for (const side of [(dir + 1) % 4, (dir + 3) % 4]) {
      const past = step(grid, next, side);
      if (past >= 0 && !others.has(past)) moves.push(past);
    }
  }
  return [...new Set(moves)];
}

/** Why a fence cannot go there: 'taken', 'none' (no fences left), { shut: id } (that player's last way), or null when it can. */
export function fenceProblem(view, id, fence, grid = gridOf(view.fences, view.settings.size)) {
  if (!Number.isInteger(fence) || fence < 0 || fence >= fenceCount(view.settings.size)) return 'taken';
  if (!(view.left[id] > 0)) return 'none';
  if (!fenceFits(grid, fence)) return 'taken';
  if (!mayCut(grid, fence)) return null;
  setFence(grid, fence, 1);
  const shut = alive(view).find((x) => distances(view, grid, x)[view.pawns[x]] === FAR);
  setFence(grid, fence, 0);
  return shut === undefined ? null : { shut };
}

const hasFenceSpot = (view, id, grid) => {
  for (let f = 0; f < fenceCount(view.settings.size); f++) if (fenceProblem(view, id, f, grid) === null) return true;
  return false;
};

// ── A match ─────────────────────────────────────────────────────

/** ids in turn order; teams { id: 'A' | 'B' } or null; starter: how many matches came before, so everybody begins in turn. */
export function createWallMatch(ids, settings, { teams = null, starter = 0 } = {}) {
  const { size } = settings;
  // Seats move on as well: with three people the one without somebody opposite has it a little different
  const order = ids.map((_, i) => ids[(i + starter) % ids.length]);
  const sides = Object.fromEntries(order.map((id, i) => [id, SIDES[ids.length][i]]));
  const each = (value) => Object.fromEntries(order.map((id) => [id, typeof value === 'function' ? value(id) : value]));
  return {
    settings,
    order,
    teams,
    sides,
    pawns: each((id) => startCell(sides[id], size)),
    left: each(FENCES[size][ids.length]),
    hammers: each(settings.hammer ? 1 : 0),
    fences: [], // [{ id, by }]
    turn: order[0],
    phase: 'play', // 'play' | 'over'
    n: 0, // Counts every change, so an answer to an old position is never taken for a new one
    log: [], // Every move as [player, kind, number]: 0 pawn to square, 1 fence, 2 fence broken, 3 nothing possible, 4 left
    late: each(0),
    quit: {}, // { id: 'forfeit' | 'left' | 'timeout' | 'idle' }
    built: each(0), // Steps the fences of each player added to the ways of the others
    winners: null,
    how: null, // 'win' | 'limit' | 'forfeit' ...
  };
}

const teamOf = (match, id) => (match.teams ? match.teams[id] : id);
const sameSide = (match, a, b) => teamOf(match, a) === teamOf(match, b);

function finish(match, winners, how) {
  match.phase = 'over';
  match.winners = winners;
  match.how = how;
  return { t: 'win', winners, how };
}

/** Hands the turn on; people who can do nothing at all are skipped. */
function passOn(match, events) {
  if (match.phase === 'over') return;
  const people = alive(match);
  const grid = gridOf(match.fences, match.settings.size);
  let at = match.order.indexOf(match.turn);
  for (let k = 0; k < match.order.length * 2; k++) {
    at = (at + 1) % match.order.length;
    const id = match.order[at];
    if (match.quit[id]) continue;
    if (pawnMoves(match, id, grid).length > 0 || match.hammers[id] > 0 && match.fences.length > 0 || match.left[id] > 0 && hasFenceSpot(match, id, grid)) {
      match.turn = id;
      break;
    }
    match.log.push([match.order.indexOf(id), 3, 0]);
    events.push({ t: 'skip', by: id });
  }
  if (match.log.length < MAX_ROUNDS * match.order.length) return; // Counted for all who began, or the match would end the moment somebody leaves
  const steps = stepsLeft(match, grid);
  const best = Math.min(...Object.values(steps));
  const first = people.filter((id) => steps[id] === best);
  const winners = first.every((id) => sameSide(match, id, first[0])) ? people.filter((id) => sameSide(match, id, first[0])) : [];
  events.push(finish(match, winners, 'limit'));
}

/** action: { t: 'move', to } | { t: 'fence', id } | { t: 'smash', id }. Changes the match. */
export function actWall(match, by, action) {
  if (match.phase === 'over') return { error: 'Ván đã kết thúc.' };
  if (match.turn !== by || match.quit[by]) return { error: 'Chưa tới lượt bạn.' };
  const { size } = match.settings;
  const grid = gridOf(match.fences, size);
  const at = match.order.indexOf(by);
  const events = [];

  if (action.t === 'move') {
    if (!pawnMoves(match, by, grid).includes(action.to)) return { error: 'Không đi tới ô đó được.' };
    const from = match.pawns[by];
    match.pawns[by] = action.to;
    match.log.push([at, 0, action.to]);
    const apart = Math.abs(rowOf(from, size) - rowOf(action.to, size)) + Math.abs(colOf(from, size) - colOf(action.to, size));
    events.push({ t: 'move', by, from, to: action.to, jump: apart > 1 });
    if (isGoal(match, by, action.to)) events.push(finish(match, alive(match).filter((id) => sameSide(match, id, by)), 'win'));
  } else if (action.t === 'fence') {
    const problem = fenceProblem(match, by, action.id, grid);
    if (problem) {
      return { error: problem === 'none' ? 'Bạn hết rào rồi.' : problem === 'taken' ? 'Chỗ đó vướng rào khác.' : 'Phải chừa cho mỗi người ít nhất một đường.' };
    }
    const before = stepsLeft(match, grid);
    match.fences.push({ id: action.id, by });
    match.left[by] -= 1;
    match.log.push([at, 1, action.id]);
    setFence(grid, action.id, 1);
    const after = stepsLeft(match, grid);
    const more = {};
    for (const id of Object.keys(after)) if (after[id] > before[id]) more[id] = after[id] - before[id];
    for (const [id, n] of Object.entries(more)) if (!sameSide(match, id, by)) match.built[by] += n;
    events.push({ t: 'fence', by, id: action.id, more });
  } else if (action.t === 'smash') {
    if (!(match.hammers[by] > 0)) return { error: 'Bạn hết búa rồi.' };
    const i = match.fences.findIndex((f) => f.id === action.id);
    if (i < 0) return { error: 'Chỗ đó không có rào.' };
    const [gone] = match.fences.splice(i, 1);
    match.hammers[by] -= 1;
    match.log.push([at, 2, action.id]);
    events.push({ t: 'smash', by, id: action.id, owner: gone.by });
  } else {
    return { error: 'Thao tác không hợp lệ.' };
  }
  match.n += 1;
  match.late[by] = 0;
  passOn(match, events);
  return { ok: true, events };
}

/** What the server does for somebody who did not move in time: one step along the shortest way. */
export function lazyAction(match, id = match.turn) {
  const grid = gridOf(match.fences, match.settings.size);
  const dist = distances(match, grid, id);
  const moves = pawnMoves(match, id, grid);
  if (moves.length > 0) return { t: 'move', to: moves.reduce((a, b) => (dist[b] < dist[a] ? b : a)) };
  if (match.left[id] > 0) for (let f = 0; f < fenceCount(grid.size); f++) if (fenceProblem(match, id, f, grid) === null) return { t: 'fence', id: f };
  return { t: 'smash', id: match.fences[0].id };
}

/** Time is up. out: the third time in a row, the caller removes them. */
export function wallTimeout(match) {
  const by = match.turn;
  const count = match.late[by] + 1;
  match.late[by] = count;
  if (count >= MAX_TIMEOUTS) return { by, out: true, events: [] };
  const { events } = actWall(match, by, lazyAction(match));
  match.late[by] = count;
  return { by, out: false, events: [{ t: 'timeout', by, count }, ...events] };
}

/** Somebody leaves: the pawn goes, the fences stay. Null when that person was not playing any more. */
export function removeWallPlayer(match, id, reason) {
  if (match.phase === 'over' || match.quit[id] || !match.order.includes(id)) return null;
  match.quit[id] = reason;
  match.n += 1;
  match.log.push([match.order.indexOf(id), 4, 0]);
  const events = [{ t: 'quit', who: id }];
  const rest = alive(match);
  if (rest.every((x) => sameSide(match, x, rest[0]))) events.push(finish(match, rest, reason));
  else if (match.turn === id) passOn(match, events);
  return events;
}

/** The match after its first n logged moves, for watching it again. */
export function rewind(view, n) {
  const back = createWallMatch(view.order, view.settings, { teams: view.teams });
  Object.assign(back, { sides: view.sides, n: -1 - n });
  let turn = view.order[0];
  let last = null;
  view.log.slice(0, n).forEach(([who, kind, k]) => {
    const id = view.order[who];
    last = null;
    if (kind === 0) back.pawns[id] = k;
    if (kind === 1) {
      back.fences.push({ id: k, by: id });
      back.left[id] -= 1;
      last = k;
    }
    if (kind === 2) {
      back.fences = back.fences.filter((f) => f.id !== k);
      back.hammers[id] -= 1;
    }
    if (kind === 4) back.quit[id] = view.quit[id];
    turn = id;
  });
  return { ...back, turn, phase: 'over', last };
}

/** How long the page needs to show an event, in milliseconds. */
export function wallEventMs(e) {
  switch (e.t) {
    case 'move':
      return e.jump ? 520 : 340;
    case 'fence':
      return 460;
    case 'smash':
      return 620;
    case 'timeout':
      return 250;
    case 'skip':
    case 'quit':
      return 500;
    default:
      return 0;
  }
}

export const wallShowMs = (events) => events.reduce((sum, e) => sum + wallEventMs(e), 0);
