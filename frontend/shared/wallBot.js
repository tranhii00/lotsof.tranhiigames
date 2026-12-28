// The computer players of Cờ Chặn Tường: looks a few moves ahead (alpha-beta) and compares everybody's way to go.
// More than two sides: it expects the worst, as if all the others worked against it.
import { FAR, alive, colOf, distances, fenceAt, fenceCount, fenceFits, gridOf, isGoal, mayCut, pawnMoves, rowOf, setFence } from './wallRules.js';

/**
 * depth: moves ahead, ms: time to think, slip: how often it just runs, blur: how badly it judges, wide: fences looked at.
 * fence: how much it likes to keep its fences (0 = throws them around).
 */
export const BOT_LEVELS = [
  { depth: 1, ms: 60, slip: 0.62, blur: 9, wide: 8, fence: 0 },
  { depth: 1, ms: 80, slip: 0.38, blur: 6, wide: 14, fence: 1 },
  { depth: 1, ms: 100, slip: 0.18, blur: 3.5, wide: 24, fence: 2 },
  { depth: 2, ms: 160, slip: 0.08, blur: 2.4, wide: 16, fence: 3 },
  { depth: 3, ms: 300, slip: 0.03, blur: 1.4, wide: 16, fence: 3 },
  { depth: 4, ms: 500, slip: 0, blur: 0.8, wide: 20, fence: 3.5 },
  { depth: 5, ms: 1000, slip: 0, blur: 0.4, wide: 26, fence: 3.5 },
  { depth: 12, ms: 2000, slip: 0, blur: 0.1, wide: 34, fence: 3.5 },
];

const WIN = 100_000;
class OutOfTime extends Error {}

class Thinker {
  constructor(match, level) {
    const { size } = match.settings;
    this.match = match;
    this.level = level;
    this.size = size;
    this.cells = size * size;
    this.grid = gridOf(match.fences, size);
    this.ids = alive(match);
    this.sides = this.ids.map((id) => (match.teams ? match.teams[id] : id));
    this.pawns = this.ids.map((id) => match.pawns[id]);
    this.left = this.ids.map((id) => match.left[id]);
    this.goals = this.ids.map((id) => Uint8Array.from({ length: this.cells }, (_, cell) => (isGoal(match, id, cell) ? 1 : 0)));
    this.goalLists = this.goals.map((g) => [...g.keys()].filter((c) => g[c]));
    this.me = this.ids.indexOf(match.turn);
    this.mine = this.sides[this.me];
    this.maps = this.ids.map(() => new Int16Array(this.cells));
    this.queue = new Int16Array(this.cells);
    this.nodes = 0;
  }

  /** Fills maps[i] with the steps to the goal, at least as far out as the pawn stands, and returns the pawn's steps. */
  dist(i) {
    const { size, cells, queue, grid } = this;
    const { down, right } = grid;
    const map = this.maps[i];
    const pawn = this.pawns[i];
    map.fill(FAR);
    let end = 0;
    for (const cell of this.goalLists[i]) {
      map[cell] = 0;
      queue[end++] = cell;
    }
    if (map[pawn] === 0) return 0;
    for (let at = 0; at < end; at++) {
      const cell = queue[at];
      const d = map[cell] + 1;
      const col = cell % size;
      let next = cell - size;
      if (next >= 0 && map[next] === FAR && !down[next]) {
        map[next] = d;
        if (next === pawn) return d;
        queue[end++] = next;
      }
      next = cell + size;
      if (next < cells && map[next] === FAR && !down[cell]) {
        map[next] = d;
        if (next === pawn) return d;
        queue[end++] = next;
      }
      if (col > 0 && map[cell - 1] === FAR && !right[cell - 1]) {
        map[cell - 1] = d;
        if (cell - 1 === pawn) return d;
        queue[end++] = cell - 1;
      }
      if (col < size - 1 && map[cell + 1] === FAR && !right[cell]) {
        map[cell + 1] = d;
        if (cell + 1 === pawn) return d;
        queue[end++] = cell + 1;
      }
    }
    return FAR;
  }

