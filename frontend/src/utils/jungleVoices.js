// Every sound of Cờ Thú, computed sample by sample: the voices of the animals, wood, water, claws.
// Pure functions (rate -> Float32Array), so a script can look at them without a browser.
import { CAT, DOG, ELEPHANT, LEOPARD, LION, RAT, TIGER, WOLF } from '../../shared/jungleRules.js';

const TAU = Math.PI * 2;
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const decay = (t, s) => (t < 0 ? 0 : Math.exp(-t / s));

/** Straight lines between points [[time, value], ...]. */
const along = (points) => (t) => {
  for (let i = 1; i < points.length; i++) {
    const [t0, v0] = points[i - 1];
    const [t1, v1] = points[i];
    if (t <= t1) return v0 + (v1 - v0) * clamp((t - t0) / (t1 - t0));
  }
  return points.at(-1)[1];
};

function noiseOf(seed) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s / 2147483647) * 2 - 1;
  };
}

/** A resonance whose pitch may move: (sample, frequency) -> sample. */
function resonance(rate, q) {
  let low = 0;
  let bandOut = 0;
  return (x, freq) => {
    const f = 2 * Math.sin((Math.PI * clamp(freq, 20, rate / 6.5)) / rate);
    low += f * bandOut;
    bandOut += f * (x - low - bandOut / q);
    return bandOut / q;
  };
}

/** seconds long, fn(t) -> value; brought to the same loudness, with soft edges. */
function render(rate, seconds, level, fn) {
  const n = Math.round(seconds * rate);
  const out = new Float32Array(n);
  let top = 1e-6;
  for (let i = 0; i < n; i++) {
    out[i] = fn(i / rate);
    top = Math.max(top, Math.abs(out[i]));
  }
  const edge = rate * 0.012;
  for (let i = 0; i < n; i++) out[i] *= (level / top) * Math.min(1, (n - i) / edge);
  return out;
}

/**
 * A throat: a buzzing source (pitch) with breath in it, growling at `growl` times a second, shaped by the mouth.
 * pitch, loud and each of the formants are functions of time.
 */
function throat(rate, seconds, level, { pitch, loud, mouth, breath = 0.2, growl = 0, depth = 0, rough = 0, bright = 0.5, drive = 1, dark = 12000, seed = 5 }) {
  const noise = noiseOf(seed);
  const formants = mouth.map(([, , q = 7]) => resonance(rate, q));
  const muffle = 1 - Math.exp((-TAU * dark) / rate); // Large animals sound dark
  let dull = 0;
  let duller = 0;
  let phase = 0;
  let wobble = 0;
  let beat = 0;
  return render(rate, seconds, level, (t) => {
    wobble += (noise() - wobble) * 0.004;
    phase = (phase + (pitch(t) * (1 + wobble * rough * 9)) / rate) % 1;
    // A falling ramp, rounder when the voice is dull
    const buzz = (1 - 2 * phase) * bright + Math.sin(TAU * phase) * (1 - bright);
    beat = (beat + (growl * (1 + wobble * 3)) / rate) % 1;
    const purr = growl ? 1 - depth * (0.5 - 0.5 * Math.cos(TAU * beat)) : 1;
    const air = noise();
    const source = (buzz * (1 - breath) + air * breath) * purr;
    let v = 0;
    mouth.forEach(([freq, gain], i) => {
      v += formants[i](source, freq(t)) * gain;
    });
    dull += (Math.tanh(v * drive) - dull) * muffle;
    duller += (dull - duller) * muffle;
    return duller * loud(t);
  });
}

