// Where the match of "Hẻm Lắm Bẫy" on screen comes from: this device, or the server. AlleyStage asks both the same things.
import { AlleyMatch } from '../../shared/alleyMatch.js';
import { DT, LEVELS, placeProblem } from '../../shared/alleyRules.js';
import { newRacer, newRun, placeHome, sameRacer, stepRun, unpackRacer } from '../../shared/alleyRun.js';

const FAST = 2.5; // Speed once nobody at the keyboard is running any more
const TICKS_PER_MS = 0.06;
const KEEP = 150; // Own steps remembered for corrections
const AHEAD = 26; // Steps others are carried forward from their last known place
const PENDING_MS = 2000; // An answer that takes longer is not coming
const BEHIND = 8; // Steps my clock may be behind the server's before it is put right...
const HURRY = 2; // ...by so many steps with every message, which is about twice the speed...
const LOST = 90; // ...or at once when it is this far behind
const MOST_NEWS = 200; // Events kept while the page is in the background and nobody asks for them

/** Before a step: where the runner was, so the picture can be drawn between two steps. */
const remember = (r) => {
  r.px = r.x;
  r.py = r.y;
};

/** A match against the computer, or two people at one keyboard. */
export class LocalAlley extends AlleyMatch {
  constructor(options) {
    super(options);
    this.owed = 0;
    this.blend = 1;
  }

  /** keys: { [player id]: KEY_* bits }. True when they were used. */
  advance(dt, keys) {
    const stepped = this.owed + dt * (this.watching ? FAST : 1) >= DT;
    this.owed += dt * (this.watching ? FAST : 1);
    const start = performance.now();
    while (this.owed >= DT) {
      this.owed -= DT;
      this.runners.forEach(remember);
      this.step(keys);
      if (performance.now() - start > 30) this.owed = 0; // Too slow to catch up: rather a little late than frozen
    }
    this.blend = this.owed / DT;
    return stepped;
  }
}

/** A match on the server. My own runner answers at once; the server's word is worked in when it differs. */
export class RemoteAlley {
  constructor(meId, { sendKeys, sendAction }) {
    Object.assign(this, { meId, sendKeys, sendAction });
    this.together = true;
    this.watching = false;
    this.current = null;
    this.stage = null;
    this.round = 1;
    this.goal = 20;
    this.level = LEVELS[0];
    this.pieces = [];
    this.pile = [];
    this.players = [];
    this.order = [];
    this.each = 1;
    this.took = {};
    this.hands = {};
    this.half = {};
    this.gain = {};
    this.winner = null;
    this.runners = [];
    this.run = newRun(this.level, [], 0);
    this.events = [];
    this.blend = 1;
    this.heardUpTo = 0;
    this.runRound = 0; // The round the runners belong to
    this.stopped = 0;
    this.pending = null;
  }

  // ── What AlleyStage asks ──────────────────────────────────────
  get clock() {
    return (performance.now() - this.startAt) * TICKS_PER_MS;
  }

  get running() {
    return this.stage === 'ready' || this.stage === 'run';
  }

  get phase() {
    if (!this.running) return this.stage || 'over';
    return this.clock >= 0 ? 'run' : 'ready';
  }

  get time() {
    return this.running ? Math.max(0, this.clock * DT) : this.stopped;
  }

  get world() {
    return this.run.world;
  }

  get runSeconds() {
    return this.run.limit * DT;
  }

  get left() {
    return this.deadline ? Math.max(0, (this.deadline - performance.now()) / 1000) : null;
  }

  player(id) {
    return this.players.find((p) => p.id === id);
  }

  get _sign() {
    return `${this.round}:${this.stage}:${this.took[this.meId]}:${this.hands[this.meId]?.length}:${Boolean(this.half[this.meId])}`;
  }

  get _waits() {
    if (this.pending && (this.pending.sign !== this._sign || performance.now() - this.pending.at > PENDING_MS)) this.pending = null;
    return Boolean(this.pending);
  }

  _todo(id) {
    if (this.player(id)?.out) return false;
    return this.stage === 'pick' ? this.took[id] < this.each : this.stage === 'place' && this.hands[id]?.length > 0;
  }

  get waiting() {
    const waits = this._waits;
    return this.order.filter((id) => this._todo(id) && !(waits && id === this.meId));
  }

  mayPick(id) {
    return this.stage === 'pick' && id === this.meId && this._todo(id) && !this._waits;
  }

  holding(id) {
    return this.stage === 'place' && id === this.meId && this._todo(id) && !this._waits ? this.hands[id][0] : null;
  }

  problem(id, x, y, rot) {
    const item = this.holding(id);
    return item ? placeProblem(this.level, this.pieces, item, x, y, rot) : 'Chưa tới lượt';
  }

  _act(action) {
    this.pending = { sign: this._sign, at: performance.now() };
    this.sendAction({ r: this.round, ...action });
    return true;
  }