  /** How good the position is for my side; `turn` moves next. */
  value(turn) {
    const count = this.ids.length;
    let own = FAR;
    let other = FAR;
    let others = 0;
    let far = 0;
    let fences = 0;
    for (let i = 0; i < count; i++) {
      const wait = ((i - turn + count) % count) / count; // Whoever moves sooner is a little closer
      const d = this.dist(i) + wait;
      if (this.sides[i] === this.mine) {
        own = Math.min(own, d);
        fences += this.left[i];
      } else {
        other = Math.min(other, d);
        others += 1;
        far += d;
        fences -= this.left[i] / (count - 1);
      }
    }
    return (other - own) * 10 + (others > 1 ? (far / others - own) * 2 : 0) + fences * this.level.fence;
  }

  moves(i) {
    const view = this.view || (this.view = { settings: this.match.settings, order: this.ids, quit: {}, pawns: {} });
    this.ids.forEach((id, k) => (view.pawns[id] = this.pawns[k]));
    return pawnMoves(view, this.ids[i], this.grid);
  }

  legal(fence) {
    if (!fenceFits(this.grid, fence)) return false;
    if (!mayCut(this.grid, fence)) return true;
    setFence(this.grid, fence, 1);
    let open = true;
    for (let i = 0; open && i < this.ids.length; i++) open = this.dist(i) < FAR;
    setFence(this.grid, fence, 0);
    return open;
  }

  /** Fences across the way of the others, nearest first. */
  blockers(i, limit) {
    const { size } = this;
    const k = size - 1;
    const found = new Set();
    for (let o = 0; o < this.ids.length; o++) {
      if (this.sides[o] === this.sides[i]) continue;
      const map = this.maps[o];
      if (this.dist(o) === FAR) continue;
      let here = this.pawns[o];
      for (let guard = 0; map[here] > 0 && guard < 12; guard++) {
        let next = -1;
        const { down, right } = this.grid;
        const col = here % size;
        if (here >= size && !down[here - size] && map[here - size] === map[here] - 1) next = here - size;
        else if (here + size < this.cells && !down[here] && map[here + size] === map[here] - 1) next = here + size;
        else if (col > 0 && !right[here - 1] && map[here - 1] === map[here] - 1) next = here - 1;
        else if (col < size - 1 && !right[here] && map[here + 1] === map[here] - 1) next = here + 1;
        if (next < 0) break;
        const low = Math.min(here, next);
        const r = Math.floor(low / size);
        const c = low % size;
        if (Math.abs(here - next) === size) {
          if (c < k) found.add(r * k + c);
          if (c > 0) found.add(r * k + c - 1);
        } else {
          if (r < k) found.add(k * k + r * k + c);
          if (r > 0) found.add(k * k + (r - 1) * k + c);
        }
        here = next;
      }
    }
    const out = [];
    for (const f of found) {
      if (out.length >= limit) break;
      if (this.legal(f)) out.push(f);
    }
    return out;
  }

  search(turn, depth, low, high) {
    this.nodes += 1;
    if ((this.nodes & 31) === 0 && performance.now() > this.until) throw new OutOfTime();
    if (depth <= 0) return this.value(turn);
    const maximize = this.sides[turn] === this.mine;
    const next = (turn + 1) % this.ids.length;
    const from = this.pawns[turn];
    let best = maximize ? -Infinity : Infinity;
    const take = (v) => {
      if (maximize) {
        if (v > best) best = v;
        if (best > low) low = best;
      } else {
        if (v < best) best = v;
        if (best < high) high = best;
      }
      return low >= high;
    };

    this.dist(turn);
    const map = this.maps[turn];
    const steps = this.moves(turn).sort((a, b) => map[a] - map[b]);
    for (const to of steps) {
      if (this.goals[turn][to]) return maximize ? WIN + depth : -WIN - depth;
    }
    for (const to of steps) {
      this.pawns[turn] = to;
      const v = this.search(next, depth - 1, low, high);
      this.pawns[turn] = from;
      if (take(v)) return best;
    }
    if (this.left[turn] > 0) {
      for (const f of this.blockers(turn, depth > 2 ? 10 : 14)) {
        setFence(this.grid, f, 1);
        this.left[turn] -= 1;
        const v = this.search(next, depth - 1, low, high);
        setFence(this.grid, f, 0);
        this.left[turn] += 1;
        if (take(v)) return best;
      }
    }
    return best === Infinity || best === -Infinity ? this.value(turn) : best;
  }

