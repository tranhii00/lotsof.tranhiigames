// Where the archery screen gets its pictures from: a game running on this device, or the server.
// Both hand over { setup, sample(), step(dt), input(), shoot() }, so the screen does not care.
import { playBot } from '../../shared/archerBot.js';
import { STEP_S, createArcherState, packArchers, pickBlessing, setInput, setupOf, shoot, stepArchers, unpackArchers } from '../../shared/archerRules.js';

// Events that change what the screen shows for longer than a moment
const LASTING = ['setup', 'go', 'roundEnd', 'waveEnd', 'offers', 'over'];

const mix = (a, b, k) => a + (b - a) * k;
const mixAngle = (a, b, k) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;

/** Keeps the last few snapshots and shows the moment `clock` between two of them. */
const TINY = 1e-6; // Rounding of the clock: pictures and events must agree about what has been reached

export class ArcherTimeline {
  constructor() {
    this.clear();
  }

  clear() {
    this.frames = []; // { time, view, events }
    this.clock = 0;
  }

  push(pack, events = []) {
    const view = unpackArchers(pack);
    this.frames.push({ time: view.time, view, events });
    if (this.frames.length <= 40) return;
    const missed = this.frames.splice(0, this.frames.length - 40).flatMap((f) => f.events);
    this.frames[0].events.unshift(...missed.filter((e) => LASTING.includes(e.k)));
  }

  get latest() {
    return this.frames.at(-1)?.time ?? 0;
  }

  /** Events of all snapshots the clock has reached. */
  due() {
    const out = [];
    for (const f of this.frames) {
      if (f.time > this.clock + TINY) break;
      if (f.events.length) out.push(...f.events.splice(0));
    }
    return out;
  }

  sample() {
    const { frames, clock } = this;
    if (!frames.length) return null;
    let i = frames.length - 1;
    while (i > 0 && frames[i].time > clock + TINY) i--;
    const a = frames[i].view;
    const b = frames[i + 1]?.view;
    if (!b || b.rev !== a.rev || clock <= a.time) return a;
    const k = Math.min(1, (clock - a.time) / Math.max(1e-4, b.time - a.time));
    const old = new Map(a.arrows.map((x) => [x.id, x]));
    const oldGift = new Map(a.lanterns.map((x) => [x.id, x]));
    return {
      ...a,
      time: clock,
      flood: mix(a.flood, b.flood, k),
      puppets: a.puppets.map((p, n) => {
        const q = b.puppets[n];
        // Coming back out of the water is a jump, not a flight across the screen
        const jump = Math.abs(p.p[4] - q.p[4]) + Math.abs(p.p[5] - q.p[5]) > 1.6;
        return { ...(k > 0.5 ? q : p), aim: mixAngle(p.aim, q.aim, k), pull: q.pull < p.pull - 0.3 ? q.pull : mix(p.pull, q.pull, k), p: jump ? q.p : p.p.map((v, j) => mix(v, q.p[j], k)) };
      }),
      arrows: b.arrows.map((x) => {
        const o = old.get(x.id);
        return o ? { ...x, x: mix(o.x, x.x, k), y: mix(o.y, x.y, k), a: mixAngle(o.a, x.a, k) } : x;
      }),
      lanterns: b.lanterns.map((x) => {
        const o = oldGift.get(x.id);
        return o ? { ...x, x: mix(o.x, x.x, k), y: mix(o.y, x.y, k) } : x;
      }),
    };
  }
}

/** The whole match on this device. options: see createArcherState. */
export class LocalSource {
  constructor(options, meId) {
    this.meId = meId;
    this.state = createArcherState(options);
    this.timeline = new ArcherTimeline();
    this.spare = 0;
    this.slow = 0; // Seconds of slow motion left
    this.paused = false;
    this.setup = setupOf(this.state);
    this._keep(stepArchers(this.state));
  }

  _keep(events) {
    this.timeline.push(
      packArchers(this.state),
      events.map((e) => (e.k === 'setup' ? { k: 'setup', setup: setupOf(this.state) } : e))
    );
  }

