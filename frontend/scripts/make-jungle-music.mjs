// Composes and renders the music of Cờ Thú: node scripts/make-jungle-music.mjs   (needs ffmpeg)
//   src/assets/jungle/rung-xanh.mp3   32 bars that repeat without a seam: marimba, kalimba, bamboo flute, hand drums, birds
//   src/assets/jungle/trong-don.mp3   drums of the same length, faded in on top when an animal is close to a den
// Every note is computed here, nothing is sampled, so the music belongs to this project.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const RATE = 32000;
const TAU = Math.PI * 2;
const BEAT = 0.6; // 100 beats per minute
const BAR = 4 * BEAT;
const EIGHTH = BEAT / 2;
const SIXTEENTH = BEAT / 4;
const BARS = 32;
export const LOOP_SECONDS = BARS * BAR;
const LEAD = 0.5; // Spare music on both sides of the loop: an mp3 never starts or ends exactly where it was cut

const NAMES = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const midi = (name) => NAMES[name[0]] + (name[1] === '#' ? 1 : 0) + 12 * (Number(name.at(-1)) + 1);
const hz = (m) => 440 * 2 ** ((m - 69) / 12);
let seed = 20261227;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;

/** A stereo tape in a ring: what runs over the end sounds again at the beginning. */
class Tape {
  constructor() {
    this.n = Math.round(LOOP_SECONDS * RATE);
    [this.l, this.r, this.wetL, this.wetR] = Array.from({ length: 4 }, () => new Float32Array(this.n));
  }

  add(at, seconds, fn, { gain = 1, pan = 0, wet = 0.2 } = {}) {
    const start = Math.round(at * RATE);
    const gl = gain * Math.cos(((pan + 1) * Math.PI) / 4);
    const gr = gain * Math.sin(((pan + 1) * Math.PI) / 4);
    const count = Math.round(seconds * RATE);
    for (let i = 0; i < count; i++) {
      const k = (((start + i) % this.n) + this.n) % this.n;
      const v = fn(i / RATE) * Math.min(1, (count - i) / 160);
      this.l[k] += v * gl;
      this.r[k] += v * gr;
      this.wetL[k] += v * gl * wet;
      this.wetR[k] += v * gr * wet;
    }
  }

  /** A clearing between high trees: soft, dark reverberation. */
  room() {
    const tail = (input, out, spread) => {
      const combs = [1557, 1617, 1491, 1422, 1277, 1356].map((d) => ({ buf: new Float32Array(Math.round(((d + spread) * RATE) / 44100)), i: 0, low: 0 }));
      const passes = [556, 441, 341, 225].map((d) => ({ buf: new Float32Array(Math.round(((d + spread) * RATE) / 44100)), i: 0 }));
      for (let k = -this.n; k < this.n; k++) {
        const x = input[(k + this.n) % this.n] * 0.085;
        let sum = 0;
        for (const c of combs) {
          const y = c.buf[c.i];
          c.low = y * 0.5 + c.low * 0.5;
          c.buf[c.i] = x + c.low * 0.86;
          c.i = (c.i + 1) % c.buf.length;
          sum += y;
        }
        for (const p of passes) {
          const y = p.buf[p.i];
          p.buf[p.i] = sum + y * 0.5;
          p.i = (p.i + 1) % p.buf.length;
          sum = y - sum * 0.5;
        }
        if (k >= 0) out[k] += sum;
      }
    };
    tail(this.wetL, this.l, 0);
    tail(this.wetR, this.r, 23);
  }

