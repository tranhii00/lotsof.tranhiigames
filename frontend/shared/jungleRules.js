// Rules of Cờ Thú (Dou Shou Qi, Jungle), shared by the server, the page, the computer player and the tests.
// Squares are numbered row by row from the top left: 7 columns, 9 rows. Side 0 lives at the bottom and moves first.

export const COLS = 7;
export const ROWS = 9;
export const SQUARES = COLS * ROWS;
export const at = (r, c) => r * COLS + c;
export const rowOf = (sq) => Math.floor(sq / COLS);
export const colOf = (sq) => sq % COLS;

export const RAT = 1;
export const CAT = 2;
export const WOLF = 3;
export const DOG = 4;
export const LEOPARD = 5;
export const TIGER = 6;
export const LION = 7;
export const ELEPHANT = 8;
export const ANIMAL_NAMES = ['', 'Chuột', 'Mèo', 'Sói', 'Chó', 'Báo', 'Hổ', 'Sư Tử', 'Voi'];

/** A piece is its rank for side 0 and its rank + 8 for side 1; 0 is an empty square. */
export const piece = (side, rank) => rank + side * 8;
export const sideOf = (p) => (p > 8 ? 1 : 0);
export const rankOf = (p) => (p > 8 ? p - 8 : p);

/** DENS[side] is the den that side defends. */
export const DENS = [at(8, 3), at(0, 3)];
export const TRAPS = [
  [at(8, 2), at(8, 4), at(7, 3)],
  [at(0, 2), at(0, 4), at(1, 3)],
];
const isRiver = (r, c) => r >= 3 && r <= 5 && c % 3 !== 0;
export const WATER = Array.from({ length: SQUARES }, (_, sq) => isRiver(rowOf(sq), colOf(sq)));
/** Whose trap this square is, or -1. */
export const TRAP_OF = Array.from({ length: SQUARES }, (_, sq) => TRAPS.findIndex((list) => list.includes(sq)));

const DIRECTIONS = [[-1, 0], [0, 1], [1, 0], [0, -1]];
const onBoard = (r, c) => r >= 0 && r < ROWS && c >= 0 && c < COLS;

export const STEPS = Array.from({ length: SQUARES }, (_, sq) =>
  DIRECTIONS.map(([dr, dc]) => [rowOf(sq) + dr, colOf(sq) + dc]).filter(([r, c]) => onBoard(r, c)).map(([r, c]) => at(r, c))
);

/** From a bank straight over the river: [{ to, over: [water squares] }]. */
export const LEAPS = Array.from({ length: SQUARES }, (_, sq) => {
  if (WATER[sq]) return [];
  return DIRECTIONS.flatMap(([dr, dc]) => {
    const over = [];
    let r = rowOf(sq) + dr;
    let c = colOf(sq) + dc;
    while (onBoard(r, c) && isRiver(r, c)) {
      over.push(at(r, c));
      r += dr;
      c += dc;
    }
    return over.length > 0 ? [{ to: at(r, c), over }] : [];
  });
});

export const canLeap = (rank) => rank === LION || rank === TIGER;

/** After this many moves in a row, both sides counted, without anybody being eaten, whoever has eaten more wins. */
export const QUIET_LIMIT = 80;
/** Nobody may bring the same position onto the board this many times. */
export const REPEAT_LIMIT = 3;

export function createBoard() {
  const board = new Array(SQUARES).fill(0);
  const home = [[0, 0, LION], [0, 6, TIGER], [1, 1, DOG], [1, 5, CAT], [2, 0, RAT], [2, 2, LEOPARD], [2, 4, WOLF], [2, 6, ELEPHANT]];
  for (const [r, c, rank] of home) {
    board[at(r, c)] = piece(1, rank);
    board[at(ROWS - 1 - r, COLS - 1 - c)] = piece(0, rank); // The other side is the same, turned half around
  }
  return board;
}

/** May the animal on `from` eat the one on `to`? Only strength and terrain; distance is somebody else's business. */
export function canEat(board, from, to) {
  const hunter = board[from];
  const prey = board[to];
  if (!hunter || !prey || sideOf(hunter) === sideOf(prey)) return false;
  if (WATER[from] !== WATER[to]) return false; // A rat neither strikes out of the water nor is caught in it from the bank
  if (TRAP_OF[to] === sideOf(hunter)) return true; // Caught in my trap: no strength left
  const h = rankOf(hunter);
  const p = rankOf(prey);
  if (h === RAT && p === ELEPHANT) return true;
  if (h === ELEPHANT && p === RAT) return false;
  return h >= p;
}

/** Where the animal on `from` can go, ignoring whose turn it is and repeated positions. */
export function reachable(board, from) {
  const p = board[from];
  if (!p) return [];
  const rank = rankOf(p);
  const side = sideOf(p);
  const out = [];
  for (const to of STEPS[from]) {
    if (to === DENS[side] || (WATER[to] && rank !== RAT)) continue;
    if (!board[to] || canEat(board, from, to)) out.push(to);
  }
  if (canLeap(rank)) {
    for (const { to, over } of LEAPS[from]) {
      if (over.some((sq) => board[sq])) continue; // Only a rat can be in there, and it blocks the way
      if (!board[to] || canEat(board, from, to)) out.push(to);
    }
  }
  return out;
}

function allMoves(board, side) {
  const out = [];
  for (let from = 0; from < SQUARES; from++) {
    if (board[from] && sideOf(board[from]) === side) for (const to of reachable(board, from)) out.push([from, to]);
  }
  return out;
}