  pick(id, slot) {
    return this.mayPick(id) && Boolean(this.pile[slot]) && !this.pile[slot].taken && this._act({ a: 'pick', slot });
  }

  place(id, x, y, rot = 0) {
    return !this.problem(id, x, y, rot) && this._act({ a: 'place', x, y, rot });
  }

  skip(id) {
    return Boolean(this.holding(id)) && this._act({ a: 'skip' });
  }

  next() {} // The server goes on by itself

  drain() {
    const list = this.events;
    this.events = [];
    return list;
  }

  // ── News from the server ──────────────────────────────────────
  /** view: see buildPayload in worker/games/trapAlley.js. heard: [{ n, e }]. fresh: a new match, or back after a lost connection. */
  apply(view, { startAt, deadline, heard, fresh }) {
    const { roster, quit, coins } = view;
    this.players = roster.map((p) => ({ ...p, bot: false, coins: coins[p.id] || 0, out: Boolean(quit[p.id]) }));
    this.goal = view.goal;
    this.round = view.round;
    this.level = LEVELS[view.level] || LEVELS[0];
    this.deadline = deadline;
    if (fresh) this.pending = null;

    if (!view.stage) {
      // The match is over and the page came back to it
      if (this.running) this.stopped = this.time;
      this.stage = 'over';
      if (fresh) Object.assign(this, { runners: [], pieces: [], run: newRun(this.level, [], 0), order: roster.map((p) => p.id) });
      return;
    }
    if (this.running && view.stage !== 'ready' && view.stage !== 'run') this.stopped = this.time;
    this.stage = view.stage;
    for (const key of ['order', 'each', 'took', 'pile', 'hands', 'half', 'gain', 'winner', 'pieces']) this[key] = view[key];

    const moving = this.running || view.stage === 'score';
    if (moving && (fresh || this.runRound !== view.round)) this._begin(view, startAt);
    else if (!moving && view.stage !== 'over') {
      this.runners = [];
      this.runRound = 0;
      this.run = newRun(this.level, this.pieces, 0);
    } else if (view.stage === 'score') this._settle(view);

    for (const { n, e } of heard) {
      if (n <= this.heardUpTo) continue;
      this.heardUpTo = n;
      if (e.k === 'go' || (e.k === 'phase' && e.phase === 'run')) continue; // Said here by my own clock
      if (e.id === this.meId && this._known(e)) continue;
      this.events.push(e);
    }
    if (view.refused) this.events.push({ k: 'refused', text: view.refused });
    if (view.refused !== undefined) this.pending = null;
  }

  _begin(view, startAt) {
    this.runRound = view.round;
    this.startAt = startAt;
    this.run = newRun(this.level, this.pieces, view.limit);
    this.run.fell = [...view.fell];
    this.blindRun = { ...this.run, quiet: true }; // Others set nothing off here: the server tells
    this.myFell = {};
    this.runners = this.players.filter((p) => view.racers[p.id]).map((p) => unpackRacer(view.racers[p.id], newRacer(this.level, p.id, 0)));
    this.runners.forEach(remember);
    this.base = Object.fromEntries(this.runners.map((r) => [r.id, { ...r }]));
    this.past = new Map(); // Step -> { keys, state after it }
    this.told = []; // { k, tick }: my own doings that were already shown
    this.news = [];
    this.sentTick = this._me()?.tick || 0;
    this.last = 0;
    this.said = this.clock >= 0;
    this._rank();
  }

  /** The run is over: everybody as the server saw them last. */
  _settle(view) {
    for (const r of this.runners) if (view.racers[r.id]) unpackRacer(view.racers[r.id], r);
    this.runners.forEach(remember);
    this._rank();
  }

  _me() {
    return this.runners.find((r) => r.id === this.meId);
  }

  _rank() {
    placeHome(this.runners, (id) => this.order.indexOf(id));
  }

  /** Was this doing of mine shown the moment it happened? */
  _known(e) {
    const i = this.told?.findIndex((t) => t.k === e.k) ?? -1;
    if (i >= 0) this.told.splice(i, 1);
    return i >= 0;
  }

  // ── The clock ─────────────────────────────────────────────────
  advance(dt, keys) {
    const fade = Math.exp(-9 * dt);
    for (const r of this.runners) {
      r.ox = (r.ox || 0) * fade;
      r.oy = (r.oy || 0) * fade;
    }
    if (!this.running || !this.runners.length) {
      this.blend = 1;
      return true;
    }
    const { clock } = this;
    this.blend = clock > 0 ? clock % 1 : 1;
    if (clock < 0) return true;
    if (!this.said) {
      this.said = true;
      this.events.push({ k: 'phase', phase: 'run' }, { k: 'go' });
    }
    const now = Math.floor(clock);
    const me = this._me();
    const stepped = !me || me.tick < now;
    if (me && !this.player(this.meId)?.out) this._own(me, now, keys[this.meId] || 0);
    for (const r of this.runners) if (r !== me) this._guess(r, now);
    return stepped;
  }

