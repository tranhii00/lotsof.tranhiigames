// The computer player of Cờ Thú: alpha-beta with a transposition table. Pure code, runs in a web worker, on the
// server (only to move for somebody who ran out of time) and in tests.
import { DENS, ELEPHANT, LEAPS, RAT, SQUARES, STEPS, TRAP_OF, WATER, canLeap, legalMoves, rankOf, rowOf, colOf, sideOf } from './jungleRules.js';

const WIN = 100_000;
const VALUE = [0, 420, 170, 230, 320, 520, 830, 920, 980];

/** Steps to the other side's den as the crow flies. */
const TO_DEN = [0, 1].map((side) =>
  Array.from({ length: SQUARES }, (_, sq) => Math.abs(rowOf(sq) - rowOf(DENS[1 - side])) + Math.abs(colOf(sq) - colOf(DENS[1 - side])))
);
// Getting closer is worth more and more; strong animals gain most from it
const PUSH = [0, 5, 4, 5, 6, 8, 11, 12, 9];
const NEAR = [0, 60, 34, 20, 12, 7, 4, 2, 1, 0, 0, 0, 0];

let seed = 20_261_227;
const random32 = () => {
  seed = Math.imul(seed ^ (seed >>> 15), 2_246_822_519) ^ Math.imul(seed ^ (seed >>> 13), 3_266_489_917);
  return (seed ^= seed >>> 16) >>> 0;
};
const Z1 = new Uint32Array(17 * SQUARES).map(random32);
const Z2 = new Uint32Array(17 * SQUARES).map(random32);
const TURN1 = random32();
const TURN2 = random32();

const EXACT = 1;
const LOWER = 2;
const UPPER = 3;

export class Search {
  /** size: how many positions it remembers, a power of two. */
  constructor(match, size = 1 << 17) {
    this.board = Uint8Array.from(match.board);
    this.turn = match.turn;
    this.h1 = this.turn ? TURN1 : 0;
    this.h2 = this.turn ? TURN2 : 0;
    this.count = [0, 0];
    this.score = [0, 0]; // Material and place of each side, kept up to date
    this.board.forEach((p, sq) => p && this._put(p, sq));
    this.mask = size - 1;
    this.key1 = new Uint32Array(size);
    this.key2 = new Uint32Array(size);
    this.info = new Int32Array(size); // depth * 4 + bound
    this.val = new Int32Array(size);
    this.move = new Uint16Array(size);
    this.history = new Int32Array(SQUARES * SQUARES);
    this.killers = new Uint16Array(128);
    this.path = []; // Positions on the way here, so that going round in circles counts as a draw
    this.nodes = 0;
    this.stopAt = Infinity;
    this.stopped = false;
  }

  _worth(p, sq) {
    const rank = rankOf(p);
    const side = sideOf(p);
    const d = TO_DEN[side][sq];
    let v = VALUE[rank] + (12 - d) * PUSH[rank] + NEAR[d];
    if (TRAP_OF[sq] === 1 - side) v -= 26; // Weak there, although close to the goal
    if (rank === RAT && WATER[sq]) v += 14;
    return v;
  }

  _put(p, sq) {
    this.board[sq] = p;
    this.h1 ^= Z1[p * SQUARES + sq];
    this.h2 ^= Z2[p * SQUARES + sq];
    const side = sideOf(p);
    this.score[side] += this._worth(p, sq);
    this.count[side] += 1;
  }

  _lift(sq) {
    const p = this.board[sq];
    this.board[sq] = 0;
    this.h1 ^= Z1[p * SQUARES + sq];
    this.h2 ^= Z2[p * SQUARES + sq];
    const side = sideOf(p);
    this.score[side] -= this._worth(p, sq);
    this.count[side] -= 1;
    return p;
  }

  make(from, to) {
    const prey = this.board[to] ? this._lift(to) : 0;
    this._put(this._lift(from), to);
    this._flip();
    return prey;
  }

  unmake(from, to, prey) {
    this._flip();
    this._put(this._lift(to), from);
    if (prey) this._put(prey, to);
  }

  _flip() {
    this.turn = 1 - this.turn;
    this.h1 ^= TURN1;
    this.h2 ^= TURN2;
  }

  _canEat(hunter, prey, from, to) {
    if (WATER[from] !== WATER[to]) return false;
    if (TRAP_OF[to] === sideOf(hunter)) return true;
    const h = rankOf(hunter);
    const p = rankOf(prey);
    if (h === RAT && p === ELEPHANT) return true;
    if (h === ELEPHANT && p === RAT) return false;
    return h >= p;
  }

