// Pure World Othello Federation (WOF) rules shared identically between
// Cloudflare Worker (authoritative) and React Client (instant hover/tap preview).

export const OTHELLO_DIRECTIONS = [
  [-1, -1],
  [-1, 0],
  [-1, 1],
  [0, -1],
  [0, 1],
  [1, -1],
  [1, 0],
  [1, 1],
];

export function opponentColor(color) {
  return color === 'B' ? 'W' : 'B';
}

export function normalizeOthelloSize(size) {
  return size === 6 ? 6 : 8;
}

/**
 * Standard WOF starting layout for 8x8 (D4=W, E4=B, D5=B, E5=W) or 6x6 (C3=W, D3=B, C4=B, D4=W).
 * Black ('B') always moves first.
 */
export function createInitialOthelloBoard(size = 8) {
  const n = normalizeOthelloSize(size);
  const board = Array.from({ length: n }, () => Array(n).fill(null));
  const mid = n / 2;
  board[mid - 1][mid - 1] = 'W';
  board[mid - 1][mid] = 'B';
  board[mid][mid - 1] = 'B';
  board[mid][mid] = 'W';
  return board;
}

/**
 * Returns list of opponent disc coordinates [{ r, c }, ...] flipped by placing `color` at `(r, c)`.
 * Empty array means the move is illegal. Only flips directly bracketed lines (no chain reactions).
 */
export function getOthelloFlips(board, r, c, color) {
  if (!Array.isArray(board) || board.length === 0) return [];
  if (color !== 'B' && color !== 'W') return [];
  const size = board.length;
  if (!Number.isInteger(r) || !Number.isInteger(c)) return [];
  if (r < 0 || r >= size || c < 0 || c >= size) return [];
  if (board[r][c] !== null) return [];

  const opp = opponentColor(color);
  const flips = [];

  for (let i = 0; i < OTHELLO_DIRECTIONS.length; i++) {
    const [dr, dc] = OTHELLO_DIRECTIONS[i];
    let nr = r + dr;
    let nc = c + dc;
    const segment = [];

    while (nr >= 0 && nr < size && nc >= 0 && nc < size && board[nr][nc] === opp) {
      segment.push({ r: nr, c: nc });
      nr += dr;
      nc += dc;
    }

    if (
      segment.length > 0 &&
      nr >= 0 &&
      nr < size &&
      nc >= 0 &&
      nc < size &&
      board[nr][nc] === color
    ) {
      for (let j = 0; j < segment.length; j++) {
        flips.push(segment[j]);
      }
    }
  }

  return flips;
}

/**
 * Returns a map of legal moves keyed by "r-c" -> array of flipped coordinates.
 */
export function getValidOthelloMovesMap(board, color) {
  const moves = {};
  if (!Array.isArray(board)) return moves;
  const size = board.length;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (board[r][c] !== null) continue;
      const flips = getOthelloFlips(board, r, c, color);
      if (flips.length > 0) {
        moves[`${r}-${c}`] = flips;
      }
    }
  }
  return moves;
}

export function hasAnyValidOthelloMove(board, color) {
  if (!Array.isArray(board)) return false;
  const size = board.length;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (board[r][c] === null && getOthelloFlips(board, r, c, color).length > 0) {
        return true;
      }
    }
  }
  return false;
}

export function countOthelloDiscs(board) {
  let B = 0;
  let W = 0;
  let empty = 0;
  if (!Array.isArray(board)) return { B, W, empty };
  for (let r = 0; r < board.length; r++) {
    const row = board[r];
    for (let c = 0; c < row.length; c++) {
      const cell = row[c];
      if (cell === 'B') B += 1;
      else if (cell === 'W') W += 1;
      else empty += 1;
    }
  }
  return { B, W, empty };
}

/**
 * Immutably applies a legal Othello move and resolves turn transition, Forced Pass, or Game Over.
 */
export function applyOthelloMove(board, r, c, color) {
  const flips = getOthelloFlips(board, r, c, color);
  if (flips.length === 0) {
    return { ok: false };
  }

  const nextBoard = board.map((row) => [...row]);
  nextBoard[r][c] = color;
  for (let i = 0; i < flips.length; i++) {
    nextBoard[flips[i].r][flips[i].c] = color;
  }

  const counts = countOthelloDiscs(nextBoard);
  const opp = opponentColor(color);
  const oppCanMove = hasAnyValidOthelloMove(nextBoard, opp);

  if (oppCanMove) {
    return {
      ok: true,
      board: nextBoard,
      flips,
      counts,
      nextTurn: opp,
      passedColor: null,
      isGameOver: false,
      endReason: null,
      winner: null,
    };
  }

  const selfCanMove = hasAnyValidOthelloMove(nextBoard, color);
  if (selfCanMove) {
    return {
      ok: true,
      board: nextBoard,
      flips,
      counts,
      nextTurn: color,
      passedColor: opp,
      isGameOver: false,
      endReason: null,
      winner: null,
    };
  }

  let endReason = 'no_moves';
  if (counts.B === 0 || counts.W === 0) {
    endReason = 'wipeout';
  } else if (counts.empty === 0) {
    endReason = 'full_board';
  }

  const winner = counts.B > counts.W ? 'B' : counts.W > counts.B ? 'W' : null;

  return {
    ok: true,
    board: nextBoard,
    flips,
    counts,
    nextTurn: null,
    passedColor: null,
    isGameOver: true,
    endReason,
    winner,
  };
}

export function othelloCoordLabel(r, c) {
  return `${String.fromCharCode(65 + c)}${r + 1}`;
}
