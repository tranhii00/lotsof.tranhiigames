import { ICE_CONFIG as C } from '../../shared/protocol.js';
import { walk } from '../../shared/bombRules.js';
import { footCell, iceLine, touchesCell, withLine } from '../../shared/iceRules.js';

const SMOOTH_RATE = 14; // How fast a correction of my own position fades out (1/s)
const SNAP_DISTANCE = 2.5;
const MAX_REPLAY_MS = 400;
const INTERP_MS = 85; // Everyone else is drawn this far in the past, between two real snapshots
const PENDING_MS = 700; // Ice or a picked fruit the server never confirmed goes back to what it was
const REACH = 0.55; // A little closer than the server asks for, so I never pick a fruit that stays

/**
 * My own character, my ice and the fruit I pick react instantly; the server's word replaces the guess when
 * it arrives. Everybody else and the monsters are interpolated.
 */
export class IcePredictor {
  constructor(myId) {
    this.myId = myId;
    this.reset(null, new Set());
  }

  /** world: a full board from the server (or null). hot: cells where ice melts. */
  reset(world, hot) {
    this.hot = hot;
    this.players = { ...world?.players };
    this.mobs = world?.mobs || [];
    this.fruits = world?.fruits || [];
    this.serverGrid = world?.grid || '';
    this.grid = this.serverGrid;
    this.me = this.players[this.myId] ? { ...this.players[this.myId] } : null;
    this.offset = { x: 0, y: 0 };
    this.pending = []; // { at, dt, d, d2, held }
    this.lines = []; // My ice the server has not confirmed: { at, seq, make, cells }
    this.eaten = new Map(); // fruit id -> when I picked it
    this.iceAt = 0;
    this.snapshots = [];
    this.clockOffset = null;
  }

  _rebuildGrid() {
    this.grid = this.lines.reduce((grid, line) => withLine(grid, line), this.serverGrid);
  }

  _advance({ dt, d, d2, held }) {
    const { me } = this;
    const speed = me.role === 'catch' ? C.CATCHER_SPEED : C.SPEED;
    const walked = held ? 0 : walk(me, d, d2, speed * dt, this.grid, []);
    me.moving = walked > 0;
    if (!held && (walked || d)) me.face = walked || d;
  }

  /** Advance one rendered frame. held: catchers wait a moment at the start. Returns a fruit I just reached, or null. */
  step(now, dt, d, d2, held = false) {
    const fade = Math.exp(-SMOOTH_RATE * dt);
    this.offset.x *= fade;
    this.offset.y *= fade;
    this._expire(now);
    if (!this.me || this.me.down) return null;
    const step = { at: now, dt, d, d2, held };
    this.pending.push(step);
    this._advance(step);
    if (this.me.role === 'catch') return null;
    const fruit = this.fruits.find(
      ([id, , c, r]) => !this.eaten.has(id) && Math.hypot(c - this.me.x, r - this.me.y) < REACH
    );
    if (!fruit) return null;
    this.eaten.set(fruit[0], now);
    return fruit;
  }

  _expire(now) {
    for (const [id, at] of this.eaten) if (now - at > PENDING_MS) this.eaten.delete(id);
    const n = this.lines.length;
    this.lines = this.lines.filter((l) => now - l.at < PENDING_MS);
    if (this.lines.length !== n) this._rebuildGrid();
  }

  /** The button. Returns { c, r, d, make, cells } to send and to show, or null when nothing happens. */
  useIce(now, seq, wanted = 0) {
    const { me } = this;
    if (!me || me.down || now < this.iceAt) return null;
    const d = wanted || me.face;
    const from = footCell(me, d);
    const others = Object.entries(this.players).filter(([id]) => id !== this.myId).map(([, p]) => p);
    const bodies = [me, ...others, ...this.mobs.filter((m) => m.kind !== 'bat')];
    const taken = (c, r) => bodies.some((b) => touchesCell(b, c, r));
    const smash = me.role === 'catch';
    const line = iceLine(this.grid, this.hot, taken, { ...from, d }, smash);
    if (line.cells.length === 0) return null;
    me.face = d;
    this.iceAt = now + (smash ? C.SMASH_COOLDOWN_MS : C.ICE_COOLDOWN_MS);
    this.lines.push({ at: now, seq, ...line });
    this._rebuildGrid();
    return { ...from, d, ...line };
  }

