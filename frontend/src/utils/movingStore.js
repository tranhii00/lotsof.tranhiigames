import { GOALS_PER_HOUSE } from '../../shared/movingGoals.js';
import { HOUSES } from '../../shared/movingHouses.js';

const KEY = 'chuyen_nha';

/** Best stars for every house and the secret goals found, played alone on this device. goals: one after another, two for each house. */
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
  const goals = Array.from({ length: HOUSES.length * GOALS_PER_HOUSE }, (_, i) => raw?.goals?.[i] === true);
  return { stars, goals };
}

export const goalsOf = (goals, house) => goals.slice(house * GOALS_PER_HOUSE, (house + 1) * GOALS_PER_HOUSE);

export function saveMoving(score) {
  try {
    localStorage.setItem(KEY, JSON.stringify(score));
  } catch {
    // ignore
  }
}

/** Two in a row are open beyond the last house done, so nobody is stuck at one of them. */
export const isHouseOpen = (stars, i) => i === 0 || stars[i] > 0 || stars[i - 1] > 0 || (i > 1 && stars[i - 2] > 0);
