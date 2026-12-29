import { DEFAULT_SETTINGS, EVENTS, GAME_TYPES } from '../../shared/protocol.js';
import { MOVING } from '../../shared/movingWorld.js';
import { handleMovingAlarm, handleMovingEvent, initMovingHouse } from '../../worker/games/movingHouse.js';

export const LOCAL_ID = 'me';

/**
 * Moving house alone on this device. It runs the very same code as the server and offers the screen the same
 * interface as the room's socket, with a clock that stands still while the game is paused.
 */
export class LocalMovingGame {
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
      selectedGame: GAME_TYPES.MOVING_HOUSE,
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
    if (this.dead || (this.paused && event === EVENTS.MOVING_ACT && payload.a !== 'heave')) return;
    handleMovingEvent(this, this.room, LOCAL_ID, event, payload);
  }

  start(settings) {
    this.stop();
    this.dead = false;
    this.paused = false;
    this.room.status = 'playing';
    this.room.settings = { [GAME_TYPES.MOVING_HOUSE]: { ...DEFAULT_SETTINGS.moving_house, ...settings } };
    this.at = performance.now();
    this.timer = setInterval(() => this._tick(), MOVING.TICK_MS);
    initMovingHouse(this, this.room);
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
      handleMovingAlarm(this, this.room, meta);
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
