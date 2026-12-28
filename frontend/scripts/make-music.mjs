// Composes and renders the music of the page: node scripts/make-music.mjs   (needs ffmpeg)
//   public/nhac-nen.mp3   96 s that repeat without a seam, D pentatonic, 120 beats per minute
//   public/nhac-intro.mp3 the opening film: grows for 6.47 s, lands on the title, where the loop above takes over
// Every note is computed here, nothing is sampled, so the music belongs to this project.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const RATE = 32000;
export const TAU = Math.PI * 2;
const BEAT = 0.5;
const BAR = 4 * BEAT;
const BARS = 48;
export const LAND = 6.47; // The title of the film lands; same number as in src/canvas/introScene.js

export const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);
let seed = 7;
export const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;

/** A stereo tape. ring: what runs over the end sounds again at the beginning, so it repeats without a seam. */
export class Tape {
  constructor(seconds, ring = false) {
    this.n = Math.round(seconds * RATE);
    this.ring = ring;
    this.l = new Float32Array(this.n);
    this.r = new Float32Array(this.n);
    this.wetL = new Float32Array(this.n);
    this.wetR = new Float32Array(this.n);
  }

  /** fn(seconds since the start of the note, sample number) -> value */
  add(at, seconds, fn, { gain = 1, pan = 0, wet = 0.2 } = {}) {
    const start = Math.round(at * RATE);
    const [gl, gr] = [gain * Math.cos(((pan + 1) * Math.PI) / 4), gain * Math.sin(((pan + 1) * Math.PI) / 4)];
    const count = Math.round(seconds * RATE);
    for (let i = 0; i < count; i++) {
      let k = start + i;
      if (this.ring) k = ((k % this.n) + this.n) % this.n;
      else if (k < 0 || k >= this.n) continue;
      const v = fn(i / RATE, i) * Math.min(1, (count - i) / 200);
      this.l[k] += v * gl;
      this.r[k] += v * gr;
      this.wetL[k] += v * gl * wet;
      this.wetR[k] += v * gr * wet;
    }
  }

  /** A small wooden hall. */
  room() {
    const tail = (input, out, spread) => {
      const combs = [1116, 1188, 1277, 1356, 1422, 1491].map((d) => ({ buf: new Float32Array(Math.round(((d + spread) * RATE) / 44100)), i: 0, low: 0 }));
      const passes = [556, 441, 341].map((d) => ({ buf: new Float32Array(Math.round(((d + spread) * RATE) / 44100)), i: 0 }));
      for (let k = this.ring ? -this.n : 0; k < this.n; k++) {
        const x = input[(k + this.n) % this.n] * 0.09;
        let sum = 0;
        for (const c of combs) {
          const y = c.buf[c.i];
          c.low = y * 0.62 + c.low * 0.38;
          c.buf[c.i] = x + c.low * 0.8;
          c.i = (c.i + 1) % c.buf.length;
          sum += y;
        }
        for (const p of passes) {
          const y = p.buf[p.i];
          p.buf[p.i] = sum + y * 0.5;
          p.i = (p.i + 1) % p.buf.length;
          sum = y - sum;
        }
        if (k >= 0) out[k] += sum;
      }
    };
    tail(this.wetL, this.l, 0);
    tail(this.wetR, this.r, 23);
  }

