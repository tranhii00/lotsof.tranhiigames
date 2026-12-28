// Cờ Thú on one device: opponents, lessons and what is remembered between visits. No React in here.
import { CAT, DOG, ELEPHANT, LION, RAT, TIGER, WATER, WOLF, SQUARES, at, createMatch, piece, playMove, rankOf, sideOf, viewOf } from '../../shared/jungleRules.js';

export const ME = 'me';
export const FOE = 'foe';

/** Same order as OPPONENTS in shared/jungleAI.js; the animal is the strength. */
export const FOES = [
  { rank: 1, name: 'Chuột Nhắt', about: 'Mới tập chơi, hay đi nhầm' },
  { rank: 2, name: 'Mèo Mướp', about: 'Ham ăn, chỉ nhìn 1 nước' },
  { rank: 3, name: 'Sói Xám', about: 'Biết né khi bị rình' },
  { rank: 4, name: 'Chó Vàng', about: 'Giữ hang khá kỹ' },
  { rank: 5, name: 'Báo Đốm', about: 'Nhìn trước 3 nước' },
  { rank: 6, name: 'Hổ Vằn', about: 'Nhìn trước 5 nước, ít khi sai' },
  { rank: 7, name: 'Sư Tử Vương', about: 'Tính rất xa, khó thắng' },
  { rank: 8, name: 'Voi Thần', about: 'Nghĩ lâu nhất, mạnh nhất' },
];

export const packetOf = (match, { sides, people, blue }, events = []) => ({ view: viewOf(match), sides, people, blue, events, msLeft: 0, turnMs: 0 });

// ── Lessons ─────────────────────────────────────────────────────
const place = (list) => {
  const board = new Array(SQUARES).fill(0);
  for (const [r, c, side, rank] of list) board[at(r, c)] = piece(side, rank);
  return board;
};

/** The other side never moves in a lesson. goal(event) says whether the task is done. */
export const LESSONS = [
  {
    title: 'Con lớn ăn con nhỏ',
    text: 'Mỗi lượt đi 1 ô, ngang hoặc dọc. Chạm vào Chó, rồi chạm vào Mèo để ăn.',
    board: place([[6, 3, 0, DOG], [5, 3, 1, CAT], [0, 0, 1, LION], [8, 6, 0, LION]]),
    goal: (e) => rankOf(e.piece) === DOG && e.prey > 0,
    done: 'Đúng rồi! Số trên quân cờ là sức mạnh, số lớn ăn số nhỏ hoặc bằng.',
  },
  {
    title: 'Chuột ăn được Voi',
    text: 'Voi mạnh nhất, nhưng lại thua con bé nhất. Cho Chuột ăn Voi đi!',
    board: place([[5, 0, 0, RAT], [4, 0, 1, ELEPHANT], [0, 0, 1, LION], [8, 6, 0, LION]]),
    goal: (e) => rankOf(e.prey || 0) === ELEPHANT,
    done: 'Giỏi! Còn Voi thì không ăn được Chuột, nên Voi phải né Chuột.',
  },
  {
    title: 'Chuột biết bơi',
    text: 'Chỉ Chuột xuống sông được. Ở dưới nước không con nào trên bờ đụng tới nó. Cho Chuột xuống sông nhé.',
    board: place([[6, 1, 0, RAT], [6, 0, 1, WOLF], [0, 0, 1, LION], [8, 6, 0, LION]]),
    goal: (e) => WATER[e.to],
    done: 'An toàn! Nhưng từ dưới nước cũng không ăn được con trên bờ.',
  },
  {
    title: 'Nhảy qua sông',
    text: 'Sư Tử và Hổ nhảy thẳng qua sông, và ăn luôn con ở bờ bên kia. Cho Sư Tử vồ Sói!',
    board: place([[6, 1, 0, LION], [2, 1, 1, WOLF], [0, 0, 1, ELEPHANT], [8, 6, 0, DOG]]),
    goal: (e) => e.leap && e.prey > 0,
    done: 'Cú nhảy đẹp! Nhảy ngang hay nhảy dọc đều được.',
  },
  {
    title: 'Chuột chặn đường nhảy',
    text: 'Có Chuột bơi trên đường thì không nhảy qua được. Cho Hổ đi sang ô bên cạnh rồi nhảy.',
    board: place([[6, 4, 0, TIGER], [4, 4, 1, RAT], [0, 0, 1, LION], [8, 6, 0, DOG]]),
    goal: (e) => e.leap,
    done: 'Chuẩn! Nhớ dùng Chuột của mình để chặn Hổ và Sư Tử đối thủ.',
  },
  {
    title: 'Cái bẫy',
    text: 'Quanh hang có 3 cái bẫy. Thú đối thủ đứng trong bẫy của bạn thì mất hết sức. Cho Mèo ăn Sư Tử!',
    board: place([[6, 3, 0, CAT], [7, 3, 1, LION], [0, 0, 1, ELEPHANT], [8, 6, 0, DOG]]),
    goal: (e) => rankOf(e.prey || 0) === LION,
    done: 'Hay quá! Ngược lại, khi vào bẫy của đối thủ thì thú của bạn cũng yếu như vậy.',
  },
  {
    title: 'Vào hang là thắng',
    text: 'Đưa một con vào hang đối thủ ở phía trên là thắng, không cần ăn hết quân. Đi 2 nước với Sói nào!',
    board: place([[2, 3, 0, WOLF], [3, 6, 1, LION], [8, 6, 0, DOG]]),
    goal: (e) => e.to === at(0, 3),
    done: 'Bạn biết hết luật rồi đó. Vào chơi với Chuột Nhắt thử xem!',
  },
];