  /** One of my moves tried out: its value `depth` moves on. */
  attempt(option, depth, low) {
    const { me } = this;
    const next = (me + 1) % this.ids.length;
    if (option.t === 'move') {
      const from = this.pawns[me];
      if (this.goals[me][option.to]) return WIN * 2;
      this.pawns[me] = option.to;
      try {
        return this.search(next, depth, low, Infinity);
      } finally {
        this.pawns[me] = from;
      }
    }
    const on = option.t === 'fence' ? 1 : 0;
    setFence(this.grid, option.id, on);
    if (on) this.left[me] -= 1;
    try {
      return this.search(next, depth, low, Infinity) - (on ? 0 : 6); // The only hammer is worth something too
    } finally {
      setFence(this.grid, option.id, on ? 0 : 1);
      if (on) this.left[me] += 1;
    }
  }

  think() {
    const { me, level, match } = this;
    const begin = performance.now();
    this.until = Infinity;
    const map = distances(match, this.grid, this.ids[me]); // All squares: dist() stops at the pawn and knows nothing beyond
    const start = map[this.pawns[me]];
    const steps = this.moves(me).map((to) => ({ t: 'move', to }));
    const run = [...steps].sort((a, b) => map[a.to] - map[b.to])[0];
    const winning = steps.find((s) => this.goals[me][s.to]);
    if (winning) return winning;
    // Somebody about to win is worth a look even for the clumsiest player
    const alarm = this.ids.some((_, i) => this.sides[i] !== this.mine && this.dist(i) <= 2);
    if (run && Math.random() < level.slip * (!alarm ? 1 : level.depth > 1 ? 0 : 0.5)) return run;

    const options = [...steps];
    if (this.left[me] > 0) for (let f = 0; f < fenceCount(this.size); f++) if (this.legal(f)) options.push({ t: 'fence', id: f });
    if (match.hammers[this.ids[me]] > 0) for (const f of match.fences) options.push({ t: 'smash', id: f.id });
    if (options.length === 0) return null;

    const crowd = (o) => {
      if (o.t !== 'fence') return 0;
      // Among equal fences the ones close to somebody are the interesting ones
      const { r, c } = fenceAt(o.id, this.size);
      return Math.min(...this.pawns.map((p) => Math.abs(rowOf(p, this.size) - r) + Math.abs(colOf(p, this.size) - c))) * 0.02;
    };
    for (const o of options) {
      o.base = (o.t === 'move' ? (start - map[o.to]) * 0.4 : 0) + (Math.random() - 0.5) * level.blur * 2 - crowd(o);
      o.v = this.attempt(o, 0, -Infinity) + o.base;
    }
    options.sort((a, b) => b.v - a.v);
    let best = options[0];
    if (level.depth > 1) {
      const wide = options.filter((o, i) => o.t === 'move' || i < level.wide);
      this.until = begin + level.ms;
      try {
        for (let depth = 1; depth < level.depth; depth++) {
          let top = null;
          for (const o of wide) {
            const v = this.attempt(o, depth, top ? top.v - 4 * level.blur - 2 : -Infinity) + o.base;
            o.next = v;
            if (!top || v > top.v) top = { o, v };
          }
          for (const o of wide) o.v = o.next;
          wide.sort((a, b) => b.v - a.v);
          best = wide[0];
          if (Math.abs(best.v) > WIN / 2) break; // Decided
        }
      } catch (e) {
        if (!(e instanceof OutOfTime)) throw e;
      }
    }
    const { t, to, id } = best;
    return t === 'move' ? { t, to } : { t, id };
  }
}

/** The move of whoever's turn it is, or null when the match is over. */
export function botMove(match, level = 4) {
  if (match.phase === 'over') return null;
  return new Thinker(match, typeof level === 'number' ? BOT_LEVELS[level] : level).think();
}
