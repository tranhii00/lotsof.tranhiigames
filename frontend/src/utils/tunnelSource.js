// Where the lantern race on screen comes from: a game on this device, or the server.
import { tunnelBotKeys } from '../../shared/tunnelBot.js';
import { createRace, crossSection, makeWorld, mulberry32, stepRace, stepRunner, unpackRunner } from '../../shared/tunnelRules.js';

const TICKS_PER_MS = 0.06;
const TICK_AT = 7; // Where packRunner puts the step
const KEEP = 150; // Own steps remembered for corrections
const AHEAD = 26; // Steps others are carried forward from their last known place

const place = (course, r) => {
  const [x, y] = crossSection(course, r.f, r.x, r.h);
  return [x, y, -r.s];
};

/** What the scene draws. more: part of a step that has passed since the last whole one. */
function actorOf(course, r, meId, more = 0) {
  const moving = r.state === 'run' || r.state === 'lost' ? more / 60 : 0;
  const pos = place(course, { ...r, s: r.s + r.vs * moving, x: r.x + r.vx * moving, h: r.ground ? r.h : r.h + r.vh * moving });
  return { id: r.id, me: r.id === meId, r, pos };
}

/** A race against computer runners, or alone, on this device. */
export class LocalRace {
  constructor(meId) {
    this.meId = meId;
    this.race = null;
    this.keys = 0;
    this.tapped = 0; // Pressed since the last step, perhaps already let go again
    this.paused = false;
  }

  /** bots: { [id]: skill } */
  start(options, roster, bots = {}, readyS = 3) {
    this.race = createRace({ ...options, roster });
    this.bots = bots;
    this.memo = {};
    this.rng = mulberry32((options.seed || 1) * 31 + Date.now());
    this.clock = -readyS * 60;
    this.tick = 0;
    this.keys = 0;
    this.tapped = 0;
    this.version = (this.version || 0) + 1;
    // One thought before the start: the first one is slow, because the browser has not seen this code yet
    for (const r of this.race.runners) if (bots[r.id] && r.id !== this.meId) tunnelBotKeys(this.world, { ...r }, {}, () => 0.5);
  }

  get course() {
    return this.race?.course;
  }

  get world() {
    return this.race?.world;
  }

  runner(id = this.meId) {
    return this.race?.runners.find((r) => r.id === id);
  }

  setKeys(k) {
    if (this.paused) return;
    this.tapped |= k & ~this.keys;
    this.keys = k;
  }

  step(dt) {
    const out = [];
    if (!this.race || this.paused) return out;
    this.clock += Math.min(dt, 0.1) * 60;
    while (this.tick < Math.floor(this.clock)) {
      this.tick += 1;
      this.race.runners.forEach((r, i) => {
        const keys = r.id === this.meId ? this.keys | this.tapped : tunnelBotKeys(this.world, r, (this.memo[r.id] ??= {}), this.rng, { ...this.bots[r.id], phase: (i % 4) * 2 });
        stepRace(this.race, r, keys, out);
      });
      this.tapped = 0;
    }
    if (this.clock < 0) this.tapped = 0; // Nothing counts before the start
    return out;
  }

  actors() {
    if (!this.race) return [];
    const more = this.tick ? Math.max(0, this.clock - this.tick) : 0;
    return this.race.runners.map((r) => actorOf(this.course, r, this.meId, more));
  }
}

const same = (a, b) =>
  a.state === b.state && a.item === b.item && a.shield === b.shield && a.stun > 0 === b.stun > 0 && a.wings > 0 === b.wings > 0 && a.boost > 0 === b.boost > 0 && a.section === b.section && a.finish === b.finish &&
  Math.abs(a.s - b.s) < 0.05 && Math.abs(a.vs - b.vs) < 0.2 && (a.f !== b.f ? false : Math.abs(a.x - b.x) < 0.05 && Math.abs(a.h - b.h) < 0.05);

/** A race on the server. My own runner answers at once; the server's word is worked in when it differs. */
export class RemoteRace {
  constructor(meId, send) {
    this.meId = meId;
    this.send = send; // ({ n, e }) => void
    this.race = null;
    this.keys = 0;
    this.tapped = 0;
    this.resting = false; // The race is over: nobody moves and nothing is sent
    this.version = 0;
  }

  /** startAt: performance.now() of the starting shot. packs: { [id]: pack } when coming back into a race. */
  start(options, roster, startAt, { packs = {}, cracks = [], fx = [] } = {}) {
    this.race = createRace({ ...options, roster });
    this.heard = []; // What happened to others since the last picture
    this.told = []; // { k, tick }: my own doings that were already shown
    this.resting = false;
    this.tapped = 0;
    this.startAt = startAt;
    this.version += 1;
    this.past = new Map(); // Step -> { keys, state after it }
    this.news = [];
    this.sentTick = 0;
    this.off = {}; // id -> how far the picture still is from the truth
    this.base = {}; // id -> last known state of the others
    this.keys = 0;
    this.last = 0;
    for (const [p, t] of cracks) this.world.cracks.set(p, t);
    this.world.fx.push(...fx);
    this.ghostWorld = { ...makeWorld(this.course, options.last, this.world.crackBack), cracks: this.world.cracks, test: true };
    for (const r of this.race.runners) {
      if (packs[r.id]) unpackRunner(packs[r.id], r);
      this.base[r.id] = { ...r };
      if (r.id === this.meId) this.sentTick = r.tick;
    }
  }