/** Makes a move in a lesson: the opponent passes. */
export function playLesson(match, from, to) {
  const result = playMove(match, from, to);
  if (!result.ok) return result;
  match.over = null;
  match.turn = 0;
  match.banned = [];
  match.seen = [];
  return result;
}

// ── Storage ─────────────────────────────────────────────────────
const SCORE_KEY = 'cothu_thanh_tich';
const GAME_KEY = 'cothu_van_do';

function read(key) {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null; // Blocked, or not ours
  }
}

function write(key, value) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore
  }
}

/** { stars: [0..3 per opponent], learned } */
export function loadScore() {
  const saved = read(SCORE_KEY);
  return {
    stars: FOES.map((_, i) => (Number.isInteger(saved?.stars?.[i]) ? Math.max(0, Math.min(3, saved.stars[i])) : 0)),
    learned: saved?.learned === true,
  };
}
export const saveScore = (score) => write(SCORE_KEY, score);

/** The first three are open; beating one opens the next. */
export const isOpen = (stars, level) => level < 3 || stars[level - 1] > 0 || stars[level] > 0;

/** 1 for winning, 1 for doing it without help, 1 for losing three animals at most. */
export const starsFor = ({ helped, lost }) => 1 + (helped ? 0 : 1) + (lost <= 3 ? 1 : 0);

export const saveGame = (game) => write(GAME_KEY, game);

/** The unfinished game, or null. Never trusts what it finds. */
export function loadGame() {
  const g = read(GAME_KEY);
  const m = g?.match;
  const ok =
    g && (g.kind === 'two' || (g.kind === 'bot' && Number.isInteger(g.level) && g.level >= 0 && g.level < FOES.length)) &&
    (g.mySide === 0 || g.mySide === 1) &&
    Array.isArray(m?.board) && m.board.length === SQUARES && m.board.every((p) => Number.isInteger(p) && p >= 0 && p <= 16) &&
    [0, 1].every((side) => m.board.some((p) => p && sideOf(p) === side)) &&
    (m.turn === 0 || m.turn === 1) && !m.over && Number.isInteger(m.n) && Number.isInteger(m.quiet) &&
    Array.isArray(m.seen) && m.seen.every((k) => typeof k === 'string') && Array.isArray(m.banned) && m.banned.every((b) => Array.isArray(b)) &&
    Array.isArray(m.taken) && m.taken.length === 2 && m.taken.every((list) => Array.isArray(list) && list.every((p) => Number.isInteger(p) && p > 0 && p <= 16));
  if (!ok) return null;
  const last = m.last && Number.isInteger(m.last.from) && Number.isInteger(m.last.to) && m.last.from >= 0 && m.last.to >= 0 && m.last.from < SQUARES && m.last.to < SQUARES ? m.last : null;
  return { kind: g.kind, level: g.level ?? 0, mySide: g.mySide, helped: Boolean(g.helped), match: { ...createMatch(), ...m, last } };
}