  step(dt) {
    if (this.paused) return [];
    let speed = 1;
    if (this.slow > 0) {
      this.slow -= dt;
      speed = 0.3;
    }
    this.spare = Math.min(0.12, this.spare + dt * speed);
    while (this.spare >= STEP_S) {
      this.spare -= STEP_S;
      for (const p of this.state.puppets) if (p.bot) playBot(this.state, p);
      this._keep(stepArchers(this.state));
    }
    // Time stops with the match: without this the very last step would stay unseen
    this.timeline.clock = this.state.phase === 'over' ? this.timeline.latest : this.state.time - STEP_S + this.spare;
    const events = this.timeline.due();
    for (const e of events) if (e.k === 'setup') this.setup = e.setup;
    return events;
  }

  sample() {
    return this.timeline.sample();
  }

  input(change) {
    if (!this.paused) setInput(this.state, this.meId, change);
  }

  shoot(aim, power) {
    return !this.paused && shoot(this.state, this.meId, aim, power);
  }

  bless(choice) {
    pickBlessing(this.state, this.meId, choice);
  }

  slowMotion(seconds) {
    this.slow = seconds;
  }
}

const DELAY_S = 0.075; // A little behind the newest message, so a late one leaves no gap
const SEND_EVERY_MS = 40;

/** A match on the server. send(change) and fire(shot) go out over the socket. */
export class RemoteSource {
  constructor(meId, { send, fire }) {
    this.meId = meId;
    this.send = send;
    this.fire = fire;
    this.timeline = new ArcherTimeline();
    this.setup = null;
    this.waiting = {};
    this.sent = {};
    this.sentAt = 0;
    this.fullAt = 0;
  }

  reset(setup, pack) {
    this.timeline.clear();
    this.setup = setup;
    this.sent = {};
    this.waiting = {};
    if (!pack) return;
    this.timeline.push(pack);
    this.timeline.clock = this.timeline.latest;
  }

  receive(pack, events) {
    if (this.setup) this.timeline.push(pack, events);
  }

  step(dt) {
    const t = this.timeline;
    const want = t.latest - DELAY_S;
    t.clock += dt;
    const off = want - t.clock;
    if (Math.abs(off) > 0.35) t.clock = want;
    else t.clock += off * Math.min(1, dt * 4);
    const events = t.due();
    for (const e of events) {
      if (e.k !== 'setup') continue;
      this.setup = e.setup;
      this.sent = {}; // A fresh puppet knows nothing of keys that are still held
    }
    this._flush(false);
    return events;
  }

  sample() {
    return this.setup ? this.timeline.sample() : null;
  }

  input(change) {
    let urgent = false;
    const at = performance.now();
    if ((change.k || change.d) && at - this.fullAt > 300) {
      // The server forgets held keys when the puppet falls over: say it again now and then
      this.fullAt = at;
      this.sent = {};
    }
    for (const [key, value] of Object.entries(change)) {
      // The special arrow only comes here on a press, and the server may have changed it meanwhile
      if (key !== 'x' && (this.waiting[key] ?? this.sent[key]) === value) continue;
      this.waiting[key] = value;
      if (key !== 'a' && key !== 'p') urgent = true;
    }
    if (urgent) this._flush(true);
  }

  _flush(now) {
    const at = performance.now();
    if (!Object.keys(this.waiting).length || (!now && at - this.sentAt < SEND_EVERY_MS)) return;
    const out = { ...this.waiting };
    if (out.a !== undefined) out.a = Math.round(out.a * 1000);
    if (out.p !== undefined) out.p = Math.round(out.p * 100);
    this.send(out);
    Object.assign(this.sent, this.waiting);
    this.waiting = {};
    this.sentAt = at;
  }

  shoot(aim, power) {
    this.waiting = {};
    this.sent = { ...this.sent, d: false, a: aim, p: 0 };
    this.fire({ a: Math.round(aim * 1000), p: Math.round(power * 100) });
    return true;
  }
}