  save(file, { peak = 0.85, lead = 0, rate = '96k' } = {}) {
    this.room();
    let top = 0;
    for (let i = 0; i < this.n; i++) top = Math.max(top, Math.abs(this.l[i]), Math.abs(this.r[i]));
    const soft = (v) => Math.tanh((v / top) * 1.35) / Math.tanh(1.35);
    const pad = Math.round(lead * RATE); // The end once more before the beginning and the other way round: an mp3 is never cut exactly
    const total = this.n + pad * 2;
    const wav = Buffer.alloc(44 + total * 4);
    wav.write('RIFF', 0);
    wav.writeUInt32LE(36 + total * 4, 4);
    wav.write('WAVEfmt ', 8);
    wav.writeUInt32LE(16, 16);
    wav.writeUInt16LE(1, 20);
    wav.writeUInt16LE(2, 22);
    wav.writeUInt32LE(RATE, 24);
    wav.writeUInt32LE(RATE * 4, 28);
    wav.writeUInt16LE(4, 32);
    wav.writeUInt16LE(16, 34);
    wav.write('data', 36);
    wav.writeUInt32LE(total * 4, 40);
    for (let i = 0; i < total; i++) {
      const k = (i - pad + this.n) % this.n;
      wav.writeInt16LE(Math.round(soft(this.l[k]) * peak * 32767), 44 + i * 4);
      wav.writeInt16LE(Math.round(soft(this.r[k]) * peak * 32767), 46 + i * 4);
    }
    const temp = path.join(os.tmpdir(), `${path.basename(file)}.wav`);
    fs.writeFileSync(temp, wav);
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', temp, '-codec:a', 'libmp3lame', '-b:a', rate, file]);
    fs.rmSync(temp);
    console.log(path.basename(file), `${(total / RATE).toFixed(2)} s`, `${Math.round(fs.statSync(file).size / 1024)} KB`);
  }
}

// ── Instruments ──

/** Đàn t'rưng: bamboo tubes struck with a soft mallet. */
export function trung(tape, at, midi, vel = 1, pan = 0) {
  const f = hz(midi);
  const click = Array.from({ length: 160 }, rnd);
  tape.add(at, 0.9, (t, i) =>
    Math.sin(TAU * f * t) * Math.exp(-t * 6.5) +
    0.32 * Math.sin(TAU * f * 3.93 * t) * Math.exp(-t * 24) +
    0.12 * Math.sin(TAU * f * 9.5 * t) * Math.exp(-t * 60) +
    0.22 * (click[i] || 0) * (1 - i / 160), { gain: 0.42 * vel, pan, wet: 0.35 });
}

/** Đàn tranh: a plucked string (Karplus and Strong), with a small bend at the start of a long note. */
export function tranh(tape, at, midi, vel = 1, pan = 0, seconds = 1.6) {
  const size = RATE / hz(midi);
  const whole = Math.floor(size);
  const rest = size - whole;
  const string = new Float32Array(whole + 1);
  let low = 0;
  for (let i = 0; i <= whole; i++) string[i] = low = low * 0.45 + rnd() * 0.55;
  let i0 = 0;
  let last = 0;
  tape.add(at, seconds, (t) => {
    const a = string[i0];
    const b = string[(i0 + 1) % string.length];
    const v = a * (1 - rest) + b * rest;
    string[i0] = (v * 0.5 + last * 0.5) * 0.9965;
    last = v;
    i0 = (i0 + 1) % string.length;
    return v * Math.min(1, t * 900);
  }, { gain: 0.42 * vel, pan, wet: 0.45 });
}

/** Sáo: a bamboo flute with breath and a slow vibrato. */
export function sao(tape, at, midi, seconds, vel = 1, pan = 0.15) {
  const f = hz(midi);
  let phase = 0;
  let air = 0;
  tape.add(at, seconds + 0.12, (t) => {
    const shape = Math.min(1, t / 0.07) * Math.min(1, Math.max(0, (seconds + 0.12 - t) / 0.12));
    const wave = 1 + 0.0055 * Math.sin(TAU * 5.1 * t) * Math.min(1, t / 0.45) - 0.012 * Math.exp(-t * 30);
    phase += (TAU * f * wave) / RATE;
    air = air * 0.7 + rnd() * 0.3;
    return shape * (Math.sin(phase) + 0.24 * Math.sin(phase * 2) + 0.07 * Math.sin(phase * 3) + air * 0.1);
  }, { gain: 0.17 * vel, pan, wet: 0.6 });
}

export function bass(tape, at, midi, seconds, vel = 1) {
  const f = hz(midi);
  tape.add(at, seconds, (t) => (Math.sin(TAU * f * t) + 0.35 * Math.sin(TAU * f * 2 * t) * Math.exp(-t * 7)) * Math.min(1, t * 160) * Math.exp(-t * 2.1), { gain: 0.21 * vel, wet: 0.04 });
}