  save(file, { channels = 2, kbps = 96, loudness = -17 } = {}) {
    this.room();
    let top = 0;
    let mean = [0, 0];
    for (let i = 0; i < this.n; i++) mean = [mean[0] + this.l[i] / this.n, mean[1] + this.r[i] / this.n];
    for (let i = 0; i < this.n; i++) {
      this.l[i] -= mean[0];
      this.r[i] -= mean[1];
      top = Math.max(top, Math.abs(this.l[i]), Math.abs(this.r[i]));
    }
    const lead = Math.round(LEAD * RATE);
    const total = this.n + lead * 2;
    const data = Buffer.alloc(total * 4);
    const soft = (v) => (Math.tanh((v / top) * 1.5) / Math.tanh(1.5)) * 0.8;
    for (let i = 0; i < total; i++) {
      const k = (i - lead + this.n) % this.n;
      data.writeInt16LE(Math.round(soft(this.l[k]) * 32000), i * 4);
      data.writeInt16LE(Math.round(soft(this.r[k]) * 32000), i * 4 + 2);
    }
    const head = Buffer.alloc(44);
    head.write('RIFF', 0);
    head.writeUInt32LE(36 + data.length, 4);
    head.write('WAVEfmt ', 8);
    head.writeUInt32LE(16, 16);
    head.writeUInt16LE(1, 20);
    head.writeUInt16LE(2, 22);
    head.writeUInt32LE(RATE, 24);
    head.writeUInt32LE(RATE * 4, 28);
    head.writeUInt16LE(4, 32);
    head.writeUInt16LE(16, 34);
    head.write('data', 36);
    head.writeUInt32LE(data.length, 40);
    const wav = path.join(os.tmpdir(), `${path.basename(file, '.mp3')}-${process.pid}.wav`);
    fs.writeFileSync(wav, Buffer.concat([head, data]));
    // One gain for the whole piece, so the loop stays without a seam
    const measured = measure(wav);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', wav, '-af', `volume=${(loudness - measured).toFixed(2)}dB`, '-ac', String(channels), '-c:a', 'libmp3lame', '-b:a', `${kbps}k`, file]);
    fs.rmSync(wav);
    console.log(path.basename(file), `${(fs.statSync(file).size / 1024).toFixed(0)} KB`, `${measured} -> ${loudness} LUFS`);
  }
}

/** Loudness of a file in LUFS (ffmpeg writes its report to stderr). */
function measure(wav) {
  const { stderr } = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', wav, '-af', 'ebur128', '-f', 'null', '-'], { encoding: 'utf8', maxBuffer: 1e8 });
  return Number(stderr.match(/I:\s+-?[\d.]+ LUFS/g).at(-1).match(/-?[\d.]+/)[0]);
}

// ── Instruments ─────────────────────────────────────────────────
const decay = (t, s) => Math.exp(-t / s);
const attack = (t, s) => Math.min(1, t / s);

/** A band-pass filter, for breath, shakers and skins. */
function band(freq, q) {
  const w = (TAU * freq) / RATE;
  const alpha = Math.sin(w) / (2 * q);
  const [b0, a1, a2] = [alpha / (1 + alpha), (-2 * Math.cos(w)) / (1 + alpha), (1 - alpha) / (1 + alpha)];
  let [x1, x2, y1, y2] = [0, 0, 0, 0];
  return (x) => {
    const y = b0 * (x - x2) - a1 * y1 - a2 * y2;
    [x2, x1, y2, y1] = [x1, x, y1, y];
    return y;
  };
}

function marimba(tape, at, m, { gain = 0.3, pan = 0, wet = 0.22 } = {}) {
  const f = hz(m);
  const long = 0.5 * 2 ** ((57 - m) / 24);
  tape.add(at, Math.min(1.8, long * 5), (t) => attack(t, 0.0015) * (Math.sin(TAU * f * t) * decay(t, long) + 0.26 * Math.sin(TAU * f * 3.98 * t) * decay(t, 0.07) + 0.07 * Math.sin(TAU * f * 9.6 * t) * decay(t, 0.022)), { gain, pan, wet });
}

