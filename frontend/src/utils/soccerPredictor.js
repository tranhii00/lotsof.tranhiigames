import { SOCCER_CONFIG as C } from '../../shared/protocol.js';
import { setKeys, stepSoccer, unpackSoccer } from '../../shared/soccerRules.js';

const STEP_S = 1 / C.STEPS_PER_S;
const MAX_LEAD = 24; // Never predict further ahead than 0.4 s
const MY_FADE = 16; // How fast a correction fades out (1/s)
const OTHER_FADE = 11;
const SNAP_DISTANCE = 2.4;
const SAME_EVENT_TICKS = 20;

/**
 * Runs the same physics as the server, a little ahead of it: exactly far enough that my key presses
 * reach the server at the tick I saw them happen. The ball is part of it, so my kicks feel instant.
 */
export class SoccerPredictor {
  constructor(myId) {
    this.myId = myId;
    this.state = null;
  }

  reset(roster, packed) {
    this.roster = roster;
    this.state = packed ? unpackSoccer(packed, roster) : null;
    this.serverTick = this.state?.tick ?? 0;
    this.spare = 0;
    this.drift = 0;
    this.history = []; // { tick, held, press } of my last steps
    this.offsets = {};
    this.prev = null;
    this.played = new Map(); // Effects already shown by the prediction -> tick
  }

  get me() {
    return this.state?.players[this.myId];
  }

  setKeys(held) {
    if (this.me) setKeys(this.me, held);
  }

  _remember() {
    const { ball, players } = this.state;
    this.prev = { ball: { x: ball.x, y: ball.y } };
    for (const p of Object.values(players)) this.prev[p.id] = { x: p.x, y: p.y };
  }

  _key(evt) {
    return `${evt.type}:${evt.id ?? evt.team ?? ''}`;
  }

  /** Advance by dt seconds of real time. Returns the effects to show right now. */
  step(dt) {
    const { state } = this;
    if (!state) return [];
    for (const [id, o] of Object.entries(this.offsets)) {
      const fade = Math.exp(-(id === this.myId ? MY_FADE : OTHER_FADE) * dt);
      o.x *= fade;
      o.y *= fade;
    }
    // Run a touch faster or slower to stay the right distance ahead of the server
    this.spare += dt * (1 + Math.max(-0.1, Math.min(0.1, this.drift * 0.03)));
    const events = [];
    while (this.spare >= STEP_S) {
      this.spare -= STEP_S;
      if (state.tick - this.serverTick >= MAX_LEAD) continue; // The server went quiet: wait for it
      const { me } = this;
      this._remember();
      if (me) this.history.push({ tick: state.tick, held: me.held, press: me.press });
      for (const evt of stepSoccer(state, { predict: true })) {
        this.played.set(this._key(evt), state.tick);
        events.push(evt);
      }
    }
    if (this.history.length > 60) this.history.splice(0, this.history.length - 60);
    return events;
  }

  /** Reconcile with the server. Returns its events that were not shown yet. */
  onServerState(packed, serverEvents, rttMs) {
    if (!this.state) return serverEvents;
    const before = this._positions();
    const { held = 0, press = 0 } = this.me || {};
    const oldPhase = this.state.phase;
    let localTick = this.state.tick;

    this.state = unpackSoccer(packed, this.roster);
    const { state } = this;
    this.serverTick = state.tick;
    const wanted = state.tick + Math.min(MAX_LEAD - 4, 1 + (rttMs / 1000) * C.STEPS_PER_S);
    const drift = wanted - localTick;
    if (Math.abs(drift) > 12) {
      localTick = Math.round(wanted); // First state, or back from a background tab
      this.drift = 0;
    } else {
      this.drift += (drift - this.drift) * 0.12;
    }

    const inputs = new Map(this.history.map((h) => [h.tick, h]));
    this.history = this.history.filter((h) => h.tick >= state.tick);
    this.prev = null;
    while (state.tick < localTick) {
      const input = inputs.get(state.tick);
      if (this.me && input) Object.assign(this.me, { held: input.held, press: input.press });
      this._remember();
      stepSoccer(state, { predict: true });
    }
    if (this.me) Object.assign(this.me, { held, press });

    const restarted = oldPhase !== state.phase && state.phase === 'ready';
    const after = this._positions(false);
    for (const [id, pos] of Object.entries(after)) {
      const x = before[id].x - pos.x;
      const y = before[id].y - pos.y;
      this.offsets[id] = restarted || Math.hypot(x, y) > SNAP_DISTANCE ? { x: 0, y: 0 } : { x, y };
    }

    return serverEvents.filter((evt) => {
      const key = this._key(evt);
      const shown = this.played.get(key);
      if (shown !== undefined && Math.abs(shown - evt.tick) <= SAME_EVENT_TICKS) return false;
      this.played.set(key, evt.tick);
      return true;
    });
  }

  /** Drawn positions between the last two steps, with the fading corrections on top. */
  _positions(withOffsets = true) {
    const { ball, players } = this.state;
    const k = Math.min(1, this.spare / STEP_S);
    const at = (id, cur) => {
      const from = this.prev?.[id] ?? cur;
      const o = (withOffsets && this.offsets[id]) || { x: 0, y: 0 };
      return { x: from.x + (cur.x - from.x) * k + o.x, y: from.y + (cur.y - from.y) * k + o.y };
    };
    const out = { ball: at('ball', ball) };
    for (const p of Object.values(players)) out[p.id] = at(p.id, p);
    return out;
  }

  getView() {
    if (!this.state) return null;
    const pos = this._positions();
    return {
      ...this.state,
      ball: { ...this.state.ball, ...pos.ball },
      players: Object.fromEntries(
        Object.values(this.state.players).map((p) => [p.id, { ...p, x: pos[p.id].x, y: Math.max(0, pos[p.id].y) }])
      ),
    };
  }
}
