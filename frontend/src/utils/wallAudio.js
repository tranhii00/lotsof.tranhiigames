// Music and sounds of Cờ Chặn Tường. The music stands in for the usual one while the game is open (see bgm.visit).
import calmUrl from '../assets/walls/ho-sen.mp3';
import tenseUrl from '../assets/walls/sat-dich.mp3';
import { sfx } from './sfx';
import { loadVolume } from './volume';

const LOOP = { from: 0.5, seconds: 80 }; // Same numbers as in scripts/make-wall-music.mjs

/** False until the first touch: browsers keep a page silent before it. */
const mayPlay = () => navigator.userActivation?.hasBeenActive !== false;

/** Two layers that run in step: the pond, and drums for when somebody is close to the goal. */
class WallMusic {
  constructor() {
    this.volume = loadVolume('bgmVolume', 30) / 100;
    this.tension = 0;
  }

  play() {
    if (!mayPlay()) return;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      try {
        this.ctx = new AudioCtx({ sampleRate: 32000 }); // As the files are; saves a third of the memory
      } catch {
        this.ctx = new AudioCtx();
      }
      this.out = this.ctx.createGain();
      this.out.gain.value = this.volume;
      this.out.connect(this.ctx.destination);
    }
    this.ctx.resume().catch(() => {});
    this._load();
  }

  pause() {
    this.ctx?.suspend().catch(() => {});
  }

  setVolume(vol) {
    this.volume = Math.max(0, Math.min(1, vol));
    if (this.ctx) this.out.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.03);
  }

  /** 0 = only the pond, 1 = drums. */
  setTension(level) {
    if (level === this.tension) return;
    this.tension = level;
    if (this.drums) this.drums.gain.setTargetAtTime(level * 0.8, this.ctx.currentTime, level ? 0.8 : 1.4);
  }

  _load() {
    if (this.loading) return;
    const sound = async (url) => {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`${url}: ${res.status}`);
      return this.ctx.decodeAudioData(await res.arrayBuffer());
    };
    this.loading = Promise.all([sound(calmUrl), sound(tenseUrl)])
      .then(([calm, tense]) => {
        const at = this.ctx.currentTime + 0.06;
        const start = (buffer, level) => {
          const source = this.ctx.createBufferSource();
          const gain = this.ctx.createGain();
          Object.assign(source, { buffer, loop: true, loopStart: LOOP.from, loopEnd: LOOP.from + LOOP.seconds });
          gain.gain.value = level;
          source.connect(gain);
          gain.connect(this.out);
          source.start(at, LOOP.from);
          return gain;
        };
        start(calm, 1);
        this.drums = start(tense, this.tension * 0.8);
      })
      .catch(() => {
        this.loading = null; // No network now: the next touch tries again
      });
  }
}

export const wallMusic = new WallMusic();

// ── Sounds, computed once per page ──────────────────────────────

const TAU = Math.PI * 2;

/** Adds one struck thing: parts = [frequency, strength, how fast it fades]; noise: the touch itself. */
function strike(data, rate, at, parts, { noise = 0, dark = 0.4, gain = 1, bend = 0 } = {}) {
  const from = Math.round(at * rate);
  const phases = parts.map(() => 0);
  let low = 0;
  for (let i = from; i < data.length; i++) {
    const t = (i - from) / rate;
    let v = 0;
    parts.forEach(([f, a, fade], k) => {
      phases[k] += (TAU * f * (1 + bend * Math.exp(-t * 40))) / rate;
      v += Math.sin(phases[k]) * a * Math.exp(-t * fade);
    });
    if (noise && t < 0.12) {
      low += (Math.random() * 2 - 1 - low) * dark;
      v += low * noise * Math.exp(-t * 55);
    }
    data[i] += v * gain * Math.min(1, t * 2500);
  }
}

const pole = (f) => [[f, 0.6, 26], [f * 2.76, 0.34, 44], [f * 5.4, 0.16, 80]]; // Hollow bamboo
const note = (midi) => 440 * 2 ** ((midi - 69) / 12);
const bell = (midi, fade = 5) => [[note(midi), 0.6, fade], [note(midi) * 3.93, 0.2, fade * 3.6], [note(midi) * 9.5, 0.07, fade * 9]];