  /** Moves as from * 64 + to. */
  generate(eatOnly = false) {
    const { board, turn } = this;
    const out = [];
    const den = DENS[turn];
    const goal = DENS[1 - turn];
    for (let from = 0; from < SQUARES; from++) {
      const p = board[from];
      if (!p || sideOf(p) !== turn) continue;
      const rank = rankOf(p);
      const add = (to) => {
        const prey = board[to];
        if (prey ? sideOf(prey) !== turn && this._canEat(p, prey, from, to) : !eatOnly || to === goal) out.push(from * 64 + to);
      };
      const steps = STEPS[from];
      for (let i = 0; i < steps.length; i++) {
        const to = steps[i];
        if (to !== den && (!WATER[to] || rank === RAT)) add(to);
      }
      if (canLeap(rank)) {
        const leaps = LEAPS[from];
        for (let i = 0; i < leaps.length; i++) {
          const { to, over } = leaps[i];
          if (!board[over[0]] && !board[over[1]] && (over.length < 3 || !board[over[2]])) add(to);
        }
      }
    }
    return out;
  }

  /** From the point of view of the side to move. */
  evaluate() {
    const { board, turn } = this;
    let v = this.score[turn] - this.score[1 - turn];
    // An elephant fears a living rat, and a rat is worth less with no elephant left to hunt
    const has = [0, 0];
    for (let sq = 0; sq < SQUARES; sq++) {
      const p = board[sq];
      if (!p) continue;
      const rank = rankOf(p);
      if (rank === RAT) has[sideOf(p)] |= 1;
      else if (rank === ELEPHANT) has[sideOf(p)] |= 2;
    }
    for (const side of [0, 1]) {
      const sign = side === turn ? 1 : -1;
      if (has[side] & 1 && !(has[1 - side] & 2)) v -= sign * 160;
      if (has[side] & 2 && !(has[1 - side] & 1)) v += sign * 130;
    }
    return v + 12;
  }

  _order(moves, first, ply) {
    const { board, history, killers } = this;
    const goal = DENS[1 - this.turn];
    const scores = moves.map((m) => {
      if (m === first) return 1e9;
      const to = m & 63;
      if (to === goal) return 9e8;
      const prey = board[to];
      if (prey) return 1e8 + VALUE[rankOf(prey)] * 16 - rankOf(board[m >> 6]);
      if (m === killers[ply * 2] || m === killers[ply * 2 + 1]) return 5e7;
      return history[(m >> 6) * SQUARES + to];
    });
    // Insertion sort: the lists are short
    for (let i = 1; i < moves.length; i++) {
      const [m, s] = [moves[i], scores[i]];
      let k = i - 1;
      while (k >= 0 && scores[k] < s) {
        moves[k + 1] = moves[k];
        scores[k + 1] = scores[k];
        k--;
      }
      moves[k + 1] = m;
      scores[k + 1] = s;
    }
    return moves;
  }

  _quiet(alpha, beta, ply, left) {
    this.nodes += 1;
    if (this.count[this.turn] === 0) return ply - WIN;
    const stand = this.evaluate();
    if (left === 0 || stand >= beta) return stand;
    let best = stand;
    let a = Math.max(alpha, stand);
    const goal = DENS[1 - this.turn];
    for (const m of this._order(this.generate(true), 0, ply)) {
      const to = m & 63;
      if (to === goal) return WIN - ply - 1;
      const prey = this.make(m >> 6, to);
      const v = -this._quiet(-beta, -a, ply + 1, left - 1);
      this.unmake(m >> 6, to, prey);
      if (v > best) {
        best = v;
        if (v >= beta) return v;
        if (v > a) a = v;
      }
    }
    return best;
  }