  stop() {
    this.race = null;
  }

  get course() {
    return this.race?.course;
  }

  get world() {
    return this.race?.world;
  }

  get clock() {
    return (performance.now() - this.startAt) * TICKS_PER_MS;
  }

  runner(id = this.meId) {
    return this.race?.runners.find((r) => r.id === id);
  }

  setKeys(k) {
    if (this.resting) return;
    this.tapped |= k & ~this.keys;
    this.keys = k;
  }

  step(dt) {
    if (!this.race || this.resting) return [];
    const out = this.heard;
    this.heard = [];
    const fade = Math.exp(-9 * dt);
    for (const o of Object.values(this.off)) for (let i = 0; i < 3; i++) o[i] *= fade;
    const now = Math.floor(this.clock);
    const me = this.runner();
    if (me) {
      if (now - me.tick > 240) this.past.clear(); // Away for long: the server has moved on without me
      let guard = 240;
      while (me.tick < now && guard--) {
        const keys = this.keys | this.tapped;
        this.tapped = 0;
        if (keys !== me.keys) this.news.push(me.tick + 1, keys);
        const from = out.length;
        stepRunner(this.world, me, keys, out);
        for (let i = from; i < out.length; i++) this.told.push({ k: out[i].k, tick: me.tick });
        this.past.set(me.tick, { keys, state: { ...me } });
        this.past.delete(me.tick - KEEP);
      }
      if (now < 0) this.tapped = 0;
      const { fx } = this.world;
      if (fx.length > 40) fx.splice(0, fx.length, ...fx.filter((e) => e.at > me.tick - KEEP));
      if (this.news.length || me.tick - this.sentTick >= 6) this._send(me.tick);
    }
    for (const r of this.race.runners) if (r !== me) this._guess(r, now);
    return out;
  }

  _send(n) {
    if (n <= this.sentTick && !this.news.length) return;
    this.send({ n, e: this.news, s: this.race.options.seed });
    this.news = [];
    this.sentTick = n;
  }

  /** Others are shown where they should be by now, not where they were when the message left. */
  _guess(r, now) {
    const base = this.base[r.id];
    const to = Math.min(now, base.tick + AHEAD);
    if (r.tick > to || r.tick < base.tick) Object.assign(r, base);
    while (r.tick < to) {
      const before = { ...r };
      stepRunner(this.ghostWorld, r, base.keys & 7);
      if (r.state === 'lost' && base.state !== 'lost') {
        // Surely they jumped; the next message tells
        const s = r.s;
        const { tick } = r;
        Object.assign(r, before, { s, tick, h: 0, vh: 0 });
      }
    }
  }

  _keepPicture(r, change) {
    const before = place(this.course, r);
    change();
    const after = place(this.course, r);
    const o = (this.off[r.id] ??= [0, 0, 0]);
    let far = 0;
    for (let i = 0; i < 3; i++) {
      o[i] += before[i] - after[i];
      far += o[i] * o[i];
    }
    if (far > 30) o.fill(0);
  }

  /** packs: { id: pack }, events: what the server tells about cracked panels and items. */
  receive(packs, events) {
    if (!this.race) return;
    for (const e of events) {
      if (e.k === 'crack') {
        const t = this.world.cracks.get(e.p);
        if (t === undefined || e.t >= t + this.world.crackBack || e.t < t) this.world.cracks.set(e.p, e.t);
      } else if (e.k === 'fx') this.world.fx.push({ id: e.id, at: e.at, k: e.fx, v: e.v });
      // My own doings were shown the moment they happened, unless the page had guessed wrong
      const known = e.id === this.meId && e.k !== 'fx' ? this.told.findIndex((t) => t.k === e.k) : -1;
      if (known >= 0) this.told.splice(known, 1);
      else this.heard.push(e);
    }
    const heardUpTo = packs[this.meId]?.[TICK_AT];
    if (heardUpTo) this.told = this.told.filter((t) => t.tick > heardUpTo - 30);
    const now = Math.floor(this.clock);
    for (const r of this.race.runners) {
      const pack = packs[r.id];
      if (!pack) continue;
      if (r.id !== this.meId) {
        this._keepPicture(r, () => {
          unpackRunner(pack, this.base[r.id]);
          Object.assign(r, this.base[r.id]);
          this._guess(r, now);
        });
        continue;
      }
      const truth = unpackRunner(pack, { ...r });
      if (truth.tick <= this.last) continue;
      this.last = truth.tick;
      const mine = this.past.get(truth.tick);
      if (mine && same(mine.state, truth)) continue;
      if (!mine && truth.tick < r.tick - KEEP) continue;
      this._keepPicture(r, () => {
        const to = Math.max(r.tick, truth.tick);
        Object.assign(r, truth);
        while (r.tick < to) {
          const { keys } = this.past.get(r.tick + 1) || { keys: this.keys };
          stepRunner(this.world, r, keys);
          this.past.set(r.tick, { keys, state: { ...r } });
        }
      });
    }
  }

  actors() {
    if (!this.race) return [];
    const { clock } = this;
    return this.race.runners.map((r) => {
      const a = actorOf(this.course, r, this.meId, Math.max(0, Math.min(1, clock - Math.max(0, r.tick))));
      const o = this.off[r.id];
      if (o) for (let i = 0; i < 3; i++) a.pos[i] += o[i];
      return a;
    });
  }
}
