// The progress this device keeps in localStorage, in the shape accounts use (shared/saves.js), and back again.
// Every game keeps its own key and its own format; only what is worth taking along is touched here. The running match,
// chosen shoes, volume and the like stay with the device.
import { cleanProgress, progressText } from '../../shared/saves.js';

const read = (key) => {
  try {
    const value = JSON.parse(localStorage.getItem(key));
    return value && typeof value === 'object' ? value : {};
  } catch {
    return {}; // Blocked or broken storage
  }
};
const readNumber = (key) => {
  try {
    return Number(localStorage.getItem(key));
  } catch {
    return 0;
  }
};

const STORES = {
  2048: {
    read: () => ({ best: readNumber('dtm_2048_best') }),
    write: (p) => p.best > 0 && localStorage.setItem('dtm_2048_best', String(p.best)),
  },
  kem: {
    read: () => ({ level: readNumber('kem_bang_level') }),
    write: (p) => p.level > 0 && localStorage.setItem('kem_bang_level', String(p.level)),
  },
  archers: {
    read: () => {
      const { stars, best } = read('dtm_archer');
      return { stars, wave: best?.wave, points: best?.points };
    },
    write: ({ stars, wave, points }) => put('dtm_archer', { stars, best: { wave, points } }),
  },
  lantern: { read: () => read('dtm_lantern'), write: (p) => put('dtm_lantern', p) },
  jungle: { read: () => read('cothu_thanh_tich'), write: (p) => put('cothu_thanh_tich', p) },
  walls: { read: () => read('chan_tuong'), write: (p) => put('chan_tuong', p) },
  sumo: { read: () => read('sumo_thap'), write: (p) => put('sumo_thap', p) },
  moving: { read: () => read('chuyen_nha'), write: (p) => put('chuyen_nha', p) },
};

/** Keeps whatever else the game stores under the same key. */
function put(key, fields) {
  localStorage.setItem(key, JSON.stringify({ ...read(key), ...fields }));
}

export const readProgress = () => cleanProgress(Object.fromEntries(Object.entries(STORES).map(([game, store]) => [game, store.read()])));

/** Returns whether anything on this device changed. */
export function writeProgress(progress) {
  const next = cleanProgress(progress);
  const now = readProgress();
  let changed = false;
  for (const [game, store] of Object.entries(STORES)) {
    if (progressText({ [game]: next[game] }) === progressText({ [game]: now[game] })) continue;
    changed = true;
    try {
      store.write(next[game]);
    } catch {
      // Full or blocked storage: it stays in the account
    }
  }
  return changed;
}

export const progressMark = () => progressText(readProgress());

// Everything that belongs to a person rather than to the device, running games included
const PERSONAL = ['dtm_2048', 'dtm_2048_best', 'kem_bang_level', 'dtm_archer', 'dtm_lantern', 'cothu_thanh_tich', 'cothu_van_do', 'chan_tuong', 'chan_tuong_van', 'chuyen_nha', 'sumo_thap', 'dtm_profile'];
const shelf = (owner) => `dtm_kept_${owner}`;

/** Clears the games for the next person. keepFor: put everything aside for this account until it signs in here again. */
export function clearPersonal(keepFor) {
  try {
    if (keepFor) {
      const kept = Object.fromEntries(PERSONAL.map((key) => [key, localStorage.getItem(key)]).filter(([, value]) => value !== null));
      localStorage.setItem(shelf(keepFor), JSON.stringify(kept));
    }
    for (const key of PERSONAL) localStorage.removeItem(key);
  } catch {
    // ignore
  }
}

export function bringBack(owner) {
  try {
    for (const [key, value] of Object.entries(read(shelf(owner)))) if (PERSONAL.includes(key)) localStorage.setItem(key, value);
    localStorage.removeItem(shelf(owner));
  } catch {
    // ignore
  }
}