  _own(me, now, keys) {
    if (now - me.tick > 240) this.past.clear(); // Away for long: the server has moved on without me
    let guard = 240;
    while (me.tick < now && guard--) {
      if (keys !== me.keys) this.news.push(me.tick + 1, keys);
      const from = this.events.length;
      remember(me);
      stepRun(this.run, me, keys, this.events);
      for (const e of this.events.slice(from)) {
        this.told.push({ k: e.k, tick: me.tick });
        if (e.k === 'home') {
          this._rank();
          e.place = me.place;
        }
        if (e.k === 'shake') this.run.fell.forEach((n, k) => n === me.tick && (this.myFell[k] = n));
      }
      this.past.set(me.tick, { keys, state: { ...me } });
      this.past.delete(me.tick - KEEP);
    }
    if (me.tick > this.sentTick && (this.news.length || me.tick - this.sentTick >= 6)) {
      // A long absence may leave more changes than one message may hold
      this.sendKeys({ n: me.tick, e: this.news.slice(-80), s: this.round });
      this.news = [];
      this.sentTick = me.tick;
    }
  }

  /** Others are shown where they should be by now, not where they were when the message left. */
  _guess(r, now) {
    const base = this.base[r.id];
    const to = Math.min(now, base.tick + AHEAD);
    if (r.tick > to || r.tick < base.tick) Object.assign(r, base);
    while (r.tick < to) {
      const before = { ...r };
      remember(r);
      stepRun(this.blindRun, r, base.keys & 3);
      if (r.state !== base.state) Object.assign(r, before, { tick: before.tick + 1, px: before.x, py: before.y }); // Whether it got them or not, the next message tells
    }
  }

  _keepPicture(r, change) {
    const { x, y } = r;
    change();
    r.ox = (r.ox || 0) + x - r.x;
    r.oy = (r.oy || 0) + y - r.y;
    if (Math.hypot(r.ox, r.oy) > 4) Object.assign(r, { ox: 0, oy: 0 });
    r.px = r.x - r.vx * DT * (r.state === 'run' ? 1 : 0);
    r.py = r.ground || r.state !== 'run' ? r.y : r.y - r.vy * DT;
  }

  /**
   * A phone that slept, or a first message that came late, leaves my clock behind for the whole run. The server does not
   * wait that long: it moves my runner on by itself, and a clock behind that runner would never read a key again.
   */
  _setClock(theirs, mine) {
    const { clock } = this;
    let next = clock;
    if (theirs - clock > LOST) next = theirs;
    else if (theirs - clock > BEHIND) next = clock + HURRY;
    if (mine > next) next = mine + 1;
    this.startAt -= (next - clock) / TICKS_PER_MS;
  }

  /** s: round, n: the server's clock, r: { id: pack }, f: when each pot was set off, e: what happened to the others. */
  receive({ s, n = 0, r: packs, f, e: events }) {
    if (!this.running || s !== this.runRound) return;
    this._setClock(n, packs[this.meId]?.[0] || 0);
    const now = Math.max(0, Math.floor(this.clock));
    const mine = packs[this.meId];
    const heardTick = mine ? mine[0] : 0;
    f.forEach((theirs, k) => {
      const own = this.run.fell[k];
      if (own === theirs) return;
      // I set it off just now and the server has not got that far
      const ahead = own === this.myFell[k] && own > heardTick && (own - theirs) * DT >= this.world.pots[k].cycle;
      if (!ahead) this.run.fell[k] = theirs;
    });
    for (const e of events) if (e.id !== this.meId || !this._known(e)) this.events.push(e);
    if (this.events.length > MOST_NEWS) this.events.splice(0, this.events.length - MOST_NEWS);
    this.told = this.told.filter((t) => t.tick > heardTick - 30);

    for (const r of this.runners) {
      const pack = packs[r.id];
      if (!pack) continue;
      if (r.id !== this.meId) {
        this._keepPicture(r, () => {
          unpackRacer(pack, this.base[r.id]);
          unpackRacer(pack, r);
          this._guess(r, now);
        });
        continue;
      }
      if (pack[0] <= this.last) continue;
      this.last = pack[0];
      const truth = unpackRacer(pack, { ...r });
      const known = this.past.get(truth.tick);
      if (known && sameRacer(known.state, truth)) continue;
      if (!known && truth.tick < r.tick - KEEP) continue;
      this._keepPicture(r, () => {
        const to = Math.max(r.tick, truth.tick);
        unpackRacer(pack, r);
        while (r.tick < to) {
          const { keys } = this.past.get(r.tick + 1) || { keys: r.keys };
          stepRun(this.run, r, keys);
          this.past.set(r.tick, { keys, state: { ...r } });
        }
      });
    }
    this._rank();
  }
}
