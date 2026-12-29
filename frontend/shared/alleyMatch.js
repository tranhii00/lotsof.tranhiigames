// A whole match of "Hẻm Lắm Bẫy": pick, place, check the alley, run, count the coins. No picture and no clock of its own:
// whoever runs it calls step() 60 times a second and reads `events`. The page uses it for games on one device, the
// server for games in a room (there everybody picks and places at the same time).
import { DT, ITEMS, ITEM_IDS, LEVELS, covers, placeProblem } from './alleyRules.js';
import { newRacer, newRun, placeHome, stepRun } from './alleyRun.js';
import { PathSearch, choosePick, choosePlace, planKeys, shapeSearch } from './alleyBot.js';

/** The van only has a few hot loaves left: coins for arriving first, second... */
export const PRIZES = [5, 3, 2, 1];
export const TRAP_COINS = 2; // For everybody else who runs into something of mine
export const MAX_TRAPPED = 2; // Paid at most so often in a round: arriving has to stay worth more
export const COMEBACK = 2; // On top, for arriving at last after two rounds without
export const GOAL_COINS = 20;
export const MAX_ROUNDS = 8;
export const READY = 2.2; // Before a run: a look at the alley

const RUN_SECONDS = { 1: 35, 2: 35, 3: 40, 4: 45 }; // Then the van leaves
const RESULT = 5;
const BOT_THINKS = 0.75;
const AWAY_WAITS = 3; // Seconds without a connection before the others stop waiting: loading the page again takes less
const SEARCH_MS = 7; // Per step of the clock, so the picture does not stutter
const SHAPE_NODES = 4; // So many times faster: that search is cheap, and everybody is waiting for it
const BOT_TRIES = 12_000;
const FEW = { slipper: 2, speaker: 2 }; // More of these in one alley is only noise

