// The running 2048 game and the best score, kept on this device only
import { deserialize, serialize } from './rules2048';

const GAME_KEY = 'dtm_2048';
const BEST_KEY = 'dtm_2048_best';

export function loadGame() {
  try {
    return deserialize(JSON.parse(localStorage.getItem(GAME_KEY)));
  } catch {
    return null;
  }
}

export function loadBest() {
  try {
    const best = Number(localStorage.getItem(BEST_KEY));
    return Number.isInteger(best) && best > 0 ? best : 0;
  } catch {
    return 0;
  }
}

/** Saves the game and returns the best score, which another tab may have raised meanwhile. */
export function saveGame(state, knownBest = 0) {
  const best = Math.max(knownBest, state.score, loadBest());
  try {
    localStorage.setItem(GAME_KEY, JSON.stringify(serialize(state)));
    localStorage.setItem(BEST_KEY, String(best));
  } catch {
    // Private mode or blocked storage: the game still works, it just won't remember
  }
  return best;
}