  search(depth, alpha, beta, ply) {
    if ((++this.nodes & 1023) === 0 && performance.now() > this.stopAt) this.stopped = true;
    if (this.stopped) return 0;
    if (this.count[this.turn] === 0) return ply - WIN;
    const h1 = this.h1 >>> 0;
    const h2 = this.h2 >>> 0;
    for (let i = this.path.length - 4; i >= 0; i -= 2) if (this.path[i] === h1) return 0;
    if (depth <= 0) return this._quiet(alpha, beta, ply, 6);

    const slot = h1 & this.mask;
    let first = 0;
    if (this.key1[slot] === h1 && this.key2[slot] === h2) {
      first = this.move[slot];
      const info = this.info[slot];
      if (info >> 2 >= depth) {
        let v = this.val[slot];
        if (v > WIN - 200) v -= ply;
        else if (v < 200 - WIN) v += ply;
        const bound = info & 3;
        if (bound === EXACT || (bound === LOWER && v >= beta) || (bound === UPPER && v <= alpha)) return v;
      }
    }

    const goal = DENS[1 - this.turn];
    const moves = this._order(this.generate(), first, ply);
    if (moves.length === 0) return ply - WIN;
    let best = -Infinity;
    let bestMove = 0;
    let a = alpha;
    this.path.push(h1);
    for (let i = 0; i < moves.length; i++) {
      const m = moves[i];
      const from = m >> 6;
      const to = m & 63;
      let v;
      if (to === goal) v = WIN - ply - 1;
      else {
        const prey = this.make(from, to);
        // Late quiet moves are looked at briefly first, and again only if they turn out well
        if (i === 0) v = -this.search(depth - 1, -beta, -a, ply + 1);
        else {
          const less = i > 5 && depth > 2 && !prey ? 1 : 0;
          v = -this.search(depth - 1 - less, -a - 1, -a, ply + 1);
          if (v > a && (v < beta || less)) v = -this.search(depth - 1, -beta, -a, ply + 1);
        }
        this.unmake(from, to, prey);
        if (this.stopped) break;
        if (v >= beta && !prey) {
          this.history[from * SQUARES + to] += depth * depth;
          if (this.killers[ply * 2] !== m) {
            this.killers[ply * 2 + 1] = this.killers[ply * 2];
            this.killers[ply * 2] = m;
          }
        }
      }
      if (v > best) {
        best = v;
        bestMove = m;
      }
      if (v > a) a = v;
      if (a >= beta) break;
    }
    this.path.pop();
    if (this.stopped) return 0;
    this.key1[slot] = h1;
    this.key2[slot] = h2;
    this.info[slot] = depth * 4 + (best >= beta ? LOWER : best > alpha ? EXACT : UPPER);
    this.val[slot] = best > WIN - 200 ? best + ply : best < 200 - WIN ? best - ply : best;
    this.move[slot] = bestMove;
    return best;
  }
}

/**
 * The eight opponents, weakest first; an opponent's rank is its place + 1.
 * depth: how many moves it looks ahead; ms: time it may take; slip: how far its judgement can be off (a rat is worth 420).
 */
export const OPPONENTS = [
  { depth: 1, ms: 300, slip: 420 },
  { depth: 1, ms: 300, slip: 170 },
  { depth: 2, ms: 300, slip: 150 },
  { depth: 2, ms: 300, slip: 60 },
  { depth: 3, ms: 400, slip: 45 },
  { depth: 5, ms: 600, slip: 14 },
  { depth: 8, ms: 900, slip: 5 },
  { depth: 30, ms: 1500, slip: 3 },
];

/** The move the computer makes: { from, to, score, depth, nodes }. `random`: () => [0, 1). */
export function chooseMove(match, { depth, ms, slip }, random = Math.random) {
  const legal = legalMoves(match);
  if (legal.length === 0) return null;
  const s = new Search(match, depth > 4 ? 1 << 17 : 1 << 12);
  s.stopAt = performance.now() + ms;
  const goal = DENS[1 - match.turn];
  const winning = legal.find(([, to]) => to === goal);
  if (winning) return { from: winning[0], to: winning[1], score: WIN, depth: 0, nodes: 0 };

  // Every first move gets its own mood, the same at every depth
  const root = legal.map(([from, to]) => ({ from, to, mood: (random() * 2 - 1) * slip, value: 0 }));
  for (let i = root.length - 1; i > 0; i--) {
    const k = Math.floor(random() * (i + 1));
    [root[i], root[k]] = [root[k], root[i]];
  }
  let best = root[0];
  let reached = 0;
  for (let d = 1; d <= depth && !s.stopped; d++) {
    let top = -Infinity;
    let choice = null;
    for (const m of root) {
      const prey = s.make(m.from, m.to);
      const repeated = !prey && match.seen.length > 3 && match.quiet > 3 && seenBefore(match, s);
      const floor = top === -Infinity ? -Infinity : top - m.mood;
      s.path.length = 0;
      const v = -s.search(d - 1, -Infinity, -floor, 1) - (repeated ? 40 : 0);
      s.unmake(m.from, m.to, prey);
      if (s.stopped) break;
      m.value = v + m.mood;
      if (m.value > top) {
        top = m.value;
        choice = m;
      }
    }
    if (choice && !(s.stopped && d > 1 && choice === root[0])) best = choice;
    if (s.stopped) break;
    reached = d;
    // The best move first: the next, deeper look is then much faster
    root.splice(root.indexOf(choice), 1);
    root.unshift(choice);
    if (Math.abs(top) > WIN - 200) break;
  }
  return { from: best.from, to: best.to, score: best.value, depth: reached, nodes: s.nodes };
}

const seenBefore = (match, s) => {
  const key = `${s.turn}${Array.from(s.board, (p) => String.fromCharCode(65 + p)).join('')}`;
  return match.seen.includes(key);
};

/** For somebody who let the clock run out: a sensible move, found at once. */
export const quickMove = (match) => chooseMove(match, { depth: 2, ms: 60, slip: 0 });
