// The single-player tracks of "Đèn Kéo Quân" and what this device remembers about them
import { SHAPES, SHOES } from '../../shared/tunnelRules.js';

const KEY = 'dtm_lantern';

/** shape, look: see SHAPES and LOOKS. slip: how often the computer runners decide badly; pace: their speed. */
export const TRACKS = [
  { name: 'Rằm tháng Tám', shape: 0, look: 0, sections: 8, hard: 0.02, slip: 0.9, pace: 0.860 },
  { name: 'Hồ Gươm', shape: 1, look: 1, sections: 9, hard: 0.07, slip: 0.85, pace: 0.871 },
  { name: 'Đầm sen', shape: 2, look: 2, sections: 10, hard: 0.12, slip: 0.8, pace: 0.883 },
  { name: 'Phố Hội', shape: 0, look: 3, sections: 11, hard: 0.16, slip: 0.72, pace: 0.894 },
  { name: 'Ngõ lồng đèn', shape: 1, look: 0, sections: 11, hard: 0.21, slip: 0.66, pace: 0.906 },
  { name: 'Cung Quảng', shape: 2, look: 3, sections: 12, hard: 0.26, slip: 0.6, pace: 0.917 },
  { name: 'Vịnh ngọc', shape: 0, look: 1, sections: 13, hard: 0.31, slip: 0.52, pace: 0.929 },
  { name: 'Mùa hoa đào', shape: 1, look: 2, sections: 13, hard: 0.36, slip: 0.46, pace: 0.941 },
  { name: 'Sông Ngân', shape: 2, look: 3, sections: 14, hard: 0.40, slip: 0.4, pace: 0.952 },
  { name: 'Chợ phiên', shape: 0, look: 0, sections: 14, hard: 0.45, slip: 0.32, pace: 0.964 },
  { name: 'Rồng cuộn', shape: 1, look: 1, sections: 15, hard: 0.50, slip: 0.24, pace: 0.975 },
  { name: 'Đêm hội trăng', shape: 2, look: 2, sections: 16, hard: 0.55, slip: 0.16, pace: 0.986 },
];

const whole = (v, max) => (Number.isInteger(v) && v >= 0 ? Math.min(v, max) : 0);

/** Whatever was stored, only sensible values come back. */
export function cleanLantern(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  return {
    stars: TRACKS.map((_, i) => whole(r.stars?.[i], 3)),
    times: TRACKS.map((_, i) => whole(r.times?.[i], 1e6)), // Best time in steps of 1/60 s
    far: SHAPES.map((_, i) => whole(r.far?.[i], 1e6)), // Longest endless run in metres
    shoe: whole(r.shoe, SHOES.length - 1),
    shape: whole(r.shape, SHAPES.length - 1),
  };
}

export function loadLantern() {
  try {
    return cleanLantern(JSON.parse(localStorage.getItem(KEY)));
  } catch {
    return cleanLantern(null);
  }
}

export function saveLantern(data) {
  try {
    localStorage.setItem(KEY, JSON.stringify(data));
  } catch {
    // Private mode or blocked storage: the game still works, it just won't remember
  }
}

/** 3725 steps -> "1:02,1" */
export function timeText(steps) {
  const tenths = Math.round(steps / 6);
  return `${Math.floor(tenths / 600)}:${String(Math.floor(tenths / 10) % 60).padStart(2, '0')},${tenths % 10}`;
}
