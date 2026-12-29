// The computer in "Hẻm Lắm Bẫy": finds a way through the alley by trying keys on the real rules, and picks spots for its things.
import {
  COLS, DT, FEEL, ITEMS, KEY_JUMP, KEY_LEFT, KEY_RIGHT, ROWS, atGoal, fellDown, hazardAt, newRunner, placeProblem, sizeOf, stepRunner,
} from './alleyRules.js';

const HOLD = 7; // Steps each choice of keys lasts
const CHOICES = [KEY_RIGHT, KEY_RIGHT | KEY_JUMP, KEY_LEFT, KEY_LEFT | KEY_JUMP, KEY_JUMP, 0];

/** Smallest first. */
class Heap {
  constructor() {
    this.list = [];
  }

  push(node) {
    const { list } = this;
    let i = list.push(node) - 1;
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (list[up].cost <= node.cost) break;
      list[i] = list[up];
      i = up;
    }
    list[i] = node;
  }

  pop() {
    const { list } = this;
    const top = list[0];
    const last = list.pop();
    if (list.length) {
      let i = 0;
      for (;;) {
        let kid = i * 2 + 1;
        if (kid >= list.length) break;
        if (kid + 1 < list.length && list[kid + 1].cost < list[kid].cost) kid++;
        if (list[kid].cost >= last.cost) break;
        list[i] = list[kid];
        i = kid;
      }
      list[i] = last;
    }
    return top;
  }
}

/**
 * Looks for keys that lead to the goal, a bit at a time so the picture keeps moving: call work(n) until `done`.
 * from: steps after the start at which the runner sets off (moving things are elsewhere by then).
 * blind: does not see what moves or burns, as a careless player. wobble: 0 takes the shortest way, more takes odd ones.
 */
export class PathSearch {
  constructor(world, { lane = 0, from = 0, blind = false, wobble = 0, limit = 5000, seconds = 30, rng = Math.random } = {}) {
    Object.assign(this, { world, from, blind, wobble, limit, rng });
    this.last = from + seconds * 60;
    this.moving = !blind && (world.mops.length > 0 || world.slippers.length > 0 || world.doors.length > 0 || world.waves.length > 0 || world.buckets.length > 0 || world.pieces.some((p) => p.item === 'grill'));
    this.done = false;
    this.gaveUp = false; // Ran out of tries, so not finding a way means nothing
    this.keys = null; // The answer: [keys, keys, ...], each held for HOLD steps
    this.trail = null; // Where it leads, for whoever wants to put something in the way
    this.tried = 0;
    this.open = new Heap();
    this.seen = new Set();
    const r = newRunner(world.level, lane);
    this.open.push({ r, n: from, keys: 0, prev: null, cost: 0 });
  }

  _far(r) {
    const { goal } = this.world.level;
    return Math.hypot(goal.x - r.x, (goal.y - r.y) * 0.7) / FEEL.RUN;
  }

  _name(r, n) {
    // One whole number per situation: comparing text was most of the work
    const when = this.moving ? Math.floor(n / 30) : 0;
    const x = Math.floor(r.x * 2);
    const y = Math.max(0, Math.min(47, Math.floor(r.y * 2) + 16));
    const vx = Math.round(r.vx / 4) + 4;
    const vy = Math.round(r.vy / 5) + 6;
    const flags = (r.ground ? 1 : 0) + (r.held ? 2 : 0) + (r.wall + 1) * 4 + (r.zip >= 0 ? 12 : 0);
    return ((((when * 53 + x) * 48 + y) * 9 + vx) * 11 + vy) * 24 + flags;
  }

  /** As much as fits into so many milliseconds. The answer does not depend on how the work is cut up. */
  workFor(ms) {
    const end = performance.now() + ms;
    do this.work(8);
    while (!this.done && performance.now() < end);
  }

  work(count) {
    while (count-- > 0 && !this.done) {
      const node = this.open.list.length ? this.open.pop() : null;
      if (!node || this.tried++ >= this.limit) {
        this.done = true;
        this.gaveUp = Boolean(node);
        return;
      }
      for (const keys of CHOICES) {
        const r = { ...node.r };
        let { n } = node;
        let dead = false;
        let home = false;
        for (let k = 0; k < HOLD && !dead && !home; k++) {
          stepRunner(r, keys, this.world, n * DT);
          n++;
          if (this.blind) r.burnt = -1;
          else dead = hazardAt(r, this.world, n * DT) >= 0;
          dead ||= fellDown(r);
          home = !dead && atGoal(r, this.world.level);
        }
        if (dead || n > this.last) continue;
        const next = { r, n, keys, prev: node, cost: 0 };
        if (home) {
          this._finish(next);
          return;
        }
        const name = this._name(r, n);
        if (this.seen.has(name)) continue;
        this.seen.add(name);
        next.cost = (n - this.from) * DT + this._far(r) * 1.5 + (this.wobble ? this.rng() * this.wobble : 0);
        this.open.push(next);
      }
    }
  }

