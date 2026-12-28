// Composes and renders the music of Cờ Chặn Tường: node scripts/make-wall-music.mjs   (needs ffmpeg)
//   src/assets/walls/ho-sen.mp3   the lotus pond at night: 80 s that repeat, A minor pentatonic, 96 beats per minute
//   src/assets/walls/sat-dich.mp3 the same length: drums and a hurried bamboo figure, faded in when somebody is close to the goal
// Same instruments as the music of the page (make-music.mjs), every note is computed here.
import fs from 'node:fs';
import path from 'node:path';
import { TAU, Tape, bass, drum, hz, pad, rnd, sao, shaker, tranh, trung, wood } from './make-music.mjs';

const BEAT = 0.625;
const BAR = 4 * BEAT;
const BARS = 32;
export const SECONDS = BARS * BAR;

const CHORD = {
  Am: { low: 45, tones: [57, 60, 64], run: [57, 64, 69, 72, 76] },
  F: { low: 41, tones: [57, 60, 65], run: [57, 60, 65, 69, 72] },
  C: { low: 48, tones: [55, 60, 64], run: [55, 60, 64, 67, 72] },
  G: { low: 43, tones: [55, 59, 62], run: [55, 62, 67, 69, 74] },
  Dm: { low: 50, tones: [57, 62, 65], run: [57, 62, 65, 69, 74] },
  Em: { low: 40, tones: [55, 59, 64], run: [55, 59, 64, 67, 71] },
};
const WAY = [
  'Am', 'F', 'C', 'G', 'Am', 'F', 'Dm', 'Em',
  'Am', 'F', 'C', 'G', 'Dm', 'Am', 'F', 'G',
  'F', 'G', 'Am', 'C', 'F', 'G', 'Dm', 'Em',
  'Am', 'F', 'C', 'G', 'Dm', 'F', 'G', 'Am',
];

// [bar, eighth, pitch, eighths it lasts]
const FLUTE = [
  [8, 0, 76, 3], [8, 3, 79, 1], [8, 4, 81, 4], [9, 0, 79, 2], [9, 2, 76, 2], [9, 4, 72, 4],
  [10, 0, 74, 3], [10, 3, 76, 1], [10, 4, 79, 3], [10, 7, 76, 1], [11, 0, 74, 6],
  [12, 0, 74, 2], [12, 2, 77, 2], [12, 4, 81, 4], [13, 0, 79, 2], [13, 2, 76, 2], [13, 4, 72, 3], [13, 7, 74, 1],
  [14, 0, 76, 3], [14, 3, 74, 1], [14, 4, 72, 2], [14, 6, 69, 2], [15, 0, 71, 6],
  [24, 0, 81, 3], [24, 3, 84, 1], [24, 4, 81, 2], [24, 6, 79, 2], [25, 0, 76, 5], [25, 6, 74, 1], [25, 7, 76, 1],
  [26, 0, 79, 3], [26, 3, 81, 1], [26, 4, 79, 2], [26, 6, 76, 2], [27, 0, 74, 6],
  [28, 0, 77, 3], [28, 3, 79, 1], [28, 4, 81, 4], [29, 0, 84, 2], [29, 2, 81, 2], [29, 4, 79, 2], [29, 6, 76, 2],
  [30, 0, 74, 2], [30, 2, 76, 2], [30, 4, 79, 2], [30, 6, 71, 2], [31, 0, 69, 7],
];
// The zither leads the third part, like somebody thinking aloud
const ZITHER = [
  [16, 0, 72], [16, 3, 76], [16, 4, 77], [16, 6, 81], [17, 0, 79], [17, 3, 74], [17, 5, 71], [17, 6, 74],
  [18, 0, 76], [18, 2, 72], [18, 4, 69], [18, 7, 72], [19, 0, 76], [19, 3, 79], [19, 4, 84],
  [20, 0, 81], [20, 2, 77], [20, 4, 72], [20, 6, 77], [21, 0, 79], [21, 2, 74], [21, 4, 71], [21, 6, 67],
  [22, 0, 69], [22, 1, 74], [22, 2, 77], [22, 4, 81], [22, 7, 77], [23, 0, 76], [23, 2, 71], [23, 4, 67], [23, 6, 71],
];

const when = (bar, n) => bar * BAR + n * (BEAT / 2) + (n % 2 ? 0.024 : 0); // Leans back a little

/** A drop falling into the pond. */
function drop(tape, at, midi, pan) {
  const f = hz(midi);
  tape.add(at, 0.7, (t) => Math.sin(TAU * f * t * (1 + 0.35 * Math.exp(-t * 42))) * Math.exp(-t * 11) * Math.min(1, t * 400), { gain: 0.11, pan, wet: 0.9 });
}

