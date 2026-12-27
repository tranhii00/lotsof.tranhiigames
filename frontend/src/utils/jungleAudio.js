// Music and sounds of Cờ Thú. The music stands in for the usual one while the game is open (see bgm.visit).
import forestUrl from '../assets/jungle/rung-xanh.mp3';
import drumsUrl from '../assets/jungle/trong-don.mp3';
import { ELEPHANT, LION, TIGER } from '../../shared/jungleRules.js';
import { EFFECT_NAMES } from './jungleVoices';
import { sfx } from './sfx';
import { loadVolume } from './volume';

const LOOP = { from: 0.5, seconds: 76.8 }; // Same numbers as in scripts/make-jungle-music.mjs

/** False until the first touch: browsers keep a page silent before it. */
const mayPlay = () => navigator.userActivation?.hasBeenActive !== false;

/** Two layers that run in step: the forest, and drums for the tense moments. */
class JungleMusic {
  title = 'Rừng Xanh';

  artist = 'Nhạc riêng của Cờ Thú';

  constructor() {
    this.volume = loadVolume('bgmVolume', 30) / 100;
    this.tension = 0;
    this.on = false;
  }

  play() {
    this.on = true;
    if (!mayPlay()) return Promise.resolve();
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return Promise.resolve();
      try {
        this.ctx = new AudioCtx({ sampleRate: 32000 }); // As the files are; saves a third of the memory
      } catch {
        this.ctx = new AudioCtx();
      }
      this.out = this.ctx.createGain();
      this.out.gain.value = this.volume;
      this.duck = this.ctx.createGain();
      this.duck.connect(this.out);
      this.out.connect(this.ctx.destination);
    }
    this.ctx.resume().catch(() => {});
    this._load();
    return Promise.resolve();
  }

  pause() {
    this.on = false;
    this.ctx?.suspend().catch(() => {});
  }

  setVolume(vol) {
    this.volume = Math.max(0, Math.min(1, vol));
    if (this.ctx) this.out.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.03);
  }

  /** 0 = quiet forest, 1 = drums: somebody is close to a den. */
  setTension(level) {
    if (level === this.tension) return;
    this.tension = level;
    if (this.drums) this.drums.gain.setTargetAtTime(level * 0.9, this.ctx.currentTime, level ? 0.7 : 1.5);
  }

  /** Steps back for a moment, so that a roar can be heard. */
  bow(seconds) {
    if (!this.ctx || !this.on) return;
    const now = this.ctx.currentTime;
    this.duck.gain.cancelScheduledValues(now);
    this.duck.gain.setTargetAtTime(0.4, now, 0.05);
    this.duck.gain.setTargetAtTime(1, now + seconds, 0.35);
  }

  _load() {
    if (this.loading) return;
    const sound = async (url) => {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`${url}: ${res.status}`);
      return this.ctx.decodeAudioData(await res.arrayBuffer());
    };
    this.loading = Promise.all([sound(forestUrl), sound(drumsUrl)])
      .then(([forest, drums]) => {
        const at = this.ctx.currentTime + 0.06;
        const start = (buffer, level) => {
          const source = this.ctx.createBufferSource();
          const gain = this.ctx.createGain();
          Object.assign(source, { buffer, loop: true, loopStart: LOOP.from, loopEnd: LOOP.from + LOOP.seconds });
          gain.gain.value = level;
          source.connect(gain);
          gain.connect(this.duck);
          source.start(at, LOOP.from);
          return gain;
        };
        start(forest, 1);
        this.drums = start(drums, this.tension * 0.9);
      })
      .catch(() => {
        this.loading = null; // No network now: the next touch tries again
      });
  }
}

export const jungleMusic = new JungleMusic();

const RATE = 32000; // The browser fits it to the loudspeaker
const samples = new Map(); // name -> Float32Array, computed by the worker
const buffers = new Map();
let asked = false;
let echo = null;

/** Computes all sounds in the background as soon as the game opens; the ones needed first come first. */
export function warmUpJungle() {
  if (asked) return;
  asked = true;
  const first = ['lift', 'step', 'land', 'splash'];
  const names = [...first, 8, 7, 6, 5, 4, 3, 2, 1, ...EFFECT_NAMES.filter((n) => !first.includes(n))];
  try {
    const worker = new Worker(new URL('../workers/jungleSound.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => samples.set(data.name, data.samples);
    worker.postMessage({ names, rate: RATE });
  } catch {
    // Without workers the game stays silent, but it runs
  }
}

function bufferOf(ctx, name) {
  let buffer = buffers.get(name);
  if (!buffer && samples.has(name)) {
    const data = samples.get(name);
    buffer = ctx.createBuffer(1, data.length, RATE);
    buffer.copyToChannel(data, 0);
    buffers.set(name, buffer);
  }
  return buffer;
}

/** Trees answer: a short, dark echo. */
function echoOf(ctx) {
  if (echo?.context === ctx) return echo;
  const n = Math.round(ctx.sampleRate * 1.3);
  const buffer = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let low = 0;
    for (let i = 0; i < n; i++) {
      low += (Math.random() * 2 - 1 - low) * 0.32;
      data[i] = i < ctx.sampleRate * 0.03 ? 0 : low * Math.exp(-i / (ctx.sampleRate * 0.27));
    }
  }
  echo = ctx.createConvolver();
  echo.buffer = buffer;
  const level = ctx.createGain();
  level.gain.value = 0.34;
  echo.connect(level);
  level.connect(ctx.destination);
  return echo;
}

/** name: one of EFFECT_NAMES, or the rank of an animal for its voice. delay in milliseconds, pan from -1 to 1. */
export function playJungle(name, { gain = 1, delay = 0, pan = 0, speed = 1, far = false } = {}) {
  if (!sfx._canPlay()) return;
  try {
    const ctx = sfx._ctx();
    const buffer = ctx && bufferOf(ctx, name);
    if (!buffer) return; // Not computed yet
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = speed * (typeof name === 'number' || name === 'step' ? 0.96 + Math.random() * 0.08 : 1);
    const level = ctx.createGain();
    level.gain.value = gain * sfx.volume * 1.15;
    source.connect(level);
    let end = level;
    if (pan && ctx.createStereoPanner) {
      end = ctx.createStereoPanner();
      end.pan.value = pan;
      level.connect(end);
    }
    end.connect(ctx.destination);
    if (far) end.connect(echoOf(ctx));
    source.start(ctx.currentTime + delay / 1000);
  } catch {
    // A sound is never worth a broken game
  }
}

export function playVoice(rank, { delay = 0, pan = 0, gain = 1 } = {}) {
  playJungle(rank, { gain: gain * 0.85, delay, pan, far: true });
  if ([LION, TIGER, ELEPHANT].includes(rank) && sfx._canPlay()) setTimeout(() => jungleMusic.bow(0.9), delay);
}