/** A warm carpet far behind everything. */
export function pad(tape, at, notes, seconds, vel = 1) {
  notes.forEach((midi, n) => {
    const f = hz(midi);
    tape.add(at, seconds + 0.8, (t) => {
      const shape = Math.min(1, t / 0.7) * Math.min(1, Math.max(0, (seconds + 0.8 - t) / 0.8));
      return shape * (Math.sin(TAU * f * t) + 0.5 * Math.sin(TAU * f * 1.003 * t) + 0.16 * Math.sin(TAU * f * 2 * t));
    }, { gain: 0.03 * vel, pan: n % 2 ? 0.5 : -0.5, wet: 0.5 });
  });
}

export function drum(tape, at, vel = 1, f = 62) {
  let phase = 0;
  tape.add(at, 0.42, (t) => {
    phase += (TAU * f * (1 + 1.6 * Math.exp(-t * 34))) / RATE;
    return Math.sin(phase) * Math.exp(-t * 11);
  }, { gain: 0.34 * vel, wet: 0.08 });
}

/** Phách: two pieces of wood. */
export function wood(tape, at, vel = 1, f = 1180, p = 0.3) {
  tape.add(at, 0.12, (t) => (Math.sin(TAU * f * t) + 0.5 * Math.sin(TAU * f * 1.51 * t)) * Math.exp(-t * 62), { gain: 0.16 * vel, pan: p, wet: 0.3 });
}

export function shaker(tape, at, vel = 1) {
  let last = 0;
  tape.add(at, 0.07, (t) => {
    const x = rnd();
    const v = x - last;
    last = x;
    return v * Math.min(1, t * 220) * Math.exp(-t * 58);
  }, { gain: 0.05 * vel, pan: -0.35, wet: 0.1 });
}

// ── The loop ──

const CHORD = {
  D: { root: 38, tones: [62, 66, 69], pick: [62, 69, 74, 69] },
  Bm: { root: 35, tones: [59, 62, 66], pick: [59, 66, 71, 66] },
  G: { root: 43, tones: [59, 62, 67], pick: [62, 67, 71, 67] },
  A: { root: 45, tones: [57, 61, 64], pick: [61, 64, 69, 64] },
  Em: { root: 40, tones: [59, 64, 67], pick: [59, 64, 71, 64] },
};
// A note: [eighth in the bar, pitch, eighths it lasts]
const TUNE_A = [
  [[0, 81], [3, 83], [4, 81], [6, 78]],
  [[0, 76], [2, 78], [3, 76], [4, 74]],
  [[0, 79], [3, 81], [4, 83], [6, 86]],
  [[0, 81], [4, 76], [6, 78]],
  [[0, 78], [3, 81], [4, 78], [6, 76]],
  [[0, 74], [2, 76], [4, 79], [6, 83]],
  [[0, 81], [2, 79], [3, 78], [4, 76], [6, 73]],
  [[0, 74], [6, 69], [7, 71]],
];
const TUNE_A2 = [
  [[0, 81], [2, 86], [3, 83], [4, 81], [6, 78]],
  [[0, 81], [2, 78], [3, 76], [4, 74], [7, 76]],
  [[0, 79], [1, 81], [2, 83], [4, 86], [6, 83]],
  [[0, 81], [3, 76], [4, 81], [6, 78]],
  [[0, 78], [2, 81], [3, 83], [4, 81], [6, 78]],
  [[0, 79], [2, 83], [4, 79], [6, 76]],
  [[0, 76], [2, 78], [3, 76], [4, 73], [6, 76]],
  [[0, 74], [3, 69], [4, 74]],
];
const TUNE_B = [
  [[0, 78, 3], [3, 81, 1], [4, 83, 4]],
  [[0, 83, 2], [2, 81, 2], [4, 79, 4]],
  [[0, 78, 3], [3, 76, 1], [4, 74, 4]],
  [[0, 76, 6], [6, 78, 2]],
  [[0, 78, 3], [3, 81, 1], [4, 86, 4]],
  [[0, 83, 2], [2, 86, 2], [4, 83, 2], [6, 81, 2]],
  [[0, 79, 3], [3, 78, 1], [4, 76, 4]],
  [[0, 76, 2], [2, 78, 2], [4, 81, 4]],
];
const WAY_A = ['D', 'D', 'G', 'A', 'Bm', 'G', 'A', 'D'];
const WAY_B = ['Bm', 'G', 'D', 'A', 'Bm', 'G', 'Em', 'A'];
const WAY_C = ['G', 'A', 'D', 'Bm', 'G', 'A', 'D', 'D'];