function kalimba(tape, at, m, { gain = 0.24, pan = 0.2, wet = 0.45 } = {}) {
  const f = hz(m);
  tape.add(at, 2.2, (t) => attack(t, 0.002) * (Math.sin(TAU * f * t + 0.5 * Math.sin(TAU * f * 2 * t) * decay(t, 0.18)) * decay(t, 0.62) + 0.13 * Math.sin(TAU * f * 5.43 * t) * decay(t, 0.09) + 0.05 * Math.sin(TAU * f * 8.9 * t) * decay(t, 0.03)), { gain, pan, wet });
}

function flute(tape, at, seconds, m, { gain = 0.17, pan = -0.15, wet = 0.6 } = {}) {
  const f = hz(m);
  const air = band(f * 2, 2.2);
  const hiss = band(3400, 0.8);
  let phase = 0;
  tape.add(at, seconds + 0.16, (t) => {
    const scoop = -0.5 * decay(t, 0.045);
    const wobble = Math.min(1, Math.max(0, t - 0.22) * 3) * 0.16 * Math.sin(TAU * 5.1 * t);
    phase += (TAU * f * 2 ** ((scoop + wobble) / 12)) / RATE;
    const level = attack(t, 0.055) * (t > seconds ? Math.max(0, 1 - (t - seconds) / 0.16) : 1) * (0.86 + 0.14 * Math.sin(TAU * 5.1 * t));
    const noise = rnd();
    return level * (Math.sin(phase) + 0.24 * Math.sin(phase * 2) + 0.09 * Math.sin(phase * 3) + 0.55 * air(noise) + (0.1 + 0.55 * decay(t, 0.03)) * hiss(noise));
  }, { gain, pan, wet });
}

function bass(tape, at, m, seconds, gain = 0.34) {
  const f = hz(m);
  tape.add(at, seconds, (t) => attack(t, 0.006) * decay(t, 0.42) * (Math.sin(TAU * f * t) + 0.36 * Math.sin(TAU * f * 2 * t) * decay(t, 0.16) + 0.1 * Math.sin(TAU * f * 3 * t) * decay(t, 0.07)), { gain, wet: 0.05 });
}

function pad(tape, at, seconds, notes, gain = 0.03) {
  for (const [i, m] of notes.entries()) {
    const f = hz(m);
    const tune = 1 + (i - 1) * 0.0016;
    tape.add(at, seconds + 0.9, (t) => {
      const level = attack(t, 0.8) * (t > seconds ? Math.max(0, 1 - (t - seconds) / 0.9) : 1);
      return level * (Math.sin(TAU * f * t) + 0.6 * Math.sin(TAU * f * tune * 1.003 * t + 1) + 0.22 * Math.sin(TAU * f * 2 * t) + 0.08 * Math.sin(TAU * f * 3 * t));
    }, { gain, pan: (i - 1) * 0.55, wet: 0.5 });
  }
}

const drum = {
  low: (tape, at, gain = 0.5, pan = 0) => {
    let phase = 0;
    const skin = band(180, 1);
    tape.add(at, 0.5, (t) => {
      phase += (TAU * (62 + 58 * decay(t, 0.03))) / RATE;
      return attack(t, 0.002) * (Math.sin(phase) * decay(t, 0.14) + 0.6 * skin(rnd()) * decay(t, 0.03));
    }, { gain, pan, wet: 0.14 });
  },
  tone: (tape, at, gain = 0.26, pan = 0.25, pitch = 1) => {
    const skin = band(700, 1);
    tape.add(at, 0.3, (t) => attack(t, 0.001) * ((Math.sin(TAU * 236 * pitch * t) + 0.55 * Math.sin(TAU * 366 * pitch * t)) * decay(t, 0.062) + 0.7 * skin(rnd()) * decay(t, 0.014)), { gain, pan, wet: 0.2 });
  },
  slap: (tape, at, gain = 0.22, pan = 0.25) => {
    const skin = band(1700, 0.9);
    tape.add(at, 0.2, (t) => attack(t, 0.0008) * (1.5 * skin(rnd()) * decay(t, 0.026) + 0.4 * Math.sin(TAU * 415 * t) * decay(t, 0.03)), { gain, pan, wet: 0.24 });
  },
  shaker: (tape, at, gain = 0.06, pan = -0.4) => {
    const seeds = band(6200, 0.9);
    tape.add(at, 0.09, (t) => attack(t, 0.014) * decay(Math.max(0, t - 0.014), 0.02) * seeds(rnd()) * 2.4, { gain, pan, wet: 0.08 });
  },
  block: (tape, at, gain = 0.09, pan = 0.5, pitch = 1) =>
    tape.add(at, 0.14, (t) => attack(t, 0.0008) * (Math.sin(TAU * 930 * pitch * t) * decay(t, 0.026) + 0.5 * Math.sin(TAU * 1410 * pitch * t) * decay(t, 0.016)), { gain, pan, wet: 0.35 }),
  big: (tape, at, gain = 0.8, pan = 0) => {
    let phase = 0;
    const skin = band(130, 0.8);
    tape.add(at, 1.1, (t) => {
      phase += (TAU * (52 + 40 * decay(t, 0.045))) / RATE;
      return attack(t, 0.002) * (Math.sin(phase) * decay(t, 0.3) + 1.1 * skin(rnd()) * decay(t, 0.05));
    }, { gain, pan, wet: 0.3 });
  },
};

