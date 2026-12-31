import { AVATARS, EVENTS, PLAYER_COLORS, SUMO_CONFIG } from '../../shared/protocol.js';
import { makeSumoBots } from '../../shared/sumoBot.js';
import { braceSumo, createSumoRuntime, dashSumo, pickRules, roundView, stepSumoRuntime, throwSnow, tickView } from '../../shared/sumoRound.js';
import { FLOORS, FLOOR_LIVES, FLOOR_ROUNDS, starsFor } from '../../shared/sumoTower.js';

export const LOCAL_ID = 'me';
const OUT_WAIT_MS = 1_300; // On the tower a round is over soon after I fell

/**
 * A Sumo match for one person on this device: a floor of the tower, or a quick match with the settings of the room.
 * It runs the same round as the server and offers the screen what the room's socket offers, with a clock that stands
 * still while the game is paused.
 */
export class LocalSumoGame {
  /** isPaused(): asked before every tick. onRound(payload), onRoundEnd(payload), onOver(payload): for the page around it. */
  constructor({ name, avatar, isPaused = () => false, onRound, onRoundEnd, onOver }) {
    Object.assign(this, { me: { id: LOCAL_ID, name, avatar, slotIndex: 0, score: 0 }, isPaused, onRound, onRoundEnd, onOver });
    this.listeners = new Map();
    this.time = Date.now();
    this.at = performance.now();
    this.paused = false;
    this.timer = null;
    this.rt = null;
  }

  // ── What the screen uses ───────────────────────────────────────

