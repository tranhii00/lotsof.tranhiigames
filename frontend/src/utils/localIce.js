import { DEFAULT_SETTINGS, EVENTS, GAME_TYPES, ICE_CONFIG } from '../../shared/protocol.js';
import { handleIceAlarm, handleIceEvent, initIceCream } from '../../worker/games/iceCream.js';

export const LOCAL_ID = 'me';

/**
 * An ice cream match for one person on this device. It runs the very same code as the server and offers the
 * screen the same interface as the room's socket, with a clock that stands still while the game is paused.
 */
export class LocalIceGame {
  /** isPaused(): asked before every tick. */
  constructor({ name, avatar, isPaused = () => false }) {
    this.isPaused = isPaused;
    this.listeners = new Map();
    this.time = Date.now();
    this.at = performance.now();
    this.paused = false;
    this.dead = true; // Stopped from outside: whatever is still on its way is dropped
    this.loop = null;
    this.alarm = null;
    this.timer = null;
    this.room = {
      status: 'lobby',
      selectedGame: GAME_TYPES.ICE_CREAM,
      players: { [LOCAL_ID]: { id: LOCAL_ID, name, avatar, slotIndex: 0, score: 0 } },
      teams: {},
      settings: {},
      disconnectedPlayers: {},
      gameState: null,
    };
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
    return this.now();
  }

  getRttMs() {
    return 8;
  }

  send(event, payload) {
    if (this.dead || (this.paused && event === EVENTS.ICE_USE)) return;
    handleIceEvent(this, this.room, LOCAL_ID, event, payload);
  }

  start(settings) {
    this.stop();
    this.dead = false;
    this.paused = false;
    this.room.status = 'playing';
    this.room.settings = { [GAME_TYPES.ICE_CREAM]: { ...DEFAULT_SETTINGS.ice_cream, ...settings } };
    this.at = performance.now();
    this.timer = setInterval(() => this._tick(), ICE_CONFIG.TICK_MS);
    initIceCream(this, this.room);
  }

  stop() {
    this.dead = true;
    this._rest();
  }

  _rest() {
    clearInterval(this.timer);
    this.timer = null;
    this.loop = null;
    this.alarm = null;
  }

  _tick() {
    const t = performance.now();
    if (!this.paused) this.time += Math.min(100, t - this.at);
    this.at = t;
    this.paused = this.isPaused();
    if (this.paused) return;
    if (this.alarm && this.time >= this.alarm.at) {
      const { meta } = this.alarm;
      this.alarm = null;
      handleIceAlarm(this, this.room, meta);
    }
    this.loop?.();
    if (this.room.status === 'finished') this._rest();
  }

  // ── What the match code expects from a room ────────────────────

  now() {
    return this.time + (this.paused || !this.timer ? 0 : Math.min(100, performance.now() - this.at));
  }

  loadRoom() {
    return this.room;
  }

  saveRoom() {}

  recordWin() {}

  sysMsg(message) {
    return { message };
  }

  startTankLoop(fn) {
    if (!this.dead) this.loop = fn;
  }

  stopTankLoop() {
    this.loop = null;
  }

  async clearAlarm() {
    this.alarm = null;
  }

  async scheduleAlarm(ms, meta) {
    if (this.dead) return;
    this.alarm = { at: this.now() + ms, meta };
  }

  broadcast(event, payload) {
    if (this.dead || event === EVENTS.SYSTEM_MSG) return;
    for (const fn of this.listeners.get(event) || []) fn(payload);
  }
}