const wild = {
  /** Somewhere in the trees: a few quick whistles. */
  bird: (tape, at, { pitch = 3200, notes = 3, pan = 0.7, gain = 0.03 } = {}) => {
    for (let i = 0; i < notes; i++) {
      const f = pitch * (1 + rnd() * 0.12);
      const bend = rnd() * 900 + (i % 2 ? 600 : -500);
      let phase = 0;
      tape.add(at + i * (0.11 + 0.03 * rnd()), 0.1, (t) => {
        phase += (TAU * (f + bend * (t / 0.1) + 170 * Math.sin(TAU * 42 * t))) / RATE;
        return Math.sin((Math.PI * t) / 0.1) * Math.sin(phase);
      }, { gain, pan, wet: 0.95 });
    }
  },
  cuckoo: (tape, at, pan = -0.8) => [[0, 698], [0.34, 554]].forEach(([d, f]) =>
    tape.add(at + d, 0.24, (t) => Math.sin((Math.PI * t) / 0.24) ** 0.7 * (Math.sin(TAU * f * t) + 0.1 * Math.sin(TAU * f * 2 * t)), { gain: 0.036, pan, wet: 1 })),
  frog: (tape, at, pan = 0.5) => {
    const throat = band(520, 3);
    tape.add(at, 0.36, (t) => {
      const beat = (t * 34) % 1;
      return Math.sin((Math.PI * t) / 0.36) * throat(beat < 0.24 ? rnd() * 0.5 + 0.6 : 0) * 2.2;
    }, { gain: 0.045, pan, wet: 0.6 });
  },
};

// ── The piece ───────────────────────────────────────────────────
const CHORDS = {
  G: ['G2', 'G3', 'B3', 'D4', 'G4'],
  Em: ['E2', 'E3', 'B3', 'E4', 'G4'],
  C: ['C3', 'E3', 'G3', 'C4', 'E4'],
  D: ['D3', 'F#3', 'A3', 'D4', 'F#4'],
  Am: ['A2', 'E3', 'A3', 'C4', 'E4'],
};
const PLAN = [
  ...['G', 'G', 'Em', 'Em', 'C', 'C', 'D', 'D'],
  ...['Em', 'Em', 'C', 'C', 'G', 'G', 'D', 'D'],
  ...['G', 'G', 'Em', 'Em', 'C', 'C', 'D', 'D'],
  ...['Am', 'Am', 'Em', 'Em', 'C', 'C', 'D', 'D'],
];
// One entry per eighth; a number of eighths after the colon for long notes
const TUNE = [
  'D5 . B4 D5 . E5 . D5', 'B4 . A4 G4 . A4 B4 .', 'E5 . B4 E5 . G5 . E5', 'D5 . B4 A4 . B4 . .',
  'G5 . E5 G5 . A5 . G5', 'E5 . D5 C5 . D5 E5 .', 'A5 . F#5 A5 . B5 . A5', 'F#5 . E5 D5 . . . .',
];
const SONG = ['B5:3 A5:1 G5:4', 'E5:3 G5:1 A5:4', 'G5:3 E5:1 C5:4', 'E5:2 G5:2 E5:4', 'D5:3 E5:1 G5:4', 'B5:3 A5:1 G5:4', 'A5:6 B5:2', 'A5:7 .:1'];
const CALL = ['E5:2 A5:4 G5:2', 'E5:7 .:1', 'B5:2 G5:4 E5:2', 'D5:3 E5:5', 'G5:2 C6:4 B5:2', 'G5:4 E5:4', 'F#5:2 A5:4 B5:2', 'D6:6 .:2'];

