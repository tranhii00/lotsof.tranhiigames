// Web Audio API procedural SFX engine — zero external dependencies, volume-safe

import { loadVolume } from './volume';

class SoundEngine {
  constructor() {
    this.ctx = null;
    this.volume = loadVolume('sfxVolume', 50) / 100;
  }

  _ctx() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    // An iPhone also knows 'interrupted', after a call or another app
    if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
    return this.ctx;
  }

  /**
   * On every touch. An iPhone only lets sound begin inside a touch, and most effects are started by the picture instead
   * (the opening film, for one): without this they stay silent for the whole visit.
   */
  unlock() {
    if (this.ctx?.state === 'running') return;
    try {
      const ctx = this._ctx();
      if (!ctx) return;
      const quiet = ctx.createBufferSource();
      quiet.buffer = ctx.createBuffer(1, 1, 22050);
      quiet.connect(ctx.destination);
      quiet.start(0);
    } catch {
      // ignore
    }
  }

  setVolume(vol) {
    this.volume = Math.max(0, Math.min(1, vol));
    try {
      localStorage.setItem('sfxVolume', Math.round(this.volume * 100).toString());
    } catch {
      // ignore
    }
  }

  _canPlay() {
    return this.volume > 0.005;
  }

  playMove(isX) {
    if (!this._canPlay()) return;
    try {
      const ctx = this._ctx();
      if (!ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(isX ? 540 : 420, now);
      osc.frequency.exponentialRampToValueAtTime(isX ? 280 : 210, now + 0.08);
      gain.gain.setValueAtTime(Math.max(0.001, 0.28 * this.volume), now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.09);
    } catch {
      // ignore
    }
  }

  playWin() {
    if (!this._canPlay()) return;
    try {
      const ctx = this._ctx();
      if (!ctx) return;
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((freq, i) => {
        const now = ctx.currentTime + i * 0.1;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, now);
        gain.gain.setValueAtTime(Math.max(0.001, 0.25 * this.volume), now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.28);
      });
    } catch {
      // ignore
    }
  }

  playLose() {
    if (!this._canPlay()) return;
    try {
      const ctx = this._ctx();
      if (!ctx) return;
      const notes = [392, 349.23, 311.13, 261.63];
      notes.forEach((freq, i) => {
        const now = ctx.currentTime + i * 0.12;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(freq, now);
        gain.gain.setValueAtTime(Math.max(0.001, 0.14 * this.volume), now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.22);
      });
    } catch {
      // ignore
    }
  }

  playTick() {
    if (!this._canPlay()) return;
    try {
      const ctx = this._ctx();
      if (!ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(880, now);
      gain.gain.setValueAtTime(Math.max(0.001, 0.08 * this.volume), now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.04);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.045);
    } catch {
      // ignore
    }
  }

  playBuzzer() {
    if (!this._canPlay()) return;
    try {
      const ctx = this._ctx();
      if (!ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(160, now);
      osc.frequency.linearRampToValueAtTime(110, now + 0.25);
      gain.gain.setValueAtTime(Math.max(0.001, 0.2 * this.volume), now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.28);
    } catch {
      // ignore
    }
  }

  playChat() {
    if (!this._canPlay()) return;
    try {
      const ctx = this._ctx();
      if (!ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(760, now);
      osc.frequency.exponentialRampToValueAtTime(1020, now + 0.07);
      gain.gain.setValueAtTime(Math.max(0.001, 0.14 * this.volume), now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.085);
    } catch {
      // ignore
    }
  }

  playCountdownBeep(isStart = false) {
    if (!this._canPlay()) return;
    try {
      const ctx = this._ctx();
      if (!ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = isStart ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(isStart ? 960 : 520, now);
      const dur = isStart ? 0.24 : 0.09;
      gain.gain.setValueAtTime(Math.max(0.001, (isStart ? 0.26 : 0.16) * this.volume), now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + dur + 0.01);
    } catch {
      // ignore
    }
  }

  playTankFire(isTriple = false) {
    if (!this._canPlay()) return;
    try {
      const ctx = this._ctx();
      if (!ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = isTriple ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(isTriple ? 380 : 280, now);
      osc.frequency.exponentialRampToValueAtTime(75, now + 0.09);
      gain.gain.setValueAtTime(Math.max(0.001, 0.22 * this.volume), now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.105);
    } catch {
      // ignore
    }
  }

  playTankBounce() {
    if (!this._canPlay()) return;
    try {
      const ctx = this._ctx();
      if (!ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(720, now);
      osc.frequency.exponentialRampToValueAtTime(1120, now + 0.045);
      gain.gain.setValueAtTime(Math.max(0.001, 0.1 * this.volume), now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.055);
    } catch {
      // ignore
    }
  }

  playTankLaser() {
    if (!this._canPlay()) return;
    try {
      const ctx = this._ctx();
      if (!ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(1240, now);
      osc.frequency.exponentialRampToValueAtTime(220, now + 0.22);
      gain.gain.setValueAtTime(Math.max(0.001, 0.22 * this.volume), now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.25);
    } catch {
      // ignore
    }
  }

  playTankPickup() {
    if (!this._canPlay()) return;
    try {
      const ctx = this._ctx();
      if (!ctx) return;
      const notes = [587.33, 880];
      notes.forEach((f, idx) => {
        const now = ctx.currentTime + idx * 0.06;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(f, now);
        gain.gain.setValueAtTime(Math.max(0.001, 0.18 * this.volume), now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.12);
      });
    } catch {
      // ignore
    }
  }

  playTankExplosion() {
    if (!this._canPlay()) return;
    try {
      const ctx = this._ctx();
      if (!ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(140, now);
      osc.frequency.exponentialRampToValueAtTime(34, now + 0.34);
      gain.gain.setValueAtTime(Math.max(0.001, 0.32 * this.volume), now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.37);
    } catch {
      // ignore
    }
  }

  // One enveloped oscillator sweep; the sumo sounds are layered from these
  _sweep(type, from, to, peak, dur, delay = 0) {
    if (!this._canPlay()) return;
    try {
      const ctx = this._ctx();
      if (!ctx) return;
      const now = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(from, now);
      osc.frequency.exponentialRampToValueAtTime(to, now + dur);
      gain.gain.setValueAtTime(Math.max(0.001, peak * this.volume), now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + dur + 0.01);
    } catch {
      // ignore
    }
  }

  playSumoBump(power = 5) {
    const k = Math.min(1, power / 16);
    this._sweep('sine', 190 + 90 * k, 52, 0.2 + 0.3 * k, 0.14 + 0.1 * k);
    this._sweep('triangle', 620, 180, 0.05 + 0.12 * k, 0.06);
  }

  playSumoDash() {
    this._sweep('triangle', 210, 620, 0.13, 0.13);
  }

  playSumoFall() {
    this._sweep('sine', 880, 150, 0.18, 0.55);
    this._sweep('sawtooth', 150, 38, 0.16, 0.3, 0.55);
  }

  playSumoCharged() {
    this._sweep('triangle', 520, 1040, 0.09, 0.12);
  }

  playSumoBrace() {
    this._sweep('square', 240, 170, 0.07, 0.09);
    this._noise(700, 250, 0.1, 0.08);
  }

  playSumoParry() {
    [1320, 1980].forEach((f, i) => this._sweep('triangle', f, f * 0.9, 0.2, 0.3, i * 0.03));
    this._noise(5200, 1600, 0.16, 0.09);
  }

  playSumoPop() {
    this._sweep('sine', 420, 1500, 0.16, 0.07);
    this._noise(3800, 1200, 0.1, 0.06, 0.03);
  }

  playSumoItem() {
    [620, 830, 1240].forEach((f, i) => this._sweep('triangle', f, f * 1.03, 0.12, 0.11, i * 0.06));
  }

  playSumoBoom() {
    this._noise(2600, 90, 0.5, 0.5);
    this._sweep('sine', 150, 34, 0.42, 0.45);
  }

  playSumoCrown() {
    [784, 988, 1175].forEach((f, i) => this._sweep('triangle', f, f, 0.12, 0.16, i * 0.08));
  }

  playSumoFinal() {
    this._sweep('sine', 260, 30, 0.5, 0.75);
    this._noise(1800, 120, 0.34, 0.55);
    this._sweep('triangle', 1400, 240, 0.13, 0.7, 0.04);
  }

  playIceCrack() {
    this._sweep('square', 1500, 320, 0.03, 0.05);
    this._sweep('square', 1100, 260, 0.025, 0.05, 0.07);
  }

  // Filtered noise burst: the body of every explosion and impact
  _noise(from, to, peak, dur, delay = 0) {
    if (!this._canPlay()) return;
    try {
      const ctx = this._ctx();
      if (!ctx) return;
      if (!this.noiseBuffer) {
        this.noiseBuffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
        const data = this.noiseBuffer.getChannelData(0);
        for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      }
      const now = ctx.currentTime + delay;
      const src = ctx.createBufferSource();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      src.buffer = this.noiseBuffer;
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(from, now);
      filter.frequency.exponentialRampToValueAtTime(to, now + dur);
      gain.gain.setValueAtTime(Math.max(0.001, peak * this.volume), now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      src.start(now, Math.random() * 0.4, dur + 0.02);
    } catch {
      // ignore
    }
  }

  playBowDraw() {
    this._sweep('triangle', 150, 260, 0.07, 0.3);
    this._noise(900, 1500, 0.03, 0.28);
  }

  playBowShot(pull = 1, type = 0) {
    this._sweep('triangle', 420 + 160 * pull, 130, 0.2 + 0.08 * pull, 0.13);
    this._noise(5200, 900, 0.1 + 0.08 * pull, 0.16);
    if (type) this._sweep('sawtooth', 300, 900, 0.07, 0.25);
  }

  playArrowHit(zone) {
    this._noise(1500, 260, 0.34, 0.09);
    this._sweep('sine', zone === 'head' ? 330 : 210, 90, 0.34, 0.12);
    if (zone === 'head') this._sweep('triangle', 1180, 1560, 0.14, 0.22, 0.03);
  }

  playArrowStick() {
    this._noise(1900, 400, 0.16, 0.05);
    this._sweep('triangle', 240, 170, 0.12, 0.12, 0.01);
  }

  playArrowClash() {
    [2100, 2790, 3350].forEach((f, i) => this._sweep('triangle', f, f * 0.96, 0.13, 0.32, i * 0.012));
    this._noise(6000, 2500, 0.12, 0.07);
  }

  playSplash(small = false) {
    this._noise(small ? 2200 : 1700, small ? 700 : 240, small ? 0.07 : 0.36, small ? 0.12 : 0.5);
    if (!small) this._sweep('sine', 260, 70, 0.24, 0.24);
  }

  playWoodRattle(long = false) {
    for (let i = 0; i < (long ? 6 : 3); i++) this._sweep('triangle', 520 - i * 45, 260 - i * 20, 0.16 - i * 0.015, 0.06, i * 0.07);
  }

  playGong() {
    [196, 294, 415].forEach((f, i) => this._sweep('sine', f, f * 0.97, 0.2 - i * 0.05, 0.8));
  }

  playBombPlace() {
    this._sweep('sine', 300, 120, 0.26, 0.1);
    this._sweep('triangle', 900, 500, 0.05, 0.05, 0.03);
  }

  playBombExplode(range = 2) {
    const k = Math.min(1, range / 7);
    this._noise(2600 + 1500 * k, 90, 0.5 + 0.2 * k, 0.42 + 0.25 * k);
    this._sweep('sine', 150, 32, 0.5, 0.38 + 0.15 * k);
  }

  playBombPickup() {
    [659.25, 880, 1174.66].forEach((f, i) => this._sweep('triangle', f, f * 1.01, 0.17, 0.12, i * 0.055));
  }

  playBombKick() {
    this._sweep('square', 240, 520, 0.09, 0.09);
    this._noise(1800, 300, 0.12, 0.08);
  }

  playBombShield() {
    this._sweep('sine', 1400, 520, 0.2, 0.35);
    this._sweep('triangle', 2100, 900, 0.1, 0.25, 0.04);
  }

  playBombDeath() {
    this._sweep('square', 620, 90, 0.12, 0.5);
    this._sweep('sine', 420, 900, 0.1, 0.35, 0.5);
  }

  playBombAlarm() {
    [0, 0.22, 0.44].forEach((t) => this._sweep('square', 760, 540, 0.08, 0.17, t));
  }

  playIceMake(n = 4) {
    for (let i = 0; i < Math.min(n, 9); i++) this._sweep('triangle', 900 + i * 130, 1500 + i * 150, 0.09, 0.07, i * 0.024);
    this._noise(5200, 2600, 0.1, 0.12);
  }

  playIceBreak(n = 1) {
    for (let i = 0; i < Math.min(n, 7); i++) this._noise(4600 - i * 260, 700, 0.2 - i * 0.015, 0.07, i * 0.026);
    this._sweep('triangle', 1700, 520, 0.12, 0.1);
  }

  playFruit(special = false) {
    [587.33, 880, ...(special ? [1174.66] : [])].forEach((f, i) => this._sweep('sine', f, f * 1.12, 0.2, 0.1, i * 0.05));
  }

  playIceDown(caught = false) {
    this._sweep('sine', caught ? 1300 : 640, caught ? 300 : 110, 0.24, 0.42);
    this._noise(caught ? 5000 : 1200, 300, 0.16, 0.3);
  }

  playIceUp() {
    [523.25, 783.99, 1046.5].forEach((f, i) => this._sweep('triangle', f, f * 1.02, 0.16, 0.13, i * 0.06));
  }

  playIceWave() {
    [659.25, 783.99, 987.77, 1318.51].forEach((f, i) => this._sweep('triangle', f, f, 0.15, 0.16, i * 0.07));
  }

  playStageEnd(good = true) {
    (good ? [523.25, 659.25, 783.99, 1046.5] : [493.88, 440, 349.23]).forEach((f, i) => this._sweep('triangle', f, f, 0.2, 0.22, i * 0.11));
  }

  playStoneDrop() {
    this._noise(700, 70, 0.3, 0.16);
    this._sweep('sine', 110, 42, 0.26, 0.15);
  }

  playBallKick(power = 13) {
    const k = Math.min(1, power / 18);
    this._sweep('sine', 210, 62, 0.3 + 0.2 * k, 0.11);
    this._noise(2200, 420, 0.16 + 0.14 * k, 0.06);
  }

  playBallHead() {
    this._sweep('triangle', 420, 190, 0.2, 0.08);
  }

  playBallBounce(power = 6) {
    this._sweep('sine', 170, 80, Math.min(0.24, power * 0.02), 0.08);
  }

  playBallPost() {
    this._sweep('triangle', 1180, 1090, 0.2, 0.4);
    this._sweep('sine', 2360, 2200, 0.09, 0.28);
  }

  playWhistle(long = false) {
    const blow = (at, dur) => {
      this._sweep('square', 2350, 2480, 0.05, dur, at);
      this._sweep('sine', 2290, 2420, 0.09, dur, at);
    };
    blow(0, long ? 0.22 : 0.3);
    if (long) {
      blow(0.28, 0.22);
      blow(0.56, 0.7);
    }
  }

  playCrowd() {
    this._noise(900, 1500, 0.3, 1.5);
    this._noise(1500, 700, 0.16, 2, 0.15);
  }

  playSoccerSkill(kind) {
    if (kind === 'fire') {
      this._noise(700, 3200, 0.3, 0.4);
      this._sweep('sawtooth', 120, 420, 0.1, 0.35);
    } else if (kind === 'ice') {
      [1900, 2400, 3000].forEach((f, i) => this._sweep('triangle', f, f * 0.7, 0.12, 0.22, i * 0.05));
    } else if (kind === 'giant') {
      this._sweep('sawtooth', 70, 230, 0.2, 0.45);
    } else if (kind === 'blink') {
      this._sweep('square', 300, 2400, 0.08, 0.14);
      this._sweep('sine', 2400, 500, 0.12, 0.2, 0.1);
    } else if (kind === 'magnet') {
      [0, 0.12, 0.24].forEach((t) => this._sweep('sine', 260, 520, 0.18, 0.12, t));
    } else {
      this.playStoneDrop();
      this._sweep('sine', 90, 60, 0.3, 0.2, 0.1);
    }
  }

  playSoccerBlast() {
    this._noise(3000, 160, 0.42, 0.35);
    this._sweep('sine', 200, 45, 0.36, 0.3);
  }

  playPoolTurn() {
    [587.33, 880].forEach((f, i) => this._sweep('triangle', f, f, 0.13, 0.16, i * 0.09));
  }

  playPoolStrike(power = 0.5) {
    this._sweep('triangle', 950, 260, 0.1 + 0.24 * power, 0.05);
    this._noise(2600, 500, 0.06 + 0.16 * power, 0.04);
  }

  /** Two balls clicking, at `v` metres per second. */
  playPoolHit(v = 2) {
    const k = Math.min(1, v / 6);
    this._sweep('sine', 2350 + 500 * k, 1500, 0.04 + 0.26 * k, 0.045);
    this._sweep('triangle', 4200, 2600, 0.02 + 0.1 * k, 0.022);
    if (k > 0.5) this._noise(5200, 1400, 0.1 * k, 0.03);
  }

  playPoolCushion(v = 2) {
    const k = Math.min(1, v / 5);
    this._sweep('sine', 150, 70, 0.05 + 0.2 * k, 0.09);
    this._noise(520, 120, 0.04 + 0.12 * k, 0.07);
  }

  playPoolPocket() {
    this._sweep('sine', 240, 95, 0.26, 0.12);
    this._noise(900, 160, 0.2, 0.14, 0.02);
    [0.13, 0.2, 0.26].forEach((t, i) => this._sweep('triangle', 620 - i * 90, 300, 0.08 - i * 0.02, 0.05, t)); // Rolling into the tray
  }

  playCard(many = false) {
    this._noise(4200, 900, 0.26, 0.06);
    this._sweep('triangle', 260, 120, 0.2, 0.07);
    if (many) [0.09, 0.17, 0.25].forEach((t) => this._noise(3600, 900, 0.16, 0.05, t));
  }

  playCardDraw(n = 1) {
    for (let i = 0; i < Math.min(n, 10); i++) this._noise(1500, 4600, 0.13, 0.055, i * 0.085);
  }

  playShuffle() {
    for (let i = 0; i < 9; i++) this._noise(1800 + i * 160, 4200, 0.11, 0.045, i * 0.05);
  }

  /** A die rattling over wood. */
  playDice() {
    [0, 0.09, 0.17, 0.27, 0.38, 0.52].forEach((t, i) => {
      this._noise(2600 - i * 220, 700, 0.24 - i * 0.025, 0.045, t);
      this._sweep('triangle', 520 - i * 40, 260, 0.13, 0.04, t);
    });
  }

  playStep() {
    this._noise(900, 300, 0.12, 0.045);
  }

  /** Something big flies past. */
  playWhoosh(size = 1) {
    this._noise(500, 4200, 0.15, 0.3 * size);
  }

  playFuse(seconds = 0.6) {
    this._noise(9000, 6500, 0.1, seconds + 0.3);
    for (let i = 0; i < seconds / 0.09; i++) this._noise(8000, 3000, 0.09, 0.03, i * 0.09);
  }

  /** One hoof beat; higher the further the horse has run. */
  playHop(step = 0, delay = 0) {
    const f = 300 + Math.min(step, 12) * 26;
    this._sweep('sine', f, f * 1.35, 0.2, 0.07, delay);
    this._noise(1200, 300, 0.1, 0.035, delay + 0.05);
  }

  playHorseOut() {
    [392, 523.25, 659.25].forEach((f, i) => this._sweep('triangle', f, f * 1.02, 0.18, 0.12, i * 0.08));
  }

  /** A whinny and a thump: somebody goes back to the stable. */
  playHorseKick() {
    this._noise(1600, 120, 0.42, 0.2);
    this._sweep('sawtooth', 190, 50, 0.3, 0.26);
    [1180, 980, 1100, 820, 620].forEach((f, i) => this._sweep('sawtooth', f, f * 0.86, 0.06, 0.09, 0.14 + i * 0.085));
  }

  playHorseHome() {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => this._sweep('triangle', f, f, 0.2, 0.16, i * 0.09));
  }

  playMagic() {
    [660, 990, 1320, 1760].forEach((f, i) => this._sweep('sine', f, f * 1.2, 0.12, 0.14, i * 0.05));
  }

  playSkip() {
    this._sweep('square', 330, 160, 0.1, 0.16);
    this._sweep('square', 250, 120, 0.1, 0.18, 0.13);
  }

  playReverse() {
    this._sweep('sine', 420, 980, 0.18, 0.16);
    this._sweep('sine', 980, 420, 0.18, 0.18, 0.15);
  }

  /** The more cards, the heavier the thud. */
  playPenalty(n = 2) {
    const k = Math.min(1, n / 10);
    this._sweep('sawtooth', 210 - 80 * k, 55, 0.14 + 0.14 * k, 0.24 + 0.2 * k);
    this._noise(900, 120, 0.14 + 0.2 * k, 0.22);
  }

  playCatch() {
    [660, 880, 1320].forEach((f, i) => this._sweep('square', f, f * 1.02, 0.09, 0.1, i * 0.07));
    this._noise(3000, 700, 0.2, 0.14, 0.2);
  }

  /** 2048: tiles sliding, plus a note that climbs with the biggest tile made (2 to the power `exp`, 0 for none). */
  playTiles(exp = 0) {
    this._noise(1400, 500, 0.07, 0.05);
    if (!exp) return;
    const f = 220 * 2 ** (Math.min(exp, 17) / 6);
    this._sweep('sine', f, f * 1.5, 0.2, 0.12, 0.08);
    if (exp >= 7) this._sweep('triangle', f * 1.5, f * 2, 0.12, 0.2, 0.14);
  }

  /** Fanfare plus a real voice where the browser has one. */
  playUno() {
    [523.25, 783.99].forEach((f, i) => this._sweep('triangle', f, f, 0.22, i ? 0.32 : 0.11, i * 0.11));
    if (!this._canPlay() || typeof speechSynthesis === 'undefined') return;
    try {
      const shout = new SpeechSynthesisUtterance('Uno!');
      shout.lang = 'es-ES';
      shout.rate = 1.15;
      shout.pitch = 1.35;
      shout.volume = Math.min(1, this.volume * 1.4);
      speechSynthesis.cancel();
      speechSynthesis.speak(shout);
    } catch {
      // ignore
    }
  }

  playOthelloPlace() {
    if (!this._canPlay()) return;
    try {
      const ctx = this._ctx();
      if (!ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(340, now);
      osc.frequency.exponentialRampToValueAtTime(145, now + 0.065);
      gain.gain.setValueAtTime(Math.max(0.001, 0.28 * this.volume), now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.08);
    } catch {
      // ignore
    }
  }

  playOthelloFlip(count = 1) {
    if (!this._canPlay() || count <= 0) return;
    try {
      const ctx = this._ctx();
      if (!ctx) return;
      const n = Math.min(8, count);
      for (let i = 0; i < n; i++) {
        const now = ctx.currentTime + 0.045 + i * 0.042;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        const base = 480 + i * 52;
        osc.frequency.setValueAtTime(base, now);
        osc.frequency.exponentialRampToValueAtTime(base * 1.28, now + 0.045);
        gain.gain.setValueAtTime(Math.max(0.001, 0.13 * this.volume), now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.06);
      }
    } catch {
      // ignore
    }
  }

  // ── Chuyển Nhà Náo Loạn ──
  playTake(heavy = false) {
    this._sweep('triangle', heavy ? 130 : 260, heavy ? 210 : 470, 0.16, 0.1);
    if (heavy) this._noise(500, 180, 0.12, 0.12);
  }

  playPutDown(heavy = false) {
    this._sweep('sine', heavy ? 130 : 210, heavy ? 48 : 90, heavy ? 0.34 : 0.2, heavy ? 0.16 : 0.1);
    this._noise(heavy ? 700 : 1200, 200, 0.08, 0.08);
  }

  /** A flat hand; hit: on somebody or something. */
  playSlap(hit = false) {
    this._noise(2600, 700, hit ? 0.3 : 0.1, hit ? 0.07 : 0.1);
    if (hit) this._sweep('triangle', 420, 130, 0.2, 0.08);
  }

  /** Something heavy comes down. */
  playThud() {
    this._sweep('sine', 120, 34, 0.5, 0.3);
    this._noise(900, 120, 0.26, 0.2);
  }

  playSmash() {
    this._noise(9000, 1600, 0.32, 0.32);
    [2100, 2900, 1700, 3400].forEach((f, i) => this._sweep('triangle', f, f * 0.72, 0.07, 0.16, i * 0.045));
  }

  /** left: how many things are still to come. */
  playLoaded(left = 1) {
    this._noise(600, 160, 0.16, 0.1);
    const notes = left === 0 ? [523, 659, 784, 1047] : [587, 880];
    notes.forEach((f, i) => this._sweep('triangle', f, f, 0.15, 0.16, 0.05 + i * 0.075));
  }

  playDoor(shut = true) {
    this._noise(shut ? 1500 : 2600, 220, shut ? 0.3 : 0.1, shut ? 0.16 : 0.2);
    this._sweep('sine', shut ? 120 : 240, shut ? 45 : 330, shut ? 0.32 : 0.06, 0.16);
  }

  playCritter(look) {
    if (look === 'bike') {
      for (const d of [0, 0.2]) {
        this._sweep('square', 392, 392, 0.07, 0.14, d);
        this._sweep('square', 494, 494, 0.05, 0.14, d);
      }
    } else if (look === 'dog') {
      for (const d of [0, 0.19]) {
        this._sweep('sawtooth', 430, 170, 0.14, 0.1, d);
        this._noise(1500, 400, 0.08, 0.08, d);
      }
    } else if (look === 'rooster') {
      [[620, 760, 0.1], [820, 900, 0.1], [900, 1180, 0.16], [1180, 700, 0.36]].forEach(([a, b, dur], i) => this._sweep('sawtooth', a, b, 0.07, dur, [0, 0.12, 0.25, 0.42][i]));
    } else if (look === 'cat') {
      this._sweep('sawtooth', 560, 980, 0.07, 0.16);
      this._sweep('sawtooth', 980, 420, 0.07, 0.3, 0.15);
    } else {
      this._noise(3200, 700, 0.16, 0.6); // Water
    }
  }

  playOthelloPass() {
    if (!this._canPlay()) return;
    try {
      const ctx = this._ctx();
      if (!ctx) return;
      const notes = [440, 349.23, 523.25];
      notes.forEach((f, idx) => {
        const now = ctx.currentTime + idx * 0.085;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(f, now);
        gain.gain.setValueAtTime(Math.max(0.001, 0.16 * this.volume), now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.13);
      });
    } catch {
      // ignore
    }
  }
}

export const sfx = new SoundEngine();