/** tune, who plays it, how full the band is (0..1) */
const PARTS = [
  { way: WAY_A, trung: TUNE_A, full: 0.7 },
  { way: WAY_A, trung: TUNE_A2, full: 1, answer: true },
  { way: WAY_B, sao: TUNE_B, full: 0.8 },
  { way: WAY_C, full: 0.25, rest: true },
  { way: WAY_A, trung: TUNE_A2, full: 1, answer: true, low: TUNE_A },
  { way: WAY_B, sao: TUNE_B, full: 0.9, echo: true },
];

function loop(tape) {
  PARTS.forEach((part, p) => {
    part.way.forEach((name, b) => {
      const at = (p * 8 + b) * BAR;
      const eighth = (n) => at + n * (BEAT / 2) + (n % 2 ? 0.018 : 0); // A little swing
      const chord = CHORD[name];
      pad(tape, at, chord.tones, BAR, part.rest ? 1.5 : 1);
      const low = chord.root > 40 ? chord.root - 12 : chord.root;
      bass(tape, eighth(0), low + 12, 0.8, 0.9);
      if (!part.rest) {
        bass(tape, eighth(3), low + 12, 0.4, 0.5);
        bass(tape, eighth(4), low + 19 > 52 ? low + 7 : low + 19, 0.6, 0.6);
        if (b % 2) bass(tape, eighth(7), low + 12, 0.3, 0.45);
      }
      // The zither rocks through the chord
      const picks = part.rest ? [0, 1, 2, 3, 4, 5, 6] : [1, 2, 5, 6];
      picks.forEach((n, i) => tranh(tape, eighth(n), chord.pick[(i + b) % 4] + (part.rest && n === 4 ? 12 : 0), part.rest ? 0.62 : 0.4, i % 2 ? 0.45 : -0.45));

      for (const [n, midi] of part.trung?.[b] || []) trung(tape, eighth(n), midi, n % 4 ? 0.8 : 1, -0.1);
      for (const [n, midi] of part.low?.[b] || []) if (n % 4 === 0) trung(tape, eighth(n), midi - 12, 0.5, 0.35);
      for (const [n, midi, len] of part.sao?.[b] || []) sao(tape, eighth(n), midi, len * (BEAT / 2) * 0.94, 1);
      if (part.echo) for (const [n, midi] of part.sao[b]) trung(tape, eighth(n + 1), midi - 12, 0.4, 0.4);
      if (part.answer && b % 4 === 3) [74, 78, 81, 86].forEach((m, i) => tranh(tape, eighth(4 + i), m, 0.5, 0.3));
      if (part.rest && b === 7) [62, 64, 66, 69, 71, 74, 76, 78, 81, 83].forEach((m, i) => tranh(tape, at + BAR / 2 + i * 0.095, m, 0.36 + i * 0.03, -0.5 + i * 0.1));

      if (part.full > 0.5) {
        drum(tape, eighth(0), 0.62 * part.full);
        drum(tape, eighth(b % 2 ? 3 : 5), 0.34 * part.full);
        drum(tape, eighth(4), 0.4 * part.full, 78);
        for (let n = 0; n < 8; n++) shaker(tape, eighth(n), (n % 2 ? 0.95 : 0.55) * part.full);
        wood(tape, eighth(2), 0.8 * part.full);
        wood(tape, eighth(6), part.full);
        if (part.full >= 0.9 && b % 2) wood(tape, eighth(7), 0.55, 1420, -0.2);
        if (b === 7) [4, 5, 6, 6.5, 7, 7.5].forEach((n, i) => drum(tape, at + (n * BEAT) / 2, 0.24 + i * 0.06, 110 - i * 6));
      } else if (b % 2) wood(tape, eighth(6), 0.6);
    });
  });
}