const swing = (step) => step * SIXTEENTH + (step % 2 ? SIXTEENTH * 0.14 : 0);

function longNotes(line, at, play) {
  let t = at;
  for (const item of line.split(' ')) {
    const [name, eighths] = item.split(':');
    if (name !== '.') play(t, midi(name), Number(eighths) * EIGHTH);
    t += Number(eighths) * EIGHTH;
  }
}

function forest() {
  const tape = new Tape();
  PLAN.forEach((name, bar) => {
    const at = bar * BAR;
    const part = Math.floor(bar / 8); // 0 tune, 1 flute song, 2 both, 3 quiet clearing
    const chord = CHORDS[name].map(midi);
    const quiet = part === 3 && bar % 8 < 4;

    // Marimba: 3 + 3 + 2 over the chord, twice per bar
    const pattern = quiet ? [[0, 1], [6, 3], [8, 2], [14, 3]] : [[0, 1], [3, 3], [6, 4], [8, 2], [11, 3], [14, 4]];
    pattern.forEach(([step, i], k) => marimba(tape, at + swing(step), chord[i], { gain: (k % 3 === 0 ? 0.21 : 0.145) * (1 + rnd() * 0.08), pan: -0.35 + (i % 2) * 0.12 }));
    if (!quiet && bar % 2) marimba(tape, at + swing(13), chord[2], { gain: 0.09, pan: -0.3 });

    bass(tape, at, chord[0], 1.2, 0.36);
    if (!quiet) bass(tape, at + swing(6), chord[0], 0.7, 0.24);
    bass(tape, at + swing(10), bar % 2 ? chord[0] + 12 : chord[0], 0.9, 0.26);
    if (bar % 2 === 0) pad(tape, at, BAR * 2, [chord[1], chord[2], chord[3]], part === 3 ? 0.04 : 0.027);

    // Hand drums
    if (!quiet) {
      drum.low(tape, at, 0.46);
      drum.low(tape, at + swing(10), 0.34);
      for (const [step, gain] of [[4, 0.17], [6, 0.13], [12, 0.18], [14, 0.12]]) drum.tone(tape, at + swing(step), gain * (1 + rnd() * 0.1), 0.28, step === 14 ? 1.12 : 1);
      if (bar % 2) drum.slap(tape, at + swing(15), 0.18);
      if (bar % 8 === 7) [8, 10, 11, 12, 13, 14, 15].forEach((step, k) => drum.tone(tape, at + swing(step), 0.09 + k * 0.016, 0.1 + k * 0.05, 1 + k * 0.05));
    } else {
      drum.low(tape, at, 0.34);
      drum.tone(tape, at + swing(11), 0.09, 0.3, 0.94);
    }
    for (let step = 0; step < 16; step += quiet ? 4 : 2) drum.shaker(tape, at + swing(step), step % 4 === 0 ? 0.1 : 0.16);
    if (part === 2 || (part === 3 && !quiet)) for (const step of [3, 6, 12]) drum.block(tape, at + swing(step), 0.055, 0.55, step === 6 ? 1.19 : 1);

    // Voices
    const i = bar % 8;
    if (part === 0 || (part === 2 && i % 4 > 1)) {
      TUNE[i].split(' ').forEach((n, step) => {
        if (n === '.') return;
        kalimba(tape, at + swing(step * 2), midi(n), { gain: step === 0 ? 0.25 : 0.2 });
        if (part === 2) marimba(tape, at + swing(step * 2), midi(n) - 12, { gain: 0.07, pan: 0.3 });
      });
    }
    if (part === 1) {
      longNotes(SONG[i], at, (t, m, s) => flute(tape, t, s * 0.94, m));
      [2, 7, 10, 15].forEach((step, k) => kalimba(tape, at + swing(step), chord[2 + (k % 3)] + 12, { gain: 0.075, pan: 0.45 }));
    }
    if (part === 2 && i % 4 < 2) {
      TUNE[i].split(' ').forEach((n, step, all) => {
        if (n === '.') return;
        const next = all.slice(step + 1).findIndex((v) => v !== '.');
        flute(tape, at + swing(step * 2), EIGHTH * (next < 0 ? all.length - step : next + 1) * 0.86, midi(n), { gain: 0.15 });
      });
    }
    if (part === 3) longNotes(CALL[i], at, (t, m, s) => flute(tape, t, s * 0.92, m, { gain: quiet ? 0.13 : 0.15, wet: 0.85 }));
  });

  // The forest itself
  for (let i = 0; i < 26; i++) wild.bird(tape, (i + 0.5 + rnd() * 0.4) * (LOOP_SECONDS / 26), { pitch: 3300 + rnd() * 900, notes: 2 + Math.floor((rnd() + 1) * 1.9), pan: i % 2 ? 0.8 : -0.8, gain: 0.03 + 0.016 * (rnd() + 1) });
  for (const at of [9.4, 31.1, 58.6, 63.2]) wild.cuckoo(tape, at, at > 40 ? 0.7 : -0.7);
  for (const at of [16.3, 42.8, 60.4, 70.1]) wild.frog(tape, at, at > 45 ? -0.6 : 0.6);
  tape.save(path.join(OUT, 'rung-xanh.mp3'), { kbps: 88, loudness: -17 });
}

