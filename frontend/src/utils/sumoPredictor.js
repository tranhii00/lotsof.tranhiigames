import { createSumoWorld } from '../../shared/sumoMaps.js';
import { ALL_SUMO_TILES, applyBrace, applyDash, stepSumoPlayers } from '../../shared/sumoPhysics.js';

// How fast a correction is blended away (1/s). Opponents get a gentler blend: their dashes cannot be
// predicted, so at high ping the correction is large and would look like a teleport.
const SMOOTH_RATE_SELF = 12;
const SMOOTH_RATE_OTHERS = 7;
const SNAP_DISTANCE = 4; // Corrections larger than this teleport instead of gliding
const MAX_REPLAY_MS = 400;

/**
 * Client-side prediction for the whole arena.
 *
 * Every server snapshot is slightly in the past. We rewind all players to it, then replay the local
 * steps the server had not seen yet, so everyone (and every collision) is shown at "now". Whatever
 * the prediction got wrong becomes a visual offset that fades out instead of a visible jump.
 */
export class SumoPredictor {
  constructor(myId) {
    this.myId = myId;
    this.reset({});
  }

  /** rules, seed, tiles, fightAt: from the round (shared/sumoRound.js). Without rules it is the classic flat ice. */
  reset(players, { rules = null, seed = 1, tiles = '', fightAt = 0 } = {}) {
    this.fightAt = fightAt;
    this.world = rules?.skills
      ? createSumoWorld({ map: rules.map, card: rules.card, seed, skills: true, rings: ALL_SUMO_TILES[(tiles.length || 91) - 1].ring })
      : null;
    if (this.world) this.world.tiles = tiles;
    this.cool = rules?.card === 'turbo' ? 0.45 : 1;
    this.sim = this._fromServer(players);
    this.offsets = {};
    this.pending = []; // { at, dt, mx, my, ch, dash: { dx, dy, k, seq } | { brace, seq } | null }
    this.clockOffset = null;
  }

  _fromServer(players) {
    const sim = {};
    for (const [id, p] of Object.entries(players)) sim[id] = { ...p, id };
    return sim;
  }

  _advance(step) {
    const me = this.sim[this.myId];
    if (me) {
      me.mx = step.mx;
      me.my = step.my;
      if (this.world) me.ch = step.ch;
    }
    return stepSumoPlayers(
      Object.values(this.sim).filter((p) => p.alive),
      step.dt,
      this.world
    );
  }

  /** Advance one rendered frame with the current local input. Returns the bumps it produced. */
  step(now, dt, mx, my, ch = false) {
    for (const [id, off] of Object.entries(this.offsets)) {
      const fade = Math.exp(-(id === this.myId ? SMOOTH_RATE_SELF : SMOOTH_RATE_OTHERS) * dt);
      off.x *= fade;
      off.y *= fade;
    }
    const step = { at: now, dt, mx, my, ch, dash: null };
    this.pending.push(step);
    return this._advance(step);
  }

  canDash() {
    const me = this.sim[this.myId];
    return Boolean(me?.alive && me.cdT <= 0 && !(me.stT > 0));
  }

  /** Predict a local dash immediately. Returns false when it is not available. */
  dash(now, dx, dy, seq, k = 0) {
    const me = this.sim[this.myId];
    if (!me?.alive || !applyDash(me, dx, dy, 0, k, this.cool)) return false;
    this.pending.push({ at: now, dt: 0, mx: me.mx, my: me.my, ch: false, dash: { dx, dy, k, seq } });
    return true;
  }

  brace(now, seq) {
    const me = this.sim[this.myId];
    if (!me?.alive || !applyBrace(me)) return false;
    this.pending.push({ at: now, dt: 0, mx: me.mx, my: me.my, ch: false, dash: { brace: true, seq } });
    return true;
  }

  /** Reconcile with an authoritative snapshot received at local time recvAt. */
  onServerState({ t, players, tiles, lean }, recvAt, rttMs) {
    // Smoothed server clock -> local arrival time, so network jitter does not shake the replay window
    const sample = t - recvAt;
    if (this.clockOffset === null || Math.abs(sample - this.clockOffset) > 250) {
      this.clockOffset = sample;
    } else {
      this.clockOffset += (sample - this.clockOffset) * (sample > this.clockOffset ? 0.14 : 0.04);
    }
    // clockOffset already contains one downlink delay; subtracting the full round trip therefore lands on
    // the last local input the server had received at time t (halving it replays too little)
    const cutoff = Math.max(t - this.clockOffset - rttMs, recvAt - MAX_REPLAY_MS);
    const ackSeq = players[this.myId]?.seq ?? 0;

    const before = {};
    for (const id of Object.keys(this.sim)) before[id] = this.getPosition(id);

    this.sim = this._fromServer(players);
    if (this.world) {
      this.world.t = Math.max(0, (t - this.fightAt) / 1000);
      if (tiles) this.world.tiles = tiles;
      if (lean) [this.world.tx, this.world.ty] = lean;
    }
    this.pending = this.pending.filter((s) => s.at > cutoff || (s.dash && s.dash.seq > ackSeq));
    const me = this.sim[this.myId];
    for (const step of this.pending) {
      if (me?.alive && step.dash && step.dash.seq > ackSeq) {
        if (step.dash.brace) applyBrace(me);
        else applyDash(me, step.dash.dx, step.dash.dy, 0, step.dash.k, this.cool);
      }
      this._advance(step);
    }

    this.offsets = {};
    for (const [id, p] of Object.entries(this.sim)) {
      if (!before[id]) continue;
      const x = before[id].x - p.x;
      const y = before[id].y - p.y;
      if (Math.hypot(x, y) < SNAP_DISTANCE) this.offsets[id] = { x, y };
    }
  }

  /** Smoothed on-screen position. */
  getPosition(id) {
    const p = this.sim[id];
    const off = this.offsets[id];
    return { x: p.x + (off?.x || 0), y: p.y + (off?.y || 0) };
  }
}
