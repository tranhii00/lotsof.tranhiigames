// Composes and renders the music of Hẻm Lắm Bẫy: node scripts/make-alley-music.mjs   (needs ffmpeg)
//   src/assets/alley/hem-khuya.mp3  sneaking through the alley at night: 64 s that repeat, E minor pentatonic, 120 beats per minute, with a swing
//   src/assets/alley/chay-hem.mp3   the same length: drums, a running bass and a cheeky tune, faded in while everybody runs
// Same instruments as the music of the page (make-music.mjs), every note is computed here.
import fs from 'node:fs';
import path from 'node:path';
import { TAU, Tape, bass, drum, hz, pad, sao, shaker, tranh, trung, wood } from './make-music.mjs';

const BEAT = 0.5;
const BAR = 4 * BEAT;
const BARS = 32;
export const SECONDS = BARS * BAR;

const CHORD = {
  Em: { low: 40, tones: [55, 59, 64], run: [52, 55, 59, 62, 64, 67, 71] },
  G: { low: 43, tones: [55, 59, 62], run: [55, 59, 62, 64, 67, 71, 74] },
  Am: { low: 45, tones: [57, 60, 64], run: [52, 57, 60, 64, 67, 69, 72] },
  C: { low: 48, tones: [55, 60, 64], run: [55, 60, 64, 67, 69, 72, 76] },
  D: { low: 38, tones: [57, 62, 66], run: [50, 57, 62, 64, 66, 69, 74] },
  B: { low: 47, tones: [54, 59, 63], run: [54, 59, 63, 66, 69, 71, 75] },
};
const WAY = [
  'Em', 'Em', 'G', 'D', 'Em', 'Em', 'C', 'B',
  'Em', 'Em', 'G', 'D', 'Am', 'C', 'B', 'Em',
  'Am', 'Am', 'Em', 'Em', 'C', 'D', 'G', 'B',
  'Em', 'G', 'Am', 'C', 'Em', 'D', 'B', 'Em',
];

// [bar, eighth, pitch, eighths it lasts]: short questions, somebody looking round the corner
const FLUTE = [
  [8, 0, 76, 1], [8, 2, 74, 1], [8, 3, 71, 2], [8, 6, 74, 1], [9, 0, 76, 3], [9, 4, 79, 2],
  [10, 0, 79, 1], [10, 2, 78, 1], [10, 3, 74, 2], [10, 6, 71, 1], [11, 0, 69, 4],
  [12, 0, 72, 1], [12, 2, 76, 1], [12, 3, 81, 3], [13, 0, 79, 1], [13, 2, 76, 1], [13, 3, 72, 3],
  [14, 0, 71, 1], [14, 2, 75, 1], [14, 3, 78, 2], [14, 6, 81, 1], [15, 0, 79, 1], [15, 1, 78, 1], [15, 2, 76, 4],
  [24, 0, 83, 2], [24, 3, 79, 1], [24, 4, 76, 2], [25, 0, 79, 1], [25, 2, 81, 1], [25, 3, 83, 3],
  [26, 0, 84, 2], [26, 3, 81, 1], [26, 4, 76, 2], [27, 0, 79, 1], [27, 2, 76, 1], [27, 3, 72, 3],
  [28, 0, 71, 1], [28, 2, 74, 1], [28, 3, 76, 2], [28, 6, 79, 1], [29, 0, 78, 3], [29, 4, 74, 2],
  [30, 0, 75, 1], [30, 2, 78, 1], [30, 3, 81, 1], [30, 4, 83, 2], [31, 0, 76, 5],
];
// The zither thinks about where to put the thing
const ZITHER = [
  [16, 0, 69], [16, 3, 72], [16, 4, 76], [17, 1, 74], [17, 3, 72], [17, 4, 69], [18, 0, 71], [18, 3, 74], [18, 4, 79], [19, 1, 78], [19, 3, 76], [19, 4, 71],
  [20, 0, 72], [20, 3, 76], [20, 4, 79], [21, 0, 78], [21, 3, 74], [21, 4, 69], [22, 0, 71], [22, 2, 74], [22, 4, 79], [22, 6, 83], [23, 0, 81], [23, 2, 78], [23, 4, 75], [23, 6, 71],
];
// The tune of the run, two bars at a time, moved along with the chord
const DASH = [[0, 4], [1, 5], [2, 6], [4, 5], [5, 4], [6, 3], [8, 4], [10, 5], [11, 4], [12, 3], [14, 2], [15, 3]];

const when = (bar, n) => bar * BAR + n * (BEAT / 2) + (n % 2 ? 0.045 : 0); // A lazy swing

/** Pizzicato: a string touched for a moment, the sound of tiptoeing. */
function pluck(tape, at, midi, vel, pan) {
  const f = hz(midi);
  tape.add(at, 0.3, (t) => (Math.sin(TAU * f * t) + 0.45 * Math.sin(TAU * f * 2 * t) * Math.exp(-t * 18) + 0.2 * Math.sin(TAU * f * 3 * t) * Math.exp(-t * 34)) * Math.exp(-t * 15) * Math.min(1, t * 700), { gain: 0.3 * vel, pan, wet: 0.3 });
}

