import { BOMB_CONFIG } from '../../shared/protocol.js';
import { bombCovers, findKick, walk, walkSpeed } from '../../shared/bombRules.js';

const SMOOTH_RATE = 14; // How fast a correction of my own position fades out (1/s)
const SNAP_DISTANCE = 2.5;
const MAX_REPLAY_MS = 400;
const INTERP_MS = 85; // Everyone else is drawn this far in the past, between two real snapshots
const GHOST_MS = 700; // A bomb the server never confirmed disappears again

/**
 * My own character reacts instantly: local steps the server has not seen yet are replayed on top of
 * every snapshot. Opponents and kicked bombs are interpolated instead, because guessing their turns
 * in a maze would look worse than showing them a few frames late.
 */
export class BombPredictor {
  constructor(myId) {
    this.myId = myId;
    this.reset({ players: {}, bombs: [], grid: '' });
  }

  reset({ players, bombs, grid }) {
    this.players = { ...players };
    this.bombs = bombs;
    this.grid = grid;
    this.me = players[this.myId] ? { ...players[this.myId] } : null;
    this.offset = { x: 0, y: 0 };
    this.pending = []; // { at, dt, d, d2 }
    this.ghosts = []; // My bombs that are not confirmed yet
    this.snapshots = [];
    this.clockOffset = null;
  }

  _allBombs() {
    return this.ghosts.length > 0 ? [...this.bombs, ...this.ghosts] : this.bombs;
  }

  _advance({ dt, d, d2 }) {
    const { me } = this;
    const bombs = this._allBombs();
    // Stop at a bomb I am about to kick; the server is the one that sends it sliding
    const kicks = (dir) => Boolean(findKick(me, dir, this.grid, bombs, Object.values(this.players)));
    const walked = walk(me, d, d2, walkSpeed(me.speed) * dt, this.grid, bombs, kicks);
    me.moving = walked > 0;
    if (walked || d) me.face = walked || d;
  }

  /** Advance one rendered frame with the current local input. */
  step(now, dt, d, d2) {
    const fade = Math.exp(-SMOOTH_RATE * dt);
    this.offset.x *= fade;
    this.offset.y *= fade;
    this.ghosts = this.ghosts.filter((g) => now - g.at < GHOST_MS);
    if (!this.me?.alive) return;
    const step = { at: now, dt, d, d2 };
    this.pending.push(step);
    this._advance(step);
  }

  /** Show my bomb right away. Returns its cell, or null when no bomb can be placed here. */
  placeBomb(now) {
    const { me } = this;
    if (!me?.alive) return null;
    const mine = this._allBombs().filter((b) => b.owner === this.myId).length;
    const c = Math.round(me.x);
    const r = Math.round(me.y);
    if (mine >= me.bombs || this._allBombs().some((b) => bombCovers(b, c, r))) return null;
    this.ghosts.push({
      id: `ghost${now}`,
      owner: this.myId,
      x: c,
      y: r,
      range: me.range,
      slide: 0,
      left: BOMB_CONFIG.FUSE_MS,
      at: now,
    });
    return { c, r };
  }

  /** Reconcile with an authoritative snapshot received at local time recvAt. */
  onServerState({ t, players, bombs, grid }, recvAt, rttMs) {
    // Smoothed server clock -> local arrival time, so network jitter does not shake the replay window
    const sample = t - recvAt;
    if (this.clockOffset === null || Math.abs(sample - this.clockOffset) > 250) this.clockOffset = sample;
    else this.clockOffset += (sample - this.clockOffset) * (sample > this.clockOffset ? 0.14 : 0.04);

    this.players = players;
    this.bombs = bombs;
    if (grid) this.grid = grid;
    this.ghosts = this.ghosts.filter(
      (g) => !bombs.some((b) => b.owner === this.myId && bombCovers(b, g.x, g.y))
    );
    this.snapshots.push({ t, players, bombs });
    if (this.snapshots.length > 12) this.snapshots.shift();

    const mine = players[this.myId];
    if (!mine) return;
    const before = this.getMyPosition();
    // clockOffset already contains one downlink delay; subtracting the full round trip therefore lands
    // on the last local input the server had received at time t
    const cutoff = Math.max(t - this.clockOffset - rttMs, recvAt - MAX_REPLAY_MS);
    this.pending = this.pending.filter((s) => s.at > cutoff);
    this.me = { ...mine };
    if (!mine.alive) return;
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
        id === this.myId && this.me?.alive
          ? { ...this.me, ...this.getMyPosition() }
          : { ...p, ...blend(prev?.players[id], next?.players[id], p) };
    }
    const lastT = snaps.at(-1)?.t;
    const age = lastT === undefined ? 0 : Math.max(0, now + this.clockOffset - lastT);
    const bombs = this.bombs.map((b) => ({
      ...b,
      ...blend(
        prev?.bombs.find((o) => o.id === b.id),
        next?.bombs.find((o) => o.id === b.id),
        b
      ),
      left: Math.max(0, b.left - age),
    }));
    for (const g of this.ghosts) bombs.push({ ...g, left: g.left - (now - g.at) });
    return { players, bombs };
  }
}
