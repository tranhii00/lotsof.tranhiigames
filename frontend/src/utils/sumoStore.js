import { FLOORS } from '../../shared/sumoTower.js';

const KEY = 'sumo_thap';

/** Best stars for every floor of the tower on this device. */
export function loadSumo() {
  let raw = null;
  try {
    raw = JSON.parse(localStorage.getItem(KEY));
  } catch {
    // Blocked or broken storage
  }
  return {
    stars: FLOORS.map((_, i) => {
      const n = raw?.stars?.[i];
      return Number.isInteger(n) ? Math.max(0, Math.min(3, n)) : 0;
    }),
  };
}

export function saveSumo(score) {
  try {
    localStorage.setItem(KEY, JSON.stringify(score));
  } catch {
    // ignore
  }
}

/** Two in a row are open beyond the last floor done, so nobody is stuck at one of them. */
export const isFloorOpen = (stars, i) => i === 0 || stars[i] > 0 || stars[i - 1] > 0 || (i > 1 && stars[i - 2] > 0);