const keyOf = (board, turn) => `${turn}${board.map((p) => String.fromCharCode(65 + p)).join('')}`;

function boardAfter(board, from, to) {
  const next = board.slice();
  next[to] = next[from];
  next[from] = 0;
  return next;
}

/** Moves the side to move may not make because of repetition. If nothing else is left they are allowed after all. */
function bannedMoves(match) {
  if (match.seen.length < 4) return [];
  const moves = allMoves(match.board, match.turn);
  const banned = moves.filter(([from, to]) => {
    if (match.board[to]) return false;
    const key = keyOf(boardAfter(match.board, from, to), 1 - match.turn);
    return match.seen.filter((k) => k === key).length >= REPEAT_LIMIT - 1;
  });
  return banned.length === moves.length ? [] : banned;
}

/**
 * turn: side to move; n: moves made so far; quiet: moves since somebody was eaten; seen: positions since then;
 * taken[side]: what that side has eaten; over: { winner: side | null, how }.
 */
export function createMatch({ board = createBoard(), turn = 0 } = {}) {
  return { board, turn, n: 0, quiet: 0, seen: [keyOf(board, turn)], banned: [], taken: [[], []], last: null, over: null };
}

/** Points for eaten animals: an elephant 8, a rat 1. */
export const pointsOf = (eaten) => eaten.reduce((sum, p) => sum + rankOf(p), 0);

const isBanned = (match, from, to) => match.banned.some(([f, t]) => f === from && t === to);

/** Squares the animal on `from` may go to right now. */
export function movesFrom(match, from) {
  if (match.over || !match.board[from] || sideOf(match.board[from]) !== match.turn) return [];
  return reachable(match.board, from).filter((to) => !isBanned(match, from, to));
}

export const legalMoves = (match) =>
  match.over ? [] : allMoves(match.board, match.turn).filter(([from, to]) => !isBanned(match, from, to));

/** Makes a move on `match` itself. Returns { ok, error, event }. */
export function playMove(match, from, to) {
  if (match.over) return { error: 'Ván cờ đã xong.' };
  const mover = match.board[from];
  if (!mover || sideOf(mover) !== match.turn) return { error: 'Đó không phải thú của bạn.' };
  if (!reachable(match.board, from).includes(to)) return { error: 'Con này không đi tới đó được.' };
  if (isBanned(match, from, to)) return { error: 'Thế cờ này lặp lại 3 lần rồi, hãy đi nước khác.' };

  const side = match.turn;
  const prey = match.board[to];
  const event = { t: 'move', side, from, to, piece: mover, prey, leap: !STEPS[from].includes(to) };
  match.board = boardAfter(match.board, from, to);
  match.turn = 1 - side;
  match.n += 1;
  match.last = { from, to };
  if (prey) {
    match.taken = match.taken.map((list, s) => (s === side ? [...list, prey] : list));
    match.quiet = 0;
    match.seen = [];
  } else {
    match.quiet += 1;
  }
  match.seen = [...match.seen, keyOf(match.board, match.turn)];
  match.banned = [];

  if (to === DENS[1 - side]) match.over = { winner: side, how: 'den' };
  else if (!match.board.some((p) => p && sideOf(p) !== side)) match.over = { winner: side, how: 'wiped' };
  else if (allMoves(match.board, match.turn).length === 0) match.over = { winner: side, how: 'stuck' };
  else if (match.quiet >= QUIET_LIMIT) {
    const [a, b] = match.taken.map(pointsOf);
    match.over = { winner: a === b ? null : a > b ? 0 : 1, how: 'quiet' };
  }
  else match.banned = bannedMoves(match);
  return { ok: true, event };
}

/** What a page needs to know; the positions seen so far stay on the server. */
export function viewOf(match) {
  const { seen: _seen, ...view } = match;
  return view;
}

/** The view after an event, for the page that plays it back. */
export function applyEvent(view, event) {
  if (event.t !== 'move') return view;
  return {
    ...view,
    board: boardAfter(view.board, event.from, event.to),
    turn: 1 - event.side,
    last: { from: event.from, to: event.to },
    taken: event.prey ? view.taken.map((list, s) => (s === event.side ? [...list, event.prey] : list)) : view.taken,
    banned: [],
  };
}

/** How long the page takes to show an event: the server gives that time back to whoever thinks next. */
export function eventMs(event) {
  if (event.t !== 'move') return 0;
  return (event.leap ? 620 : 300) + (event.prey ? 520 : 0);
}

/** Squares of `side` that the other side could eat with its next move. */
export function squaresInDanger(board, side) {
  const out = new Set();
  for (let from = 0; from < SQUARES; from++) {
    if (!board[from] || sideOf(board[from]) === side) continue;
    for (const to of reachable(board, from)) if (board[to]) out.add(to);
  }
  return [...out];
}

/** One line about an animal, shown when it is picked up. */
export function aboutAnimal(rank) {
  if (rank === ELEPHANT) return 'ăn được mọi con, trừ Chuột';
  if (rank === LION) return 'ăn từ Hổ trở xuống, nhảy qua sông';
  if (rank === TIGER) return 'ăn từ Báo trở xuống, nhảy qua sông';
  if (rank === RAT) return 'ăn được Voi, bơi được dưới sông';
  return `ăn từ ${ANIMAL_NAMES[rank]} trở xuống`;
}