const VOICES = {
  // Three quick squeaks
  [RAT]: (rate) => {
    const calls = [[0, 0.075, 2700, 3500], [0.12, 0.06, 3000, 3700], [0.215, 0.11, 3300, 2500]];
    let phase = 0;
    return render(rate, 0.36, 0.42, (t) => {
      const call = calls.find(([from, len]) => t >= from && t < from + len);
      if (!call) return 0;
      const p = (t - call[0]) / call[1];
      phase += (TAU * (call[2] + (call[3] - call[2]) * p + 90 * Math.sin(TAU * 55 * t))) / rate;
      return Math.sin(Math.PI * p) ** 0.6 * (Math.sin(phase) + 0.3 * Math.sin(phase * 2) + 0.1 * Math.sin(phase * 3));
    });
  },
  // Me-ow
  [CAT]: (rate) => throat(rate, 0.72, 0.62, {
    pitch: (t) => along([[0, 430], [0.16, 660], [0.34, 700], [0.7, 390]])(t) * (1 + 0.012 * Math.sin(TAU * 6.5 * t)),
    loud: along([[0, 0], [0.05, 0.75], [0.2, 1], [0.45, 0.7], [0.72, 0]]),
    mouth: [[along([[0, 380], [0.2, 950], [0.4, 860], [0.72, 420]]), 1, 6], [along([[0, 2300], [0.2, 1900], [0.45, 1350], [0.72, 850]]), 0.75, 9], [() => 3300, 0.22, 8]],
    breath: 0.05, bright: 0.75, rough: 0.05,
  }),
  // A long howl
  [WOLF]: (rate) => throat(rate, 1.45, 0.6, {
    pitch: (t) => along([[0, 250], [0.24, 455], [0.5, 520], [1, 505], [1.45, 330]])(t) * (1 + 0.012 * Math.sin(TAU * 5.4 * t)),
    loud: along([[0, 0], [0.16, 0.6], [0.45, 1], [1, 0.85], [1.45, 0]]),
    mouth: [[along([[0, 350], [0.4, 620], [1.45, 420]]), 1, 4], [() => 1080, 0.3, 7], [() => 2500, 0.05, 6]],
    breath: 0.07, bright: 0.28, rough: 0.05,
  }),
  // Woof, woof
  [DOG]: (rate) => {
    const hits = (t) => (t < 0.24 ? t : t - 0.24);
    return throat(rate, 0.5, 0.78, {
      pitch: (t) => (t < 0.24 ? 255 : 285) + 190 * decay(hits(t), 0.045),
      loud: (t) => Math.min(1, hits(t) / 0.008) * (hits(t) < 0.05 ? 1 : decay(hits(t) - 0.05, 0.045)),
      mouth: [[(t) => 520 + 420 * decay(hits(t), 0.07), 1, 4], [(t) => 1150 + 300 * decay(hits(t), 0.07), 0.7, 5], [() => 2500, 0.16, 5]],
      breath: 0.32, bright: 0.85, growl: 62, depth: 0.3, rough: 0.1, drive: 1.6,
    });
  },
  // A rasping saw, out and in
  [LEOPARD]: (rate) => throat(rate, 0.92, 0.66, {
    pitch: () => 92,
    loud: (t) => Math.max(0, Math.sin((Math.PI * (t % 0.31)) / 0.25)) * (t % 0.31 < 0.25 ? 1 : 0) * [1, 0.72, 0.9][Math.min(2, Math.floor(t / 0.31))],
    mouth: [[(t) => (Math.floor(t / 0.31) % 2 ? 560 : 780), 1, 3.5], [(t) => (Math.floor(t / 0.31) % 2 ? 1250 : 1650), 0.7, 4], [() => 2900, 0.16, 4]],
    dark: 2600, breath: 0.55, growl: 36, depth: 0.9, bright: 0.9, rough: 0.2, drive: 1.5,
  }),
  // Short and sharp
  [TIGER]: (rate) => throat(rate, 1.05, 0.86, {
    pitch: along([[0, 96], [0.2, 158], [0.5, 140], [1.05, 78]]),
    loud: along([[0, 0], [0.06, 0.45], [0.2, 1], [0.55, 0.85], [1.05, 0]]),
    mouth: [[along([[0, 300], [0.22, 690], [0.6, 600], [1.05, 310]]), 1, 3.2], [along([[0, 850], [0.22, 1350], [1.05, 800]]), 0.7, 4], [() => 2500, 0.2, 4]],
    dark: 1500, breath: 0.3, growl: 39, depth: 0.74, bright: 0.95, rough: 0.32, drive: 2, seed: 11,
  }),
  // Deep, long, and it rolls away
  [LION]: (rate) => throat(rate, 1.6, 0.95, {
    pitch: along([[0, 70], [0.3, 118], [0.75, 106], [1.6, 56]]),
    loud: along([[0, 0], [0.09, 0.4], [0.32, 1], [0.8, 0.85], [1.6, 0]]),
    mouth: [[along([[0, 230], [0.34, 540], [0.9, 450], [1.6, 230]]), 1, 3], [along([[0, 640], [0.34, 1080], [1.6, 600]]), 0.75, 3.6], [() => 2100, 0.17, 4]],
    dark: 950, breath: 0.27, growl: 27, depth: 0.82, bright: 0.95, rough: 0.4, drive: 2.2, seed: 23,
  }),
  // The trumpet
  [ELEPHANT]: (rate) => throat(rate, 1.15, 0.7, {
    pitch: (t) => along([[0, 330], [0.12, 560], [0.42, 760], [0.75, 720], [1.15, 380]])(t) * (1 + 0.03 * Math.sin(TAU * 23 * t)),
    loud: along([[0, 0], [0.05, 0.8], [0.4, 1], [0.8, 0.85], [1.15, 0]]),
    mouth: [[() => 900, 1, 3], [() => 1750, 0.9, 4], [() => 2850, 0.5, 5]],
    dark: 3600, breath: 0.1, growl: 23, depth: 0.32, bright: 1, rough: 0.16, drive: 2.4, seed: 31,
  }),
};

