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

// The way straight into the lobby is open once per page load: after that, whoever stands at the door came out on purpose
let used = false;
export const doorUsed = () => used;
export const markDoorUsed = () => {
  used = true;
};
