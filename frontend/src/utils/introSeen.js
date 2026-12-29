const KEY = 'dtm_intro';

export const wantsLessMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The opening is for people who see the page for the first time on this device. */
export function introSeen() {
  try {
    return Boolean(localStorage.getItem(KEY));
  } catch {
    return true; // Cannot remember it, so do not make anybody sit through it every time
  }
}

export function markIntroSeen() {
  try {
    localStorage.setItem(KEY, '1');
  } catch {
    // ignore
  }
}

// People with an account see the opening once per visit: reloading the same tab is not a new one
const VISIT = 'dtm_visit';
let used = false;
export function doorUsed() {
  try {
    return used || Boolean(sessionStorage.getItem(VISIT));
  } catch {
    return used;
  }
}
export function markDoorUsed() {
  used = true;
  try {
    sessionStorage.setItem(VISIT, '1');
  } catch {
    // Then it plays again after a reload
  }
}