/** Small seeded random numbers, so a match can be repeated. */
function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class AlleyMatch {
  /**
   * players: [{ id, name, avatar, bot }]. sharp: the computer players look where they are going.
   * together: all pick and place at once, instead of one after the other. limits: { pick, place } seconds, or null.
   * nodes: how much of the search for a way to do per step (a server has no clock while it works); 0 goes by time.
   * saved: what save() gave, to go on from there.
   */
  constructor({ seed = Date.now(), players, level = 0, sharp = false, together = false, limits = null, goal = GOAL_COINS, nodes = 0, saved = null }) {
    this.rng = random(seed);
    this.level = LEVELS[level];
    Object.assign(this, { sharp, together, limits, goal, nodes });
    this.players = players.map((p) => ({ out: false, ...p, coins: saved?.coins[p.id] || 0, missed: saved?.missed[p.id] || 0, lastPlace: saved?.places[p.id] || 0 }));
    this.pieces = saved?.pieces || []; // { id, item, x, y, rot, by, pair? }
    this.nextPiece = saved?.nextPiece || 1;
    this.round = saved?.round || 0;
    this.events = [];
    this.trail = null;
    this.winner = null;
    this.away = {}; // { [id]: true } without a connection right now
    this.awayFor = {}; // { [id]: for how many seconds }
    this.runners = [];
    this.gain = {};
    if (saved?.stage === 'run') {
      this._seat();
      this._startCheck();
    } else if (saved?.stage === 'score') this._afterScore();
    else {
      if (saved) this.round--;
      this._startRound();
    }
  }

  save() {
    const { pieces, nextPiece, round, phase } = this;
    const of = (key) => Object.fromEntries(this.players.map((p) => [p.id, p[key]]));
    const stage = phase === 'score' || phase === 'over' ? 'score' : phase === 'pick' || phase === 'place' ? 'build' : 'run';
    return { pieces, nextPiece, round, stage, coins: of('coins'), missed: of('missed'), places: of('lastPlace') };
  }

  _say(k, more = {}) {
    this.events.push({ k, ...more });
  }

  drain() {
    const list = this.events;
    this.events = [];
    return list;
  }

  player(id) {
    return this.players.find((p) => p.id === id);
  }

  get active() {
    return this.players.filter((p) => !p.out);
  }

  _enter(phase) {
    this.phase = phase;
    this.clock = 0;
    this._say('phase', { phase });
  }

  // ── Picking ───────────────────────────────────────────────────
  /** Who takes part in this round, and in which order. */
  _seat() {
    const people = this.active;
    // Whoever has least chooses first; equal ones in a different order every time
    this.order = people
      .map((p) => ({ id: p.id, coins: p.coins, luck: this.rng() }))
      .sort((a, b) => a.coins - b.coins || a.luck - b.luck)
      .map((p) => p.id);
    // Two people alone would leave the alley empty: they take two things each, the first one also last
    this.each = this.order.length === 2 ? 2 : 1;
    this.turns = this.each === 2 ? [...this.order, ...[...this.order].reverse()] : this.order;
    this.turn = 0;
    this.took = Object.fromEntries(this.order.map((id) => [id, 0]));
    this.hands = Object.fromEntries(this.order.map((id) => [id, []])); // What everybody still has to place
    this.half = {}; // { [id]: the first of two manholes }
    this.pile = [];
    this.run = newRun(this.level, this.pieces, 0);
  }

  _startRound() {
    this.round++;
    this.runners = [];
    this._seat();
    this.pile = this._deal();
    this._enter('pick');
  }

  get world() {
    return this.run.world;
  }

  _rebuild() {
    this.run = newRun(this.level, this.pieces, this.run.limit);
  }

  _any(kinds, not = []) {
    const list = ITEM_IDS.filter((id) => kinds.includes(ITEMS[id].kind) && !not.includes(id) && !(this.pieces.filter((p) => p.item === id).length >= FEW[id]));
    return list[Math.floor(this.rng() * list.length)];
  }

  _deal() {
    const n = this.turns.length;
    const items = []; // Never two of a kind in one pile
    items.push(this._any(['step'], items));
    items.push(this._any(['step', 'help'], items));
    while (items.length < n + 1) items.push(this._any(['trap'], items));
    const traps = this.pieces.filter((p) => ITEMS[p.item].kind === 'trap').length;
    items.push(traps >= 2 && this.rng() < 0.2 + traps * 0.06 ? 'hammer' : this._any(['trap', 'help', 'step'], items));
    for (let i = items.length - 1; i > 0; i--) {
      const j = Math.floor(this.rng() * (i + 1));
      [items[i], items[j]] = [items[j], items[i]];
    }
    return items.map((item) => ({ item, taken: null }));
  }

  /** Whose turn it is while picking and placing one after the other, null otherwise. */
  get current() {
    return !this.together && (this.phase === 'pick' || this.phase === 'place') ? this.turns[this.turn] : null;
  }

  mayPick(id) {
    return this.phase === 'pick' && this.took[id] < this.each && (this.together || this.current === id);
  }

  /** What this one has to place now, or null. */
  holding(id) {
    return this.phase === 'place' && (this.together || this.current === id) ? this.hands[id]?.[0] || null : null;
  }

  /** Everybody the match is waiting for. */
  get waiting() {
    return this.phase === 'pick' ? this.order.filter((id) => this.mayPick(id)) : this.phase === 'place' ? this.order.filter((id) => this.holding(id)) : [];
  }

  /** Seconds left to pick or place, or null without a limit. */
  get left() {
    const limit = this._limit();
    return limit ? Math.max(0, limit - this.clock) : null;
  }

  _limit() {
    const seconds = this.limits?.[this.phase];
    return seconds ? seconds * (this.together && this.each === 2 ? 1.5 : 1) : 0;
  }

  pick(id, slot) {
    if (!this.mayPick(id) || !this.pile[slot] || this.pile[slot].taken) return false;
    const { item } = this.pile[slot];
    this.pile[slot].taken = id;
    this.took[id]++;
    this.hands[id].push(item);
    this._say('pick', { id, item });
    if (!this.together) {
      this.clock = 0;
      this.turn++;
    }
    this._pickedAll();
    return true;
  }

  _pickedAll() {
    if (this.phase !== 'pick' || (this.together ? this.waiting.length : this.turn < this.turns.length)) return;
    this.turn = 0;
    this._gift();
    this._enter('place');
    this._placedAll();
  }

  /** Three people fill an alley slowly: in the first rounds it gets something to stand on by itself. */
  _gift() {
    if (this.order.length !== 3 || this.round > 2) return;
    const item = this._any(['step', 'help'], ['hole', ...this.pile.map((s) => s.item)]);
    const at = item && choosePlace(this.level, this.pieces, item, this.trail, this.rng, null);
    if (!at) return;
    const piece = { id: this.nextPiece++, item, ...at, by: null };
    this.pieces.push(piece);
    this._rebuild();
    this._say('gift', { piece });
  }

  // ── Placing ───────────────────────────────────────────────────
  problem(id, x, y, rot) {
    const item = this.holding(id);
    return item ? placeProblem(this.level, this.pieces, item, x, y, rot) : 'Chưa tới lượt';
  }

  place(id, x, y, rot = 0) {
    const item = this.holding(id);
    if (!item || this.problem(id, x, y, rot)) return false;
    if (item === 'hammer') {
      const gone = this.pieces.find((p) => covers(p, x, y));
      this._remove(gone);
      this._say('remove', { id, piece: gone });
    } else {
      const piece = { id: this.nextPiece++, item, x, y, rot: rot % ITEMS[item].turns, by: id };
      this.pieces.push(piece);
      this._say('place', { id, piece });
      if (item === 'hole') {
        const first = this.half[id];
        if (!first) {
          this.half[id] = piece;
          this._rebuild();
          if (!this.together) this.clock = 0;
          return true; // The other half is still to come
        }
        first.pair = first.id;
        piece.pair = first.id;
        delete this.half[id];
      }
    }
    this._placed(id);
    return true;
  }

  /** A manhole goes together with its other half. */
  _remove(piece) {
    this.pieces = this.pieces.filter((p) => p !== piece && !(piece.pair && p.pair === piece.pair));
    for (const [id, first] of Object.entries(this.half)) if (first === piece) delete this.half[id];
  }

  /** Puts nothing this time. */
  skip(id) {
    if (!this.holding(id)) return false;
    if (this.half[id]) {
      const first = this.half[id];
      this._remove(first);
      this._say('remove', { id, piece: first });
    }
    this._placed(id);
    return true;
  }

  _placed(id) {
    this.hands[id].shift();
    if (!this.together) {
      this.clock = 0;
      this.turn++;
    }
    this._rebuild();
    this._placedAll();
  }

  _placedAll() {
    if (this.phase !== 'place' || (this.together ? this.waiting.length : this.turn < this.turns.length)) return;
    this._startCheck();
  }

  /** Somebody else decides: a computer player, or nobody was quick enough. */
  _act(id) {
    const p = this.player(id);
    if (this.phase === 'pick') {
      const behind = p.coins < Math.max(...this.active.map((o) => o.coins));
      this.pick(id, choosePick(this.pile, this.rng, behind));
      return;
    }
    const at = choosePlace(this.level, this.pieces, this.holding(id), this.trail, this.rng, id, this.half[id]);
    if (!at || !this.place(id, at.x, at.y, at.rot)) this.skip(id);
  }

  _build() {
    const { phase } = this;
    const late = this._limit() > 0 && this.clock >= this._limit();
    for (const id of this.waiting) {
      if (this.phase !== phase) return;
      const p = this.player(id);
      if (late || (p.bot && this.clock >= BOT_THINKS) || this.awayFor[id] >= AWAY_WAITS) {
        if (late && !p.bot) this._say('slow', { id });
        this._act(id);
        // Out of time means out of time: the second half of the manholes, too
        while (late && this.phase === phase && this.half[id] && this.holding(id)) this._act(id);
      }
    }
  }

  // ── Is there still a way through? ─────────────────────────────
  _startCheck() {
    this.search = new PathSearch(this.world, { rng: this.rng });
    this.shape = null;
    if (this.phase !== 'check') this._enter('check');
  }

  _work(search) {
    if (this.nodes) search.work(this.nodes);
    else search.workFor(SEARCH_MS);
    return search.done;
  }

  _check() {
    if (!this.search.done && !this._work(this.search)) return;
    if (this.search.gaveUp) {
      // Too much moves to try every moment. Only a way that is closed for good costs somebody their thing.
      this.shape ||= shapeSearch(this.world, this.rng);
      if (this.nodes) this.shape.work(this.nodes * SHAPE_NODES);
      else this.shape.workFor(SEARCH_MS * 1.5);
      if (!this.shape.done) return;
    }
    const { keys, trail, gaveUp } = this.shape || this.search;
    if (keys) this.trail = trail;
    // Blocked: the newest thing goes, until somebody can get through. The alley itself always can be crossed.
    const gone = keys || gaveUp ? null : this.pieces.at(-1);
    this.search = null;
    this.shape = null;
    if (!gone) {
      this._startReady();
      return;
    }
    this._remove(gone);
    this._rebuild();
    this._say('cleared', { piece: gone });
    this._startCheck();
  }

  // ── Running ───────────────────────────────────────────────────
  _startReady() {
    this.tick = 0; // Steps since "go", what everything that moves goes by
    this.order = this.order.filter((id) => !this.player(id).out);
    this.run = newRun(this.level, this.pieces, (RUN_SECONDS[this.order.length] || 45) * 60);
    // A step ahead at the start is worth a lot: whoever has least coins stands in front
    const laneOf = (id) => this.order.length - 1 - this.order.indexOf(id);
    this.runners = this.order.map((id) => newRacer(this.level, id, laneOf(id)));
    this.runners.sort((a, b) => this.players.findIndex((p) => p.id === a.id) - this.players.findIndex((p) => p.id === b.id));
    this.gain = {};
    this.plans = {};
    this.linger = 0;
    for (const p of this.active) {
      if (!p.bot) continue;
      const start = Math.round((this.sharp ? 0.3 + this.rng() * 0.8 : 0.9 + this.rng() * 1.9) / DT);
      const blind = this.rng() < (this.sharp ? 0.15 : 0.4);
      const search = new PathSearch(this.world, { lane: laneOf(p.id), from: start, blind, wobble: this.sharp ? 0.2 : 0.6, limit: BOT_TRIES, rng: this.rng });
      this.plans[p.id] = { search, start };
    }
    this._enter('ready');
  }

  _think() {
    const busy = Object.values(this.plans).find((p) => !p.search.done);
    if (busy) this._work(busy.search);
    return Boolean(busy);
  }

  /** The run begins. */
  go() {
    if (this.phase !== 'ready') return;
    this._enter('run');
    this._say('go');
  }

  /** Seconds since "go". */
  get time() {
    return (this.tick || 0) * DT;
  }

  get runSeconds() {
    return this.run.limit * DT;
  }

  _keysOf(r, keys) {
    const plan = this.plans[r.id];
    if (!plan) return keys[r.id] || 0;
    const n = r.tick - plan.start;
    if (n < 0 || r.state !== 'run') return 0;
    return plan.search.keys ? planKeys(plan.search.keys, n) : 2 | (n % 40 < 14 ? 4 : 0); // No idea: run and hop
  }

  /** One step of one runner. The server calls it for everybody at their own pace. */
  stepRunner(r, keys) {
    const { state } = r;
    stepRun(this.run, r, keys, this.events);
    if (r.state === 'home' && state === 'run') {
      this._places();
      Object.assign(this.events.at(-1), { place: r.place });
    }
  }

  _places() {
    placeHome(this.runners, (id) => this.order.indexOf(id));
  }

  /** seconds: how much time has passed since the last call. True once the run is over. */
  watch(seconds) {
    if (this.runners.some((r) => r.state === 'run')) return false;
    this.linger += seconds;
    if (this.linger < 1.1) return false;
    this._count();
    return true;
  }

  /** Nobody at the keyboard is running any more: the rest may go faster. */
  get watching() {
    return this.phase === 'run' && this.runners.every((r) => r.state !== 'run' || this.player(r.id).bot);
  }

  _count() {
    this._places();
    this.gain = {};
    for (const p of this.players) this.gain[p.id] = { place: 0, prize: 0, traps: 0, back: 0, sum: 0 };
    for (const r of this.runners) {
      const by = this.world.pieces[r.hit]?.by;
      if (r.state === 'dead' && by && by !== r.id && this.gain[by]) this.gain[by].traps++;
    }
    for (const r of this.runners) {
      const p = this.player(r.id);
      const g = this.gain[r.id];
      g.place = r.place;
      g.prize = PRIZES[r.place - 1] || 0;
      if (r.place && p.missed >= 2) g.back = COMEBACK;
      p.missed = r.place ? 0 : p.missed + 1;
      p.lastPlace = r.place;
      if (p.out) continue;
      g.sum = g.prize + g.back + Math.min(MAX_TRAPPED, g.traps) * TRAP_COINS;
      p.coins += g.sum;
    }
    this._enter('score');
  }

  _afterScore() {
    const people = this.active;
    const top = Math.max(0, ...people.map((p) => p.coins));
    if (top < this.goal && this.round < MAX_ROUNDS) {
      this._startRound();
      return;
    }
    // As many coins: whoever got to the van earlier in the last run
    const rank = (p) => p.lastPlace || 9;
    const best = people.filter((p) => p.coins === top).sort((a, b) => rank(a) - rank(b));
    const shared = best.length > 1 && rank(best[0]) === rank(best[1]);
    this.winner = shared ? null : best[0]?.id || null;
    if (!this.run) this._seat();
    this._enter('over');
  }

  /** Goes on from the coins without waiting. */
  next() {
    if (this.phase === 'score' && this.clock > 0.5) this._afterScore();
  }

  /** Somebody left for good. Their things stay where they are. */
  quit(id) {
    const p = this.player(id);
    if (!p || p.out) return;
    p.out = true;
    if (!this.order.includes(id)) return;
    if (this.half?.[id]) {
      this._remove(this.half[id]);
      this._rebuild();
    }
    const r = this.runners.find((o) => o.id === id);
    if (r?.state === 'run') Object.assign(r, { state: 'dead', gone: r.tick, hit: -1 });
    if (this.phase !== 'pick' && this.phase !== 'place') return;
    if (!this.together) return; // On one device nobody leaves alone
    this.order = this.order.filter((o) => o !== id);
    this._pickedAll();
    this._placedAll();
  }

  // ── The clock ─────────────────────────────────────────────────
  /** keys: { [player id]: KEY_* bits }. The server uses tickClock() instead and moves the runners itself. */
  step(keys = {}) {
    this.tickClock();
    if (this.phase === 'ready') {
      if (!this._think() && this.clock >= READY) this.go();
    } else if (this.phase === 'run') {
      this.tick++;
      for (const r of this.runners) this.stepRunner(r, this._keysOf(r, keys));
      this.watch(DT);
    }
  }

  tickClock() {
    this.clock += DT;
    for (const { id } of this.players) this.awayFor[id] = this.away[id] ? (this.awayFor[id] || 0) + DT : 0;
    if (this.phase === 'pick' || this.phase === 'place') this._build();
    else if (this.phase === 'check') this._check();
    else if (this.phase === 'score' && this.clock >= RESULT) this._afterScore();
  }
}