  /** Reconcile with an authoritative snapshot received at local time recvAt. */
  onServerState(state, recvAt, rttMs) {
    const { t } = state;
    // Smoothed server clock -> local arrival time, so network jitter does not shake the replay window
    const sample = t - recvAt;
    if (this.clockOffset === null || Math.abs(sample - this.clockOffset) > 250) this.clockOffset = sample;
    else this.clockOffset += (sample - this.clockOffset) * (sample > this.clockOffset ? 0.14 : 0.04);

    const players = {};
    for (const [id, p] of Object.entries(state.players)) players[id] = { ...this.players[id], ...p };
    this.players = players;
    this.mobs = state.mobs;
    if (state.fruits) this.fruits = state.fruits;
    if (state.grid) this.serverGrid = state.grid;
    this.snapshots.push({ t, players, mobs: state.mobs });
    if (this.snapshots.length > 12) this.snapshots.shift();

    const mine = players[this.myId];
    if (mine) this.lines = this.lines.filter((l) => l.seq > mine.seq);
    this._rebuildGrid();
    if (!mine) {
      this.me = null;
      return;
    }
    const before = this.getMyPosition();
    // clockOffset already contains one downlink delay; subtracting the full round trip therefore lands
    // on the last local input the server had received at time t
    const cutoff = Math.max(t - this.clockOffset - rttMs, recvAt - MAX_REPLAY_MS);
    this.pending = this.pending.filter((s) => s.at > cutoff);
    this.me = { ...mine };
    if (mine.down) {
      this.pending = [];
      return;
    }
    for (const step of this.pending) this._advance(step);
    if (!before) return;
    const x = before.x - this.me.x;
    const y = before.y - this.me.y;
    this.offset = Math.hypot(x, y) < SNAP_DISTANCE ? { x, y } : { x: 0, y: 0 };
  }

  getMyPosition() {
    return this.me ? { x: this.me.x + this.offset.x, y: this.me.y + this.offset.y } : null;
  }

  /** Everything the scene needs to draw at local time now. */
  getView(now) {
    const at = now + (this.clockOffset ?? 0) - INTERP_MS;
    const snaps = this.snapshots;
    let i = snaps.length - 1;
    while (i > 0 && snaps[i - 1].t > at) i--;
    const next = snaps[i];
    const prev = snaps[i - 1];
    const k = prev && next ? Math.max(0, Math.min(1, (at - prev.t) / (next.t - prev.t || 1))) : 1;
    const blend = (a, b, latest) => {
      const to = b || latest;
      if (!a || Math.hypot(to.x - a.x, to.y - a.y) > SNAP_DISTANCE) return { x: to.x, y: to.y };
      return { x: a.x + (to.x - a.x) * k, y: a.y + (to.y - a.y) * k };
    };

    const players = {};
    for (const [id, p] of Object.entries(this.players)) {
      players[id] =
        id === this.myId && this.me && !this.me.down
          ? { ...this.me, ...this.getMyPosition() }
          : { ...p, ...blend(prev?.players[id], next?.players[id], p) };
    }
    const find = (snap, id) => snap?.mobs.find((m) => m.id === id);
    const mobs = this.mobs.map((m) => ({ ...m, ...blend(find(prev, m.id), find(next, m.id), m) }));
    return { players, mobs, grid: this.grid, fruits: this.fruits.filter(([id]) => !this.eaten.has(id)) };
  }
}
