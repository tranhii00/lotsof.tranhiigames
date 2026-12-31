// The arenas, surprise cards and items of Sumo Arena. Everything that moves by itself (beam, rolling snowballs, wind,
// current) is a function of the fight clock, so the server and every browser agree without sending positions around.
import { SUMO_CONFIG } from './protocol.js';

/** art: how the scene paints it. Only ever add at the end of a list: saved settings and tower floors use the ids. */
export const SUMO_MAPS = [
  { id: 'ice', name: 'Đài Băng', icon: '❄️', hint: 'Đài phẳng, trơn và công bằng.' },
  { id: 'tilt', name: 'Đài Bập Bênh', icon: '⚖️', hint: 'Bên nào đông thì đài nghiêng về bên đó.' },
  { id: 'beam', name: 'Cối Xay Gỗ', icon: '🌀', hint: 'Thanh gỗ quay ngày càng nhanh, đừng để bị quét.' },
  { id: 'ring', name: 'Bánh Vòng', icon: '🍩', hint: 'Giữa đài là một cái hố.' },
  { id: 'bumper', name: 'Rừng Nấm', icon: '🍄', hint: 'Chạm nấm là bị bật văng ra.' },
  { id: 'clover', name: 'Ba Cánh Hoa', icon: '🍀', hint: 'Ba khoảnh đất, đường qua lại rất hẹp.' },
  { id: 'swirl', name: 'Xoáy Nước', icon: '🌊', hint: 'Dòng nước cuốn cả đài quay vòng rồi đổi chiều.' },
  { id: 'snowball', name: 'Sườn Tuyết Lở', icon: '⛄', hint: 'Thấy vệt đỏ thì tránh, cầu tuyết sắp lăn qua.' },
];
export const SUMO_MAP_IDS = SUMO_MAPS.map((m) => m.id);
export const sumoMap = (id) => SUMO_MAPS.find((m) => m.id === id) || SUMO_MAPS[0];

/** From the second round on, one of these changes the round. */
export const SUMO_CARDS = [
  { id: 'wind', name: 'Gió Lớn', icon: '💨', hint: 'Gió đẩy mọi người, hướng đổi dần.' },
  { id: 'slick', name: 'Băng Siêu Trơn', icon: '🧊', hint: 'Phanh trước khi quá muộn.' },
  { id: 'giant', name: 'Ai Cũng Khổng Lồ', icon: '🐘', hint: 'To hơn, nặng hơn, đài chật hơn.' },
  { id: 'crack', name: 'Băng Mỏng', icon: '👣', hint: 'Ô bị giẫm nhiều lần sẽ vỡ.' },
  { id: 'turbo', name: 'Hồi Húc Siêu Nhanh', icon: '⚡', hint: 'Húc liên tục được luôn.' },
  { id: 'bouncy', name: 'Đụng Là Văng', icon: '🏀', hint: 'Mọi cú chạm mạnh gấp rưỡi.' },
];
export const SUMO_CARD_IDS = SUMO_CARDS.map((c) => c.id);
export const sumoCard = (id) => SUMO_CARDS.find((c) => c.id === id) || null;

export const SUMO_ITEMS = {
  bun: { name: 'Bánh bao', icon: '🥟', text: 'To và nặng hơn!' },
  spring: { name: 'Lò xo', icon: '🌀', text: 'Cú húc kế tiếp mạnh gấp đôi!' },
  bubble: { name: 'Bong bóng', icon: '🔵', text: 'Đỡ giùm một cú húc!' },
  boots: { name: 'Ủng đinh', icon: '🥾', text: 'Hết trượt!' },
  cracker: { name: 'Pháo', icon: '🧨', text: 'BÙM!' },
  patch: { name: 'Vá băng', icon: '🧊', text: 'Vá lại sàn!' },
};
export const SUMO_ITEM_IDS = Object.keys(SUMO_ITEMS);

const TAU = Math.PI * 2;