  on(event, fn) {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set());
    this.listeners.get(event).add(fn);
  }

  off(event, fn) {
    this.listeners.get(event)?.delete(fn);
  }

  getServerNow() {
    return this.time + (this.paused || !this.timer ? 0 : Math.min(100, performance.now() - this.at));
  }

  getRttMs() {
    return 8;
  }

  input(mx, my, seq, ch) {
    const p = this.rt?.players[LOCAL_ID];
    if (p) Object.assign(p, { mx, my, seq, ch });
  }

  dash(dx, dy, seq, k) {
    const p = this.rt?.players[LOCAL_ID];
    if (!p || this.paused) return;
    p.seq = seq;
    dashSumo(this.rt, LOCAL_ID, dx, dy, { k, now: this.getServerNow(), lenient: 0.1 });
    p.ch = false;
  }

  brace(seq) {
    const p = this.rt?.players[LOCAL_ID];
    if (!p || this.paused) return;
    p.seq = seq;
    braceSumo(this.rt, LOCAL_ID, { now: this.getServerNow(), lenient: 0.1 });
  }

  snow(x, y) {
    if (this.rt && !this.paused) throwSnow(this.rt, LOCAL_ID, x, y, this.getServerNow());
  }

  // ── The match ──────────────────────────────────────────────────

  startFloor(floor) {
    const def = FLOORS[floor];
    const foes = def.foes.map((foe, i) => {
      const avatar = AVATARS.find((a) => a.id === foe.id);
      return { ...foe, id: `bot${i + 1}`, name: avatar.name, avatar, bot: true, slotIndex: i + 1 };
    });
    this._begin({ floor, foes, goal: FLOOR_ROUNDS, settings: { play: 'new', mode: 'last', map: def.map, items: def.items, events: false }, card: def.card || null, gang: Boolean(def.gang) });
  }

  /** settings: { map, mode, foes: how many, skill: 0..1, targetScore } */
  startQuick(settings) {
    const foes = makeSumoBots(settings.foes, [this.me.avatar.id]).map((bot, i) => ({ ...bot, slotIndex: i + 1, skill: Math.min(0.95, settings.skill + (i % 3) * 0.06) }));
    this._begin({ floor: null, foes, goal: settings.targetScore, settings: { play: 'new', items: true, events: true, ...settings }, card: undefined, gang: false });
  }

  _begin(match) {
    this.stop();
    this.match = match;
    this.round = 1;
    this.lost = 0;
    this.rules = null;
    this.everyone = [this.me, ...match.foes];
    this.scores = Object.fromEntries(this.everyone.map((p) => [p.id, 0]));
    this.at = performance.now();
    this.timer = setInterval(() => this._tick(), SUMO_CONFIG.TICK_MS);
    this._startRound();
  }

  stop() {
    clearInterval(this.timer);
    this.timer = null;
    this.rt = null;
    this.nextAt = 0;
    this.paused = false;
  }

  _startRound() {
    const { match } = this;
    this.nextAt = 0;
    this.outAt = 0;
    this.rules = pickRules(match.settings, this.round, this.rules || {});
    if (match.card !== undefined) this.rules = { ...this.rules, card: match.card };
    // A gang spares its own people; nobody else is in a team
    const teams = match.gang ? Object.fromEntries(this.everyone.map((p) => [p.id, p.bot ? 'B' : 'A'])) : null;
    this.rt = createSumoRuntime(this.everyone.map((p) => p.id), {
      round: this.round,
      now: this.time,
      rules: this.rules,
      teams,
      colors: Object.fromEntries(this.everyone.map((p) => [p.id, PLAYER_COLORS[p.slotIndex]])),
      bots: Object.fromEntries(match.foes.map((p) => [p.id, p])),
    });
    this.onRound({
      round: this.round,
      targetScore: match.goal,
      style: 'classic',
      teamMap: null,
      scores: { ...this.scores },
      bots: Object.fromEntries(match.foes.map((p) => [p.id, p])),
      ...roundView(this.rt),
    });
  }

  _tick() {
    const t = performance.now();
    if (!this.paused) this.time += Math.min(100, t - this.at);
    this.at = t;
    this.paused = this.isPaused();
    if (this.paused) return;
    if (this.nextAt) {
      if (this.time >= this.nextAt) this._startRound();
      return;
    }
    const { rt } = this;
    if (!rt) return;
    const now = this.time;
    const dt = Math.min(0.1, Math.max(0.001, (now - rt.lastTickAt) / 1000));
    rt.lastTickAt = now;
    let { events, roundDone, winnerId, winnerTeam } = stepSumoRuntime(rt, now, dt);
    const fell = events.find((e) => e.type === 'fall' && e.playerId === LOCAL_ID);
    if (this.match.floor !== null && fell && !roundDone) {
      fell.last = true;
      this.outAt = now + OUT_WAIT_MS;
    }
    for (const evt of events) this._emit(EVENTS.SUMO_EVENT, evt);
    this._emit(EVENTS.SUMO_STATE, tickView(rt, now));
    if (this.outAt && now >= this.outAt) [roundDone, winnerId, winnerTeam] = [true, null, 'B'];
    if (roundDone) this._endRound(winnerTeam === 'A' ? LOCAL_ID : winnerTeam ? null : winnerId);
  }

  _endRound(winnerId) {
    const { match } = this;
    const won = winnerId === LOCAL_ID;
    if (winnerId) this.scores[winnerId] += 1;
    if (!won) this.lost += 1;
    const best = Math.max(...Object.values(this.scores));
    const over = match.floor === null ? best >= match.goal : this.scores[LOCAL_ID] >= match.goal || this.lost >= FLOOR_LIVES;
    this.rt = null;
    if (over) {
      const victory = this.scores[LOCAL_ID] >= match.goal;
      this.stop();
      this.onOver({ won: victory, floor: match.floor, stars: victory ? starsFor(this.lost) : 0, scores: { ...this.scores }, winnerName: this.everyone.find((p) => p.id === winnerId)?.name || '' });
      return;
    }
    this.onRoundEnd({ round: this.round, won, winnerId, winnerName: winnerId ? this.everyone.find((p) => p.id === winnerId).name : '', scores: { ...this.scores }, lost: this.lost });
    this.round += 1;
    this.nextAt = this.time + SUMO_CONFIG.ROUND_PAUSE_MS;
  }

  _emit(event, payload) {
    for (const fn of this.listeners.get(event) || []) fn(payload);
  }
}
