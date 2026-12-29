import { HOUSES } from '../../shared/movingHouses.js';

const KEY = 'chuyen_nha';

/** Best stars for every house, played alone on this device. */
export function loadMoving() {
  let raw = null;
  try {
    raw = JSON.parse(localStorage.getItem(KEY));
  } catch {
    // Blocked or broken storage
  }
  const stars = HOUSES.map((_, i) => {
    const n = raw?.stars?.[i];
    return Number.isInteger(n) ? Math.max(0, Math.min(3, n)) : 0;
  });
  return { stars };
}

export function saveMoving(score) {
  try {
    localStorage.setItem(KEY, JSON.stringify(score));
  } catch {
    // ignore
  }
}

/** Two in a row are open beyond the last house done, so nobody is stuck at one of them. */
export const isHouseOpen = (stars, i) => i === 0 || stars[i] > 0 || stars[i - 1] > 0 || (i > 1 && stars[i - 2] > 0);