export const voiceOf = (rank, rate) => VOICES[rank](rate);

const bell = (t, f, long) => Math.sin(TAU * f * t + 0.5 * Math.sin(TAU * f * 2 * t) * decay(t, 0.16)) * decay(t, long) + 0.14 * Math.sin(TAU * f * 5.43 * t) * decay(t, 0.08);
const bar = (t, f) => (t < 0 ? 0 : Math.sin(TAU * f * t) * decay(t, 0.34) + 0.28 * Math.sin(TAU * f * 3.98 * t) * decay(t, 0.06) + 0.07 * Math.sin(TAU * f * 9.6 * t) * decay(t, 0.02));

const thump = (rate, from, to, long) => {
  let phase = 0;
  return (t) => {
    if (t < 0) return 0;
    phase += (TAU * (to + (from - to) * decay(t, 0.03))) / rate;
    return Math.sin(phase) * decay(t, long);
  };
};

const EFFECTS = {
  /** A piece is taken up. */
  lift: (rate) => render(rate, 0.09, 0.26, (t) => Math.min(1, t / 0.001) * (Math.sin(TAU * 760 * t) * decay(t, 0.014) + 0.5 * Math.sin(TAU * 1240 * t) * decay(t, 0.009))),
  /** Wood on wood. */
  step: (rate) => {
    const noise = noiseOf(3);
    const low = thump(rate, 210, 118, 0.045);
    const knock = resonance(rate, 5);
    return render(rate, 0.2, 0.6, (t) => 0.9 * low(t) + 1.6 * knock(noise() * decay(t, 0.006), 780) + 0.4 * Math.sin(TAU * 505 * t) * decay(t, 0.024) + 0.2 * Math.sin(TAU * 1210 * t) * decay(t, 0.011));
  },
  /** The elephant puts its foot down. */
  stomp: (rate) => {
    const noise = noiseOf(9);
    const low = thump(rate, 130, 46, 0.17);
    const earth = resonance(rate, 1.4);
    return render(rate, 0.5, 0.9, (t) => low(t) + 0.8 * earth(noise() * decay(t, 0.05), 240));
  },
  /** Air rushing past during a leap. */
  whoosh: (rate) => {
    const noise = noiseOf(17);
    const air = resonance(rate, 2.2);
    return render(rate, 0.62, 0.4, (t) => air(noise(), 380 + 1500 * Math.sin((Math.PI * t) / 0.62)) * Math.sin((Math.PI * t) / 0.62) ** 1.4);
  },
  land: (rate) => {
    const noise = noiseOf(21);
    const low = thump(rate, 170, 52, 0.12);
    const grass = resonance(rate, 1.2);
    return render(rate, 0.42, 0.85, (t) => low(t) + 0.9 * grass(noise() * decay(t, 0.045), 900));
  },
  splash: (rate) => {
    const noise = noiseOf(33);
    const body = resonance(rate, 1.1);
    const high = resonance(rate, 1.6);
    const drops = [[0.1, 900], [0.17, 1300], [0.25, 760], [0.33, 1500], [0.41, 1050]];
    return render(rate, 0.62, 0.5, (t) => {
      const n = noise();
      let v = body(n * decay(t, 0.09), 900 - 400 * clamp(t / 0.3)) + 0.7 * high(n * decay(t - 0.03, 0.12), 3600);
      for (const [at, f] of drops) if (t > at) v += 0.16 * Math.sin(TAU * (f + 2600 * (t - at)) * (t - at)) * decay(t - at, 0.022);
      return v;
    });
  },
  /** Claws, then the blow. */
  bite: (rate) => {
    const noise = noiseOf(41);
    const claw = resonance(rate, 2.6);
    const crunch = resonance(rate, 1.6);
    const low = thump(rate, 260, 62, 0.1);
    return render(rate, 0.42, 0.95, (t) => {
      const n = noise();
      let v = 0.9 * low(t - 0.05) + 3 * crunch(n * decay(t - 0.05, 0.035), 620);
      for (const at of [0, 0.022, 0.044]) if (t >= at) v += 1.5 * claw(n * decay(t - at, 0.018), Math.max(900, 3800 - 30000 * (t - at)));
      return v;
    });
  },
  /** Bamboo snaps shut. */
  trap: (rate) => {
    const noise = noiseOf(51);
    const snap = resonance(rate, 6);
    return render(rate, 0.46, 0.55, (t) => {
      let v = 1.4 * snap(noise() * (decay(t, 0.008) + 0.8 * decay(t - 0.07, 0.008)), 1500);
      for (const [at, f] of [[0, 620], [0.07, 540], [0.15, 700], [0.21, 590]]) if (t >= at) v += 0.4 * Math.sin(TAU * f * (t - at)) * decay(t - at, 0.03);
      return v;
    });
  },
  /** It is your turn. */
  turn: (rate) => render(rate, 0.8, 0.3, (t) => bell(t, 783.99, 0.3) + (t > 0.1 ? 0.9 * bell(t - 0.1, 1174.66, 0.34) : 0)),
  no: (rate) => render(rate, 0.24, 0.36, (t) => bar(t, 196) * decay(t, 0.09) + (t > 0.09 ? bar(t - 0.09, 174.6) * decay(t - 0.09, 0.09) : 0)),
  win: (rate) => {
    const noise = noiseOf(61);
    const drums = [0, 0.15, 0.3, 0.45, 0.6].map((at) => [at, thump(rate, 180, 70, 0.12)]);
    const tune = [[0, 392], [0.15, 493.9], [0.3, 587.3], [0.45, 784], [0.6, 987.8], [0.6, 587.3], [0.6, 392], [0.84, 880], [0.99, 1174.7], [0.99, 987.8], [0.99, 784]];
    const seeds = resonance(rate, 1.2);
    return render(rate, 2.4, 0.72, (t) => {
      let v = 0.22 * seeds(noise() * (decay(t - 0.6, 0.12) + decay(t - 0.99, 0.3)), 5200);
      for (const [at, f] of tune) if (t >= at) v += 0.5 * bar(t - at, f) + 0.34 * bell(t - at, f, 0.6);
      for (const [at, hit] of drums) v += 0.5 * hit(t - at);
      return v;
    });
  },
  lose: (rate) => {
    const tune = [[0, 440], [0.22, 392], [0.44, 329.6], [0.72, 293.7], [0.72, 220]];
    return render(rate, 1.9, 0.5, (t) => tune.reduce((v, [at, f]) => (t >= at ? v + 0.6 * bar(t - at, f) + 0.4 * bell(t - at, f, 0.5) : v), 0));
  },
};

export const EFFECT_NAMES = Object.keys(EFFECTS);
export const effectOf = (name, rate) => EFFECTS[name](rate);