  _finish(node) {
    this.done = true;
    this.keys = [];
    this.trail = [];
    for (let n = node; n.prev; n = n.prev) {
      this.keys.push(n.keys);
      this.trail.push([n.r.x, n.r.y]);
    }
    this.keys.reverse();
    this.trail.reverse();
    this.open = null;
    this.seen = null;
  }
}

/**
 * Is there a way through at all, whatever moves, burns or blows? Without the time in it every place counts only once, so
 * this one really gets to the end: about 10 000 tries in an alley that is closed.
 */
export const shapeSearch = (world, rng) => new PathSearch({ ...world, airs: [world.airs[0], world.airs[0]], doors: [], waves: [], buckets: [], shut: false }, { blind: true, limit: 30_000, rng });

/** The keys of a plan at a certain step after setting off. */
export const planKeys = (keys, step) => keys[Math.floor(step / HOLD)] ?? 0;

/** Which thing of the pile the computer takes. behind: it is losing, so it wants to hurt somebody. */
export function choosePick(pile, rng, behind) {
  const weigh = (item) => {
    const { kind } = ITEMS[item];
    if (kind === 'trap') return behind ? 5 : 3;
    if (kind === 'tool') return 0.6;
    return behind ? 1 : 2;
  };
  const open = pile.map((slot, i) => ({ i, w: slot.taken ? 0 : weigh(slot.item) }));
  let at = rng() * open.reduce((sum, o) => sum + o.w, 0);
  for (const o of open) if (o.w && (at -= o.w) <= 0) return o.i;
  return open.find((o) => o.w)?.i ?? -1;
}

/** Where the computer puts it: { x, y, rot }, or null when nothing fits. trail: a way that worked lately. half: the manhole this one belongs to. */
export function choosePlace(level, pieces, item, trail, rng, me, half = null) {
  if (item === 'hammer') {
    const theirs = pieces.filter((p) => ITEMS[p.item].kind === 'trap' && p.by !== me);
    const from = theirs.length ? theirs : pieces;
    const p = from[Math.floor(rng() * from.length)];
    return p ? { x: p.x, y: p.y, rot: 0 } : null;
  }
  const way = trail?.length ? trail : [[6, 7], [12, 7], [18, 6]];
  const taken = (x, y) => placeProblem(level, pieces, 'pot', x, y) !== '';
  let best = null;
  for (let n = 0; n < 90; n++) {
    const [tx, ty] = way[Math.floor(rng() * way.length)];
    const rot = Math.floor(rng() * ITEMS[item].turns);
    const { w, h } = sizeOf(item, rot);
    const x = Math.max(0, Math.min(COLS - w, Math.floor(tx + (rng() - 0.5) * 5)));
    const y = Math.max(1, Math.min(ROWS - h, Math.floor(ty + (rng() - 0.5) * 5)));
    if (placeProblem(level, pieces, item, x, y, rot)) continue;
    const near = Math.min(...way.map(([a, b]) => Math.hypot(a - x - w / 2, b - 0.5 - y - h / 2)));
    let score = rng() * 1.5;
    if (item === 'mop') score -= Math.abs(near - 1.8);
    else if (item === 'pot') score += y < ty ? 1.5 - near * 0.2 : -2;
    else if (item === 'hole') score += (half ? Math.min(8, x - half.x) : -x) * 0.18 - Math.abs(near - 1);
    else if (['slipper', 'fan', 'speaker', 'bucket'].includes(item)) score += (y >= ty - 1.2 && y <= ty ? 1 : 0) - near * 0.15;
    else score -= Math.abs(near - (ITEMS[item].kind === 'trap' ? 0.8 : 1.6));
    // Trays and mattresses are of no use with something right on top
    if (['oil', 'glue', 'mattress', 'grill', 'awning'].includes(item) && (taken(x, y - 1) || taken(x + 1, y - 1))) score -= 3;
    if (!best || score > best.score) best = { x, y, rot, score };
  }
  return best && { x: best.x, y: best.y, rot: best.rot };
}
