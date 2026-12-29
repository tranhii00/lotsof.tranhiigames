import { letGo, openMoving, readMoving, setHeave, slap, stepAhead, takeThing, throwThing } from '../../shared/movingWorld.js';

const MAX_LEAD_MS = 250; // Never guess further ahead than this
const STEP_MS = 33;
const LATE_MS = 45; // An action may reach the server just after the state that comes back
const SNAP = 1.7; // Cells: further away than this is a jump, not a correction

const angleGap = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

/**
 * The page's copy of the house, ahead of the server by as long as a message takes there and back. My own steps and
 * actions show at once; when the server knows better, the difference fades out instead of jumping.
 */
export class MovingPredictor {
  constructor(myId) {
    this.myId = myId;
    this.world = null;
  }

  reset(house, packet) {
    this.world = packet ? openMoving(house, packet) : null;
    this.base = packet ? packet.i : []; // The last word of the server about every thing
    this.moves = []; // { at, mx, my } my stick
    this.acts = []; // { at, act }
    this.gaps = { players: {}, things: [] };
  }

  get me() {
    return this.world?.players[this.myId];
  }

  _remember(now, mx, my) {
    const last = this.moves.at(-1);
    if (!last || last.mx !== mx || last.my !== my) this.moves.push({ at: now, mx, my });
    while (this.moves.length > 1 && this.moves[1].at < now - 1000) this.moves.shift();
    this.acts = this.acts.filter((a) => a.at > now - 1000);
  }

  /** My stick as it was at a moment in the past. */
  _moveAt(at) {
    let found = this.moves[0];
    for (const m of this.moves) if (m.at <= at) found = m;
    return found;
  }

  step(now, dt, mx, my) {
    if (!this.world) return;
    this._remember(now, mx, my);
    if (this.me) Object.assign(this.me, { mx, my });
    stepAhead(this.world, dt);
    this.world.events.length = 0;
    this._fade(dt);
  }

  _fade(dt) {
    for (const [id, gap] of Object.entries(this.gaps.players)) {
      const k = Math.exp(-(id === this.myId ? 13 : 10) * dt);
      gap.x *= k;
      gap.y *= k;
    }
    const k = Math.exp(-11 * dt);
    for (const gap of this.gaps.things) {
      if (!gap) continue;
      gap.x *= k;
      gap.y *= k;
      gap.z *= k;
      gap.a *= k;
    }
  }

  _run(act) {
    if (act.a === 'take') return takeThing(this.world, this.myId);
    if (act.a === 'drop') return Boolean(letGo(this.world, this.myId));
    if (act.a === 'heave') return setHeave(this.world, this.myId, act.on);
    if (act.a === 'slap') return slap(this.world, this.myId, act.dx, act.dy);
    return throwThing(this.world, this.myId, act.dx, act.dy, act.p);
  }

  /** My button. Returns whether it does anything as far as the page can tell. */
  act(now, act) {
    if (!this.me || this.me.stun > 0) return false;
    const done = this._run(act);
    this.world.events.length = 0;
    if (done) this.acts.push({ at: now, act });
    return done;
  }

  onServerState(packet, now, rttMs) {
    if (!this.world) return;
    const before = this.view();
    const base = [...this.base];
    for (const thing of packet.i) base[thing[0]] = thing;
    this.base = base;
    readMoving(this.world, { ...packet, i: base });

    const lead = Math.max(2, Math.min(MAX_LEAD_MS, rttMs));
    const from = now - lead;
    let todo = this.acts.filter((a) => a.at > from - LATE_MS);
    for (let t = from; t < now - 0.5; ) {
      const step = Math.min(STEP_MS, now - t);
      t += step;
      for (const a of todo) if (a.at <= t) this._run(a.act);
      todo = todo.filter((a) => a.at > t);
      const move = this._moveAt(t);
      if (this.me && move) Object.assign(this.me, { mx: move.mx, my: move.my });
      stepAhead(this.world, step / 1000);
    }
    this.world.events.length = 0;

    for (const [id, p] of Object.entries(this.world.players)) {
      const old = before.players[id];
      const x = old ? old.x - p.x : 0;
      const y = old ? old.y - p.y : 0;
      this.gaps.players[id] = Math.hypot(x, y) > SNAP ? { x: 0, y: 0 } : { x, y };
    }
    this.gaps.things = this.world.things.map((it, n) => {
      const old = before.things[n];
      const gap = { x: old.x - it.x, y: old.y - it.y, z: old.z - it.z, a: angleGap(old.a, it.a) };
      return Math.hypot(gap.x, gap.y) > SNAP ? { x: 0, y: 0, z: 0, a: 0 } : gap;
    });
  }

  /** Positions to draw. */
  view() {
    const { world, gaps } = this;
    const players = {};
    for (const [id, p] of Object.entries(world.players)) {
      const gap = gaps.players[id];
      players[id] = { x: p.x + (gap?.x ?? 0), y: p.y + (gap?.y ?? 0) };
    }
    const things = world.things.map((it, n) => {
      const gap = gaps.things[n];
      return { x: it.x + (gap?.x ?? 0), y: it.y + (gap?.y ?? 0), z: it.z + (gap?.z ?? 0), a: it.a + (gap?.a ?? 0) };
    });
    return { world, players, things };
  }
}