// ── The film ──

/** Its cuts, from src/canvas/introScene.js: each scene gets its own bar-long idea on the same grid as the loop. */
function film(tape) {
  const g = (beats) => LAND - (13 - beats) * BEAT; // Beat 13 is the landing
  pad(tape, 0, [50, 57, 62], 4.4, 1.6);
  // Ball: two bounces, answered by the bamboo
  [[0.42, 69], [0.92, 74], [1.18, 76]].forEach(([at, m]) => trung(tape, at, m, 0.9));
  drum(tape, 0.42, 0.5);
  drum(tape, 0.92, 0.6);
  // Pool: a run of balls
  [81, 78, 76, 74, 71].forEach((m, i) => trung(tape, 1.92 + i * 0.085, m, 0.75 - i * 0.07, -0.4 + i * 0.2));
  // 2048: eight steps up, faster and faster
  [2.72, 2.84, 2.94, 3.03, 3.11, 3.18, 3.24, 3.3].forEach((at, i) => tranh(tape, at, [62, 64, 66, 69, 71, 74, 76, 78][i], 0.6 + i * 0.04, -0.5 + i * 0.14));
  // Cards
  [3.48, 3.7, 3.92].forEach((at, i) => wood(tape, at, 0.9, 980 + i * 160, i * 0.3 - 0.3));
  // Bass and drum close in
  for (let b = 2; b < 13; b += 1) bass(tape, g(b), b < 6 ? 50 : b < 9 ? 47 : 45, 0.45, 0.45 + b * 0.035);
  for (let b = 6; b < 12; b += b < 9 ? 1 : 0.5) drum(tape, g(b), 0.35 + b * 0.03, 70);
  for (let i = 0; i < 9; i++) drum(tape, g(12) + (i * BEAT) / 9, 0.24 + i * 0.05, 120 - i * 5);
  // The lantern tunnel: the zither sweeps up into the title
  [57, 59, 61, 64, 66, 69, 71, 73, 76, 78, 81, 83, 85, 88].forEach((m, i) => tranh(tape, 5.06 + i * 0.094, m, 0.42 + i * 0.03, Math.sin(i) * 0.6, 1.2));
  [[5.0, 76, 0.4], [5.47, 78, 0.4], [5.97, 81, 0.44]].forEach(([at, m, len]) => sao(tape, at, m, len, 1.1));
  // Wind that rises to the landing
  let low = 0;
  tape.add(4.9, LAND - 4.9, (t) => {
    const k = t / (LAND - 4.9);
    low += (rnd() - low) * (0.04 + 0.4 * k * k);
    return low * k * k;
  }, { gain: 0.5, wet: 0.3 });
  // The landing: gong, drum and the full chord, then the loop goes on underneath
  [73.4, 110, 146.8, 220.3, 311, 417].forEach((f, i) => tape.add(LAND, 3.2, (t) => Math.sin(TAU * f * t * (1 - 0.004 * Math.min(1, t))) * Math.exp(-t * (1 + i * 0.35)), { gain: 0.3 / (1 + i * 0.5), pan: i % 2 ? 0.3 : -0.3, wet: 0.5 }));
  drum(tape, LAND, 1.3, 52);
  [62, 66, 69, 74, 78, 81, 86].forEach((m, i) => tranh(tape, LAND + i * 0.018, m, 0.55, -0.6 + i * 0.2, 2.4));
}

// Other pieces borrow the instruments without making this one anew
if (import.meta.main) {
  const publicDir = path.resolve(import.meta.dirname, '..', 'public');
  const song = new Tape(BARS * BAR, true);
  loop(song);
  song.save(path.join(publicDir, 'nhac-nen.mp3'), { peak: 0.8, lead: 0.5 });
  const opening = new Tape(LAND + 3.4);
  film(opening);
  opening.save(path.join(publicDir, 'nhac-intro.mp3'), { peak: 0.88 });
}
