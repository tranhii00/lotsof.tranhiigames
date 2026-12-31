// What a player has reached in the single-player games, in the shape an account keeps it.
// Page and server both merge with the rules here. A merge only ever goes up (more stars, a better time), so two devices
// can never undo each other's progress, whatever order their saves arrive in.

const MAX_LIST = 60; // Far more levels than any game has: an older server must not cut what a newer page sends
const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

const whole = (max) => (v) => (Number.isInteger(v) && v > 0 ? Math.min(v, max) : 0);
const yes = (v) => v === true;

const more = (a, b) => Math.max(a, b);
const either = (a, b) => a || b;
/** Fastest time; 0 means "never finished". */
const faster = (a, b) => (a && b ? Math.min(a, b) : a || b);

const one = (clean, join) => ({ clean, join });
const listOf = (clean, join) => ({
  clean: (v) => (Array.isArray(v) ? v.slice(0, MAX_LIST).map(clean) : []),
  join: (a, b) => Array.from({ length: Math.max(a.length, b.length) }, (_, i) => join(a[i] ?? clean(null), b[i] ?? clean(null))),
});

const STARS = listOf(whole(3), more);

const GAMES = {
  2048: { best: one(whole(1e9), more) },
  kem: { level: one(whole(MAX_LIST), more) },
  archers: { stars: STARS, wave: one(whole(9999), more), points: one(whole(1e9), more) },
  lantern: { stars: STARS, times: listOf(whole(1e6), faster), far: listOf(whole(1e6), more) },
  jungle: { stars: STARS, learned: one(yes, either) },
  walls: { stars: STARS, mazes: listOf(yes, either), learned: one(yes, either) },
  sumo: { stars: STARS },
  moving: { stars: STARS, goals: listOf(yes, either) },
};

/** Only known games and sensible values come back, always in the same order, so two results can be compared as text. */
export function cleanProgress(raw) {
  const from = isObject(raw) ? raw : {};
  return Object.fromEntries(
    Object.entries(GAMES).map(([game, fields]) => {
      const data = isObject(from[game]) ? from[game] : {};
      return [game, Object.fromEntries(Object.entries(fields).map(([key, field]) => [key, field.clean(data[key])]))];
    })
  );
}

export function mergeProgress(rawA, rawB) {
  const a = cleanProgress(rawA);
  const b = cleanProgress(rawB);
  return Object.fromEntries(
    Object.entries(GAMES).map(([game, fields]) => [
      game,
      Object.fromEntries(Object.entries(fields).map(([key, field]) => [key, field.join(a[game][key], b[game][key])])),
    ])
  );
}

/** Two saves with the same meaning give the same text: rows of zeros at the end of a list do not count. */
export function progressText(progress) {
  const trim = (v) => {
    if (!Array.isArray(v)) return v;
    const end = v.findLastIndex(Boolean);
    return v.slice(0, end + 1);
  };
  return JSON.stringify(cleanProgress(progress), (_, v) => trim(v));
}
