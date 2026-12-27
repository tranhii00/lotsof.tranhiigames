// Progress and choices of the single-player archery game, kept on this device only
import { FOES, MAPS, PERCHES, SPECIAL_IDS, STANCES } from '../../shared/archerData.js';
import { HEIGHTS, LEVELS } from './archerLevels';

const KEY = 'dtm_archer';

const FRESH = {
  stars: [],
  best: { wave: 0, points: 0 },
  loadout: { stance: 0, special: 'phao' },
  custom: { map: 0, perch: 'choi', height: 'thap', foe: 'lanh', foeStance: 0, foePerch: 'choi', foeHeight: 'thap', count: 1, wind: 0 },
};

const whole = (v, max) => (Number.isInteger(v) && v >= 0 ? Math.min(v, max) : 0);
const oneOf = (v, list, other) => (list.includes(v) ? v : other);

/** Whatever was stored, only sensible values come back. */
export function cleanArcher(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const c = r.custom || {};
  const heights = HEIGHTS.map((h) => h.id);
  const perches = Object.keys(PERCHES);
  return {
    stars: LEVELS.map((_, i) => whole(r.stars?.[i], 3)),
    best: { wave: whole(r.best?.wave, 9999), points: whole(r.best?.points, 1e9) },
    loadout: { stance: whole(r.loadout?.stance, STANCES.length - 1), special: oneOf(r.loadout?.special, SPECIAL_IDS, 'phao') },
    custom: {
      map: whole(c.map, MAPS.length - 1),
      perch: oneOf(c.perch, perches, FRESH.custom.perch),
      height: oneOf(c.height, heights, 'thap'),
      foe: oneOf(c.foe, Object.keys(FOES), 'lanh'),
      foeStance: whole(c.foeStance, STANCES.length - 1),
      foePerch: oneOf(c.foePerch, perches, FRESH.custom.foePerch),
      foeHeight: oneOf(c.foeHeight, heights, 'thap'),
      count: oneOf(c.count, [1, 2, 3], 1),
      wind: oneOf(c.wind, [-2, 0, 2], 0),
    },
  };
}

export function loadArcher() {
  try {
    return cleanArcher(JSON.parse(localStorage.getItem(KEY)));
  } catch {
    return cleanArcher(null);
  }
}

export function saveArcher(data) {
  try {
    localStorage.setItem(KEY, JSON.stringify(data));
  } catch {
    // Private mode or blocked storage: the game still works, it just won't remember
  }
}