function pond(tape) {
  WAY.forEach((name, bar) => {
    const chord = CHORD[name];
    const part = Math.floor(bar / 8);
    pad(tape, when(bar, 0), chord.tones, BAR, part === 2 ? 1.5 : 1.15);
    bass(tape, when(bar, 0), chord.low, 1.5, 0.95);
    if (part !== 2) bass(tape, when(bar, 5), chord.low + (bar % 2 ? 7 : 12), 0.7, 0.5);
    // The bamboo walks up and down the chord: one step, then another, like the pawns
    const steps = part === 2 ? [0, 4] : bar % 2 ? [0, 2, 3, 5, 6] : [0, 1, 3, 4, 6];
    steps.forEach((n, i) => trung(tape, when(bar, n), chord.run[(i * 2 + bar) % 5] + (part === 3 && i % 3 === 2 ? 12 : 0), n === 0 ? 0.62 : 0.42, i % 2 ? 0.42 : -0.42));
    if (part === 0) [[2, 3], [7, 4]].forEach(([n, k]) => tranh(tape, when(bar, n), chord.run[k] + (n === 7 && bar % 4 === 3 ? 12 : 0), 0.42, 0.25));
    if (part === 1 || part === 3) [1, 4, 6].forEach((n, i) => tranh(tape, when(bar, n), chord.run[(i + 1 + bar) % 5], 0.27, i % 2 ? 0.5 : -0.5));
    if (bar % 8 === 7) chord.run.concat(chord.run.map((m) => m + 12)).forEach((m, i) => tranh(tape, when(bar, 4) + i * 0.085, m, 0.26 + i * 0.025, -0.5 + i * 0.1));
    if (bar % 4 === 2) drop(tape, when(bar, 3) + 0.1, 96 - (bar % 3) * 3, bar % 8 === 2 ? -0.7 : 0.7);
    if (part !== 2 || bar % 2) wood(tape, when(bar, 6), 0.4, 900, 0.4);
    if (part) for (let n = 1; n < 8; n += 2) shaker(tape, when(bar, n), part === 2 ? 0.35 : 0.6);
    if (part === 1 || part === 3) {
      drum(tape, when(bar, 0), 0.4, 58);
      drum(tape, when(bar, 5), 0.24, 66);
      wood(tape, when(bar, 2), 0.35, 1240, -0.4);
    }
  });
  for (const [bar, n, midi, len] of FLUTE) sao(tape, when(bar, n), midi, len * (BEAT / 2) * 0.93, 0.92);
  for (const [bar, n, midi] of ZITHER) tranh(tape, when(bar, n), midi, 0.72, 0.05, 2.1);
  // Crickets, far away
  for (let i = 0; i < 26; i++) {
    const at = i * 3.07 + (rnd() + 1) * 0.8;
    const f = 4200 + rnd() * 260;
    tape.add(at, 0.42, (t) => Math.sin(TAU * f * t) * Math.max(0, Math.sin(TAU * 21 * t)) ** 3 * Math.sin((Math.PI * t) / 0.42), { gain: 0.011, pan: rnd() * 0.8, wet: 0.5 });
  }
}

function near(tape) {
  WAY.forEach((name, bar) => {
    const chord = CHORD[name];
    // A heart that beats faster, a clock of wood, and bamboo that runs
    for (const [n, v] of [[0, 1], [1, 0.45], [3, 0.6], [4, 0.95], [5, 0.4], [6, 0.55], [7, 0.62]]) drum(tape, when(bar, n), v * 0.78, n % 4 ? 74 : 56);
    if (bar % 4 === 3) [4, 4.5, 5, 5.5, 6, 6.5, 7, 7.5].forEach((n, i) => drum(tape, bar * BAR + n * (BEAT / 2), 0.3 + i * 0.07, 122 - i * 6));
    for (let n = 0; n < 16; n++) {
      const at = bar * BAR + n * (BEAT / 4);
      shaker(tape, at, n % 4 === 2 ? 1.25 : 0.6);
      if (n % 2 === 0) trung(tape, at, chord.run[[0, 2, 1, 3, 2, 4, 3, 1][n / 2]] + 12, n % 8 ? 0.26 : 0.4, n % 4 ? 0.55 : -0.55);
    }
    for (let n = 0; n < 8; n += 2) wood(tape, when(bar, n), n % 4 ? 0.62 : 0.85, n % 4 ? 1180 : 1560, 0.1);
    for (let n = 0; n < 8; n++) bass(tape, when(bar, n), chord.low - (n % 4 === 3 ? 0 : 12) + (chord.low < 45 ? 12 : 0), 0.26, n % 2 ? 0.42 : 0.68);
  });
}

if (import.meta.main) {
  const dir = path.resolve(import.meta.dirname, '..', 'src', 'assets', 'walls');
  fs.mkdirSync(dir, { recursive: true });
  const calm = new Tape(SECONDS, true);
  pond(calm);
  calm.save(path.join(dir, 'ho-sen.mp3'), { peak: 0.74, lead: 0.5 });
  const tense = new Tape(SECONDS, true);
  near(tense);
  tense.save(path.join(dir, 'sat-dich.mp3'), { peak: 0.6, lead: 0.5, rate: '64k' });
}