const MAKE = {
  // Paws on a tile
  step: [0.16, (d, r) => strike(d, r, 0, [[196, 0.7, 42], [410, 0.22, 70]], { noise: 0.9, dark: 0.25, bend: 0.5 })],
  jump: [0.62, (d, r) => {
    strike(d, r, 0, [[250, 0.4, 14]], { bend: -0.55, gain: 0.8 });
    strike(d, r, 0.06, bell(76, 12), { gain: 0.3 });
    strike(d, r, 0.13, bell(83, 12), { gain: 0.3 });
    strike(d, r, 0.42, [[170, 0.9, 34], [360, 0.3, 60]], { noise: 1.1, dark: 0.25, bend: 0.5 });
  }],
  // Nine poles hit the stone, not quite at once
  fence: [0.5, (d, r) => {
    for (let i = 0; i < 9; i++) strike(d, r, i * 0.0075 + (i % 3) * 0.004, pole(430 + ((i * 5) % 9) * 47), { noise: 0.5, dark: 0.6, gain: 0.3 });
    strike(d, r, 0.004, [[92, 1.1, 20], [140, 0.5, 26]], { bend: 0.6, gain: 0.9 });
    for (let i = 0; i < 4; i++) strike(d, r, 0.1 + i * 0.034, pole(620 + i * 70), { gain: 0.09 - i * 0.015 });
  }],
  turn: [0.14, (d, r) => {
    strike(d, r, 0, pole(760), { noise: 0.3, gain: 0.3 });
    strike(d, r, 0.045, pole(980), { gain: 0.22 });
  }],
  slide: [0.05, (d, r) => strike(d, r, 0, [[1250, 0.3, 120]], { noise: 0.25, dark: 0.7, gain: 0.3 })],
  no: [0.26, (d, r) => {
    strike(d, r, 0, [[165, 0.8, 24], [248, 0.3, 30]], { noise: 0.5, dark: 0.15 });
    strike(d, r, 0.1, [[139, 0.8, 20], [208, 0.3, 26]], { noise: 0.4, dark: 0.15 });
  }],
  smash: [0.95, (d, r) => {
    strike(d, r, 0, [[74, 1.3, 11], [118, 0.6, 16]], { bend: 1.2, noise: 2.6, dark: 0.5 });
    for (let i = 0; i < 17; i++) strike(d, r, 0.02 + i * i * 0.0024 + Math.random() * 0.012, pole(340 + Math.random() * 620), { noise: 0.8, dark: 0.7, gain: 0.32 * (1 - i / 21) });
  }],
  mine: [0.7, (d, r) => {
    strike(d, r, 0, bell(76, 7), { gain: 0.42 });
    strike(d, r, 0.1, bell(81, 6), { gain: 0.42 });
  }],
  // Somebody has only a step or two to go
  alarm: [0.8, (d, r) => {
    for (const at of [0, 0.15, 0.3]) strike(d, r, at, [[82, 1.1, 13], [123, 0.4, 20]], { bend: 0.7, noise: 0.5, dark: 0.2, gain: 0.8 });
    strike(d, r, 0.3, bell(68, 8), { gain: 0.35 });
    strike(d, r, 0.3, bell(69, 8), { gain: 0.3 });
  }],
  // A long way round: down the stairs
  detour: [0.95, (d, r) => [81, 79, 76, 74, 72, 69].forEach((m, i) => strike(d, r, i * 0.085, bell(m, 9), { gain: 0.34 }))],
  win: [2.9, (d, r) => {
    [57, 64, 69, 72, 76, 81, 84, 88].forEach((m, i) => strike(d, r, i * 0.075, bell(m, 3.4), { gain: 0.3 }));
    for (const m of [69, 73, 76, 81, 85]) strike(d, r, 0.78, bell(m, 2.1), { gain: 0.27 });
    strike(d, r, 0.78, [[110, 0.8, 2.4], [164.8, 0.5, 2.8], [277.2, 0.3, 3.4], [466, 0.16, 5]], { noise: 1, gain: 0.55 });
    [0, 0.13, 0.26, 0.39, 0.52, 0.65].forEach((t, i) => strike(d, r, 0.1 + t, [[96 - i * 3, 0.9, 16]], { bend: 0.9, noise: 0.4, dark: 0.2, gain: 0.3 + i * 0.07 }));
  }],
  lose: [1.7, (d, r) => {
    [72, 69, 65, 64].forEach((m, i) => strike(d, r, i * 0.2, bell(m, 4), { gain: 0.36 }));
    strike(d, r, 0.8, bell(57, 2.4), { gain: 0.45 });
    strike(d, r, 0.8, [[82, 0.7, 5]], { bend: 0.4, gain: 0.6 });
  }],
  star: [0.8, (d, r) => [84, 88, 91].forEach((m, i) => strike(d, r, i * 0.06, bell(m, 6), { gain: 0.3 }))],
};

/** The samples of one sound, never louder than 0.9. */
export function wallSound(name, rate) {
  const [seconds, make] = MAKE[name];
  const data = new Float32Array(Math.round(seconds * rate));
  make(data, rate);
  let top = 0;
  for (const v of data) top = Math.max(top, Math.abs(v));
  const out = Math.round(rate * 0.012);
  for (let i = 0; i < data.length; i++) data[i] *= (0.9 / Math.max(top, 0.9)) * Math.min(1, (data.length - i) / out);
  return data;
}
export const WALL_SOUNDS = Object.keys(MAKE);

const LEVEL = { step: 0.5, slide: 0.3, turn: 0.5, mine: 0.42, jump: 0.7, fence: 0.95, no: 0.5, detour: 0.5, alarm: 0.75 };
const buffers = new Map();

/** delay in milliseconds, speed 1 = as written, pan -1 to 1. */
export function playWall(name, { delay = 0, gain = 1, speed = 1, pan = 0 } = {}) {
  if (!sfx._canPlay()) return;
  try {
    const ctx = sfx._ctx();
    if (!ctx) return;
    if (!buffers.has(name)) {
      const data = wallSound(name, ctx.sampleRate);
      const buffer = ctx.createBuffer(1, data.length, ctx.sampleRate);
      buffer.copyToChannel(data, 0);
      buffers.set(name, buffer);
    }
    const source = ctx.createBufferSource();
    source.buffer = buffers.get(name);
    source.playbackRate.value = speed * (['step', 'fence', 'smash'].includes(name) ? 0.95 + Math.random() * 0.1 : 1);
    const level = ctx.createGain();
    level.gain.value = gain * (LEVEL[name] ?? 0.85) * sfx.volume * 1.15;
    source.connect(level);
    let end = level;
    if (pan && ctx.createStereoPanner) {
      end = ctx.createStereoPanner();
      end.pan.value = Math.max(-1, Math.min(1, pan));
      level.connect(end);
    }
    end.connect(ctx.destination);
    source.start(ctx.currentTime + delay / 1000);
  } catch {
    // A sound is never worth a broken game
  }
}
