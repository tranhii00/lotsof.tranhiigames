// What Cờ Chặn Tường remembers on this device: stars, solved mazes, the running match.
const KEY = 'chan_tuong';
const SAVED = 'chan_tuong_van';

/** The opponents, by strength; same order as BOT_LEVELS in shared/wallBot.js. */
export const FOES = [
  { avatar: 'frog', name: 'Ếch Ộp', about: 'Nhảy đại, hay quên cắm rào' },
  { avatar: 'cat', name: 'Mèo Lười', about: 'Thích gì làm nấy' },
  { avatar: 'panda', name: 'Gấu Trúc', about: 'Mê tre nên cắm rào hơi nhiều' },
  { avatar: 'fox', name: 'Cáo Láu', about: 'Bắt đầu biết tính trước' },
  { avatar: 'octopus', name: 'Bạch Tuộc', about: 'Tám tay, chặn đủ hướng' },
  { avatar: 'unicorn', name: 'Kỳ Lân', about: 'Tính trước 4 nước' },
  { avatar: 'alien', name: 'Quái Vật Vũ Trụ', about: 'Ít khi đi sai' },
  { avatar: 'dragon', name: 'Rồng Canh Cổng', about: 'Trùm cuối, thắng được là giỏi' },
];
export const MAZES = 24;

const read = (key) => {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null; // Blocked or broken storage
  }
};

const write = (key, value) => {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore
  }
};

export function loadWalls() {
  const raw = read(KEY) || {};
  const stars = FOES.map((_, i) => {
    const n = raw.stars?.[i];
    return Number.isInteger(n) ? Math.max(0, Math.min(3, n)) : 0;
  });
  const mazes = Array.from({ length: MAZES }, (_, i) => raw.mazes?.[i] === true);
  return { stars, mazes, learned: raw.learned === true };
}

export const saveWalls = (score) => write(KEY, score);

/** Two in a row are open beyond the last one beaten, so nobody is stuck at one opponent. */
export const isOpen = (stars, i) => i === 0 || stars[i - 1] > 0 || (i > 1 && stars[i - 2] > 0);

export const isMazeOpen = (mazes, i) => mazes[i] || i <= mazes.filter(Boolean).length + 1;

export function starsFor({ helped, foeSteps }) {
  return 1 + (helped ? 0 : 1) + (foeSteps >= 3 ? 1 : 0);
}

const isIds = (list) => Array.isArray(list) && list.length >= 2 && list.length <= 4 && list.every((id) => typeof id === 'string');

/** { kind, level, helped, people, match } of the match I left, or null. */
export function loadMatch() {
  const g = read(SAVED);
  const m = g?.match;
  const fine =
    ['bot', 'free', 'two'].includes(g?.kind) && FOES[g.level] && m && m.phase === 'play' && isIds(m.order) && [7, 9].includes(m.settings?.size) &&
    m.order.every((id) => g.people?.[id]?.avatar?.id && Number.isInteger(m.pawns?.[id]) && Number.isInteger(m.left?.[id]) && Number.isInteger(m.sides?.[id])) &&
    Array.isArray(m.fences) && Array.isArray(m.log) && m.order.includes(m.turn) && m.quit && m.hammers && m.late && m.built;
  return fine ? g : null;
}

export const saveMatch = (g) => write(SAVED, g);