function drums() {
  const tape = new Tape();
  for (let bar = 0; bar < BARS; bar++) {
    const at = bar * BAR;
    for (const [step, gain] of [[0, 0.9], [6, 0.55], [8, 0.75], [14, 0.6]]) drum.big(tape, at + swing(step), gain * (1 + rnd() * 0.05));
    for (let step = 0; step < 16; step++) drum.tone(tape, at + swing(step), (step % 4 === 0 ? 0.2 : step % 4 === 3 ? 0.15 : 0.085) * (1 + rnd() * 0.14), step % 2 ? 0.35 : -0.35, 0.8 + (step % 3) * 0.06);
    for (let step = 1; step < 16; step += 2) drum.shaker(tape, at + swing(step), 0.3, 0.4);
    if (bar % 4 === 3) [10, 11, 12, 13, 14, 15].forEach((step, k) => drum.big(tape, at + swing(step), 0.3 + k * 0.07));
    // A low hum under it all
    let phase = 0;
    tape.add(at, BAR, (t) => {
      phase += (TAU * 73.42) / RATE;
      return Math.sin((Math.PI * t) / BAR) ** 0.6 * (Math.sin(phase) + 0.4 * Math.sin(phase * 1.5) + 0.2 * Math.sin(phase * 2));
    }, { gain: 0.1, wet: 0.3 });
  }
  tape.save(path.join(OUT, 'trong-don.mp3'), { channels: 1, kbps: 48, loudness: -20 });
}

const OUT = path.resolve(import.meta.dirname, '../src/assets/jungle');
const want = process.argv[2];
if (want !== 'drums') forest();
if (want !== 'forest') drums();