/** A cat somewhere on the roof. */
function cat(tape, at, pan) {
  let phase = 0;
  tape.add(at, 0.55, (t) => {
    const f = 620 + 260 * Math.sin((Math.PI * t) / 0.55);
    phase += (TAU * f) / 32000;
    return Math.sin((Math.PI * t) / 0.55) ** 1.5 * (Math.sin(phase) + 0.5 * Math.sin(phase * 2) + 0.25 * Math.sin(phase * 3));
  }, { gain: 0.022, pan, wet: 0.9 });
}

function stroll(tape) {
  WAY.forEach((name, bar) => {
    const chord = CHORD[name];
    const part = Math.floor(bar / 8);
    pad(tape, when(bar, 0), chord.tones, BAR, part === 2 ? 1.35 : 0.9);
    // Tiptoe: low, high, low, a little run
    pluck(tape, when(bar, 0), chord.low + 12, 0.95, -0.1);
    pluck(tape, when(bar, 2), chord.run[2], 0.55, 0.3);
    pluck(tape, when(bar, 4), chord.low + (bar % 2 ? 19 : 12), 0.8, -0.1);
    pluck(tape, when(bar, 6), chord.run[3], 0.55, 0.3);
    if (bar % 4 === 3) [5, 6, 7].forEach((n, i) => pluck(tape, when(bar, n), chord.run[4 - i], 0.5 + i * 0.1, 0.45));
    if (part === 0 || part === 3) {
      const steps = bar % 2 ? [1, 3, 4, 7] : [0, 3, 5, 6];
      steps.forEach((n, i) => trung(tape, when(bar, n), chord.run[(i * 2 + bar) % 5 + 1], n ? 0.38 : 0.55, i % 2 ? 0.5 : -0.5));
    }
    wood(tape, when(bar, 2), 0.42, 1240, -0.45);
    wood(tape, when(bar, 6), 0.5, 930, 0.45);
    if (bar % 2) wood(tape, when(bar, 7), 0.26, 1240, -0.45);
    for (let n = 1; n < 8; n += 2) shaker(tape, when(bar, n), 0.5);
    if (part) drum(tape, when(bar, 0), 0.38, 60);
  });
  for (const [bar, n, midi, len] of FLUTE) sao(tape, when(bar, n), midi, len * (BEAT / 2) * 0.8, 0.85);
  for (const [bar, n, midi] of ZITHER) tranh(tape, when(bar, n), midi, 0.66, 0.05, 1.7);
  cat(tape, when(7, 4), -0.8);
  cat(tape, when(23, 5), 0.8);
}

function dash(tape) {
  WAY.forEach((name, bar) => {
    const chord = CHORD[name];
    const low = chord.low > 44 ? chord.low - 12 : chord.low;
    for (let n = 0; n < 8; n++) bass(tape, when(bar, n), low + (n % 4 === 3 ? 19 : n % 2 ? 12 : 12 + (n === 4 ? 7 : 0)), 0.24, n % 2 ? 0.55 : 0.85);
    for (const [n, v] of [[0, 1], [3, 0.55], [4, 0.95], [6, 0.5]]) drum(tape, when(bar, n), v * 0.85, n % 4 ? 78 : 56);
    for (const n of [2, 6]) wood(tape, when(bar, n), 0.95, 1480, 0.1);
    for (let n = 0; n < 16; n++) shaker(tape, bar * BAR + n * (BEAT / 4), n % 4 === 2 ? 1.2 : 0.55);
    if (bar % 8 === 7) for (let i = 0; i < 8; i++) drum(tape, bar * BAR + BEAT * 2 + i * (BEAT / 4), 0.35 + i * 0.08, 130 - i * 7);
    if (bar % 8 === 0) for (const p of [-0.6, 0.6]) shaker(tape, when(bar, 0), 2.4 + p);
    const half = bar % 2;
    for (const [n, k] of DASH) {
      if (Math.floor(n / 8) !== half) continue;
      trung(tape, when(bar, n % 8), chord.run[k] + 12, n % 4 ? 0.5 : 0.68, n % 2 ? 0.4 : -0.4);
    }
    if (bar >= 16) for (const n of [1, 3, 5, 7]) tranh(tape, when(bar, n), chord.run[(n + bar) % 4 + 2] + 12, 0.3, 0.55, 0.5);
  });
}

if (import.meta.main) {
  const dir = path.resolve(import.meta.dirname, '..', 'src', 'assets', 'alley');
  fs.mkdirSync(dir, { recursive: true });
  const which = process.argv[2]; // 'stroll' or 'dash' renders only that one
  if (which !== 'dash') {
    const calm = new Tape(SECONDS, true);
    stroll(calm);
    calm.save(path.join(dir, 'hem-khuya.mp3'), { peak: 0.9, lead: 0.5 });
  }
  if (which !== 'stroll') {
    const race = new Tape(SECONDS, true);
    dash(race);
    race.save(path.join(dir, 'chay-hem.mp3'), { peak: 0.68, lead: 0.5, rate: '64k' });
  }
}