/** Whole-number hash to 0..1: the same everywhere, which Math.sin of a big number is not. */
export function hash01(seed, n) {
  let h = Math.imul((seed ^ Math.imul(n + 1, 0x9e3779b1)) >>> 0, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** The hole in the donut, in rings. */
export const holeOf = (rings) => (rings > 6 ? 3 : 2);
/** Tiles a map never has. rings: 5 to 7. */
export function isTileInMap(map, t, rings) {
  if (map === 'ring') return t.ring >= holeOf(rings);
  if (map === 'clover') {
    if (t.ring <= 1) return true;
    const reach = rings * 1.5;
    return [0, 1, 2].some((i) => {
      const a = -Math.PI / 2 + (i * TAU) / 3;
      return Math.hypot(t.x - Math.cos(a) * reach * 0.6, t.y - Math.sin(a) * reach * 0.6) <= reach * 0.6;
    });
  }
  return true;
}

export const createSumoWorld = ({ map = 'ice', card = null, seed = 1, skills = false, rings = SUMO_CONFIG.RINGS, tx = 0, ty = 0 } = {}) => ({
  map, card, seed, skills, rings, tx, ty,
  t: 0, // Seconds since the fight began
  tiles: '', // For things that stand on a tile
});

const speedK = (w) => w.rings / SUMO_CONFIG.RINGS;

// ── Beam ──
export const BEAM = { REACH: 6.1, BACK: 1.1, HALF: 0.3 };
/** Turns slowly at first, then faster up to a limit. */
export function beamAt(w, t = w.t) {
  const dir = hash01(w.seed, 1) < 0.5 ? -1 : 1;
  const [from, gain, top] = [0.55, 0.028, 1.35];
  const until = (top - from) / gain;
  const s = Math.max(0, t);
  const turned = s < until ? from * s + (gain * s * s) / 2 : from * until + (gain * until * until) / 2 + top * (s - until);
  return { angle: hash01(w.seed, 2) * TAU + dir * turned, speed: s > 0 ? dir * Math.min(top, from + gain * s) : 0, reach: BEAM.REACH * speedK(w) };
}

// ── Mushrooms ──
export const BUMPER_RADIUS = 0.62;
const bumperSpots = new Map();
/** On the middle of tiles, so each one leaves with the tile below it. */
export function bumpersOf(rings, tiles) {
  if (!bumperSpots.has(rings)) {
    const at = rings > SUMO_CONFIG.RINGS ? 3 : 2;
    const far = rings - 1;
    // Three close to the middle, three further out in the gaps between them
    const corners = tiles.filter((t) => t.ring === at && (Math.abs(t.q) === at || Math.abs(t.r) === at) && Math.abs(t.q * t.r * (t.q + t.r)) < 1e-9);
    const inner = [0, 2, 4].map((k) => corners.sort((a, b) => Math.atan2(a.y, a.x) - Math.atan2(b.y, b.x))[k]);
    const outer = inner.map((t) => {
      const scale = far / at;
      return tiles.reduce((best, o) => (Math.hypot(o.x + t.x * scale, o.y + t.y * scale) < Math.hypot(best.x + t.x * scale, best.y + t.y * scale) ? o : best));
    });
    bumperSpots.set(rings, [...inner, ...outer].map((t) => ({ id: t.id, x: t.x, y: t.y })));
  }
  return bumperSpots.get(rings);
}

// ── Rolling snowballs ──
export const BALL = { FIRST_S: 5, EVERY_S: 4.4, WARN_S: 1.3, SPEED: 8.5, RADIUS: 1.05, START: 12.5 };
/** The ball that is on its way now, or null. x and y move; before `rolling` only its lane is shown. */
export function ballAt(w, t = w.t) {
  const n = Math.floor((t - BALL.FIRST_S) / BALL.EVERY_S);
  if (n < 0) return null;
  const since = t - BALL.FIRST_S - n * BALL.EVERY_S;
  const a = hash01(w.seed, 10 + n * 2) * TAU;
  const off = (hash01(w.seed, 11 + n * 2) - 0.5) * 9 * speedK(w);
  const [dx, dy] = [Math.cos(a), Math.sin(a)];
  const start = BALL.START * speedK(w);
  const run = Math.max(0, since - BALL.WARN_S) * BALL.SPEED * speedK(w) - start;
  return { n, dx, dy, x: dx * run - dy * off, y: dy * run + dx * off, rolling: since >= BALL.WARN_S && run < start, warn: since < BALL.WARN_S };
}

// ── Pushes that act on everybody ──
export const windAt = (w, t = w.t) => {
  const a = hash01(w.seed, 3) * TAU + t * 0.22;
  const force = 2.6 * (0.65 + 0.35 * Math.sin(t * 1.1)) * Math.min(1, Math.max(0, t) / 2);
  return { x: Math.cos(a) * force, y: Math.sin(a) * force };
};
/** -1..1: how hard and which way round the current runs. */
export const swirlAt = (w, t = w.t) => (hash01(w.seed, 4) < 0.5 ? -1 : 1) * Math.cos(t * 0.3) * Math.min(1, Math.max(0, t) / 1.5);

export function fieldAt(w, x, y) {
  let fx = 0;
  let fy = 0;
  if (w.map === 'tilt') {
    fx += w.tx * 2.6;
    fy += w.ty * 2.6;
  } else if (w.map === 'swirl') {
    const k = (swirlAt(w) * 4.4) / (w.rings * 1.6);
    fx -= y * k;
    fy += x * k;
  }
  if (w.card === 'wind') {
    const wind = windAt(w);
    fx += wind.x;
    fy += wind.y;
  }
  return { fx, fy };
}
