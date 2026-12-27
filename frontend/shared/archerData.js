// Everything there is to choose or meet in "Rối Gỗ Bắn Cung": stances, perches, arrows, blessings, foes and maps.
// Units: 1 is about a metre, y = 0 is the water, a puppet is about 1.8 tall.

export const ARENA = { W: 20, TOP: 10.2, BOTTOM: -1.05 };
ARENA.H = ARENA.TOP - ARENA.BOTTOM;

/**
 * hip and feet are measured from the spot the puppet stands on, x pointing where it aims.
 * tilt: how far the body leans forward (radians). feetBow: the feet hold the bow and the hands do the standing.
 */
export const STANCES = [
  { id: 'dung', name: 'Đứng Thẳng', icon: '🧍', hint: 'Cân bằng mọi mặt, chạy và nhảy tốt.', hip: [-0.02, 0.77], tilt: 0.04, feet: [[0.2, 0], [-0.22, 0]] },
  { id: 'quy', name: 'Quỳ Bắn', icon: '🧎', hint: 'Người thấp khó trúng, giữ cung ít mệt. Đi chậm.', hip: [-0.06, 0.45], tilt: 0.06, feet: [[0.3, 0], [-0.5, 0.05]], walk: 0.45, jump: 0.75, hold: 0.35, knock: 0.8 },
  { id: 'tan', name: 'Xuống Tấn', icon: '🤼', hint: 'Bám chắc, khó bị hất ngã. Hồi hơi chậm hơn.', hip: [0, 0.56], tilt: 0.02, feet: [[0.48, 0], [-0.48, 0]], walk: 0.55, jump: 0.8, knock: 0.5, regen: 0.8 },
  { id: 'hac', name: 'Hạc Đứng', icon: '🦩', hint: 'Một chân, kéo cung nhanh hơn 15% nhưng rất dễ ngã.', hip: [0, 0.77], tilt: 0.02, feet: [[0.34, 0.42], [0, 0]], draw: 1.15, knock: 1.9 },
  { id: 'nga', name: 'Ngả Lưng', icon: '🕺', hint: 'Ngửa người ra sau: tên bay nhanh hơn 12%, đầu khó trúng.', hip: [0.12, 0.66], tilt: -0.62, feet: [[0.3, 0], [-0.24, 0]], speed: 1.12, walk: 0.7, knock: 1.25 },
  { id: 'nam', name: 'Nằm Sấp', icon: '🐊', hint: 'Gần như tàng hình trước tên bay ngang. Kéo cung chậm, không nhảy được.', hip: [-0.42, 0.13], tilt: 1.3, feet: [[-1.17, 0.06], [-1.12, 0.03]], draw: 0.72, walk: 0.35, jump: 0, knock: 0.55 },
  { id: 'chuoi', name: 'Trồng Chuối', icon: '🤸', hint: 'Bắn bằng chân! Đau hơn 8%, bù lại kéo cung chậm và dễ ngã.', hip: [0, 1.06], tilt: Math.PI, feet: [[0, 0], [0, 0]], feetBow: true, dmg: 1.08, draw: 0.74, walk: 0.5, jump: 0.85, knock: 1.6 },
];

/** w: half width, h: thickness, follow: how much of the tilt the puppet takes over, y: heights it may have. */
export const PERCHES = {
  choi: { name: 'Chòi Tre', icon: '🛖', w: 1.05, h: 0.3, y: [1.2, 5.6] },
  be: { name: 'Bè Tre', icon: '🛶', w: 1.25, h: 0.28, y: [0.3, 0.3], follow: 0.6, move: (t) => ({ x: 0.45 * Math.sin(t * 0.5), y: 0.1 * Math.sin(t * 1.5), a: 0.075 * Math.sin(t * 1.1) }) },
  rua: { name: 'Lưng Rùa', icon: '🐢', w: 0.95, h: 0.35, y: [0.55, 0.55], follow: 0.5, move: (t) => ({ x: 1.35 * Math.sin(t * 0.42), y: 0.09 * Math.sin(t * 1.9), a: 0.04 * Math.cos(t * 1.9) }) },
  cot: { name: 'Cọc Gỗ', icon: '🪵', w: 0.52, h: 0.3, y: [1.2, 5.4] },
  du: { name: 'Xích Đu', icon: '🪢', w: 0.85, h: 0.16, y: [1.7, 5.4], follow: 1, move: (t) => { const a = 0.24 * Math.sin(t * 1.25); return { x: 4.2 * Math.sin(a), y: 4.2 * (1 - Math.cos(a)), a }; } },
  mai: { name: 'Mái Ngói', icon: '🏯', w: 1.3, h: 0.28, y: [1.6, 5], follow: 0.2, move: () => ({ x: 0, y: 0, a: 0.2 }) },
  may: { name: 'Mây Trôi', icon: '☁️', w: 0.98, h: 0.3, y: [3, 5.4], move: (t) => ({ x: 0.7 * Math.sin(t * 0.55), y: 0.75 * Math.sin(t * 0.8), a: 0 }) },
  con: { name: 'Cọn Nước', icon: '🎡', w: 0.8, h: 0.16, y: [2.3, 3.4], move: (t) => ({ x: 1.35 * Math.cos(t * 0.6), y: 1.35 * Math.sin(t * 0.6), a: 0 }) },
};
export const PERCH_IDS = Object.keys(PERCHES);

export const ARROWS = [
  { id: 'thuong', name: 'Tên Thường', icon: '➶', color: '#f8f1dc', dmg: 1, knock: 1 },
  { id: 'phao', name: 'Tên Pháo', icon: '🧨', color: '#ff5a3c', hint: 'Nổ một vùng, hất văng cả đám.', dmg: 0.6, knock: 1.6, blast: 1.9 },
  { id: 'chum', name: 'Tên Chùm', icon: '🎋', color: '#8ee07a', hint: 'Bắn 3 mũi một lần.', dmg: 0.56, knock: 0.8, count: 3 },
  { id: 'bang', name: 'Tên Băng', icon: '🧊', color: '#8be4ff', hint: 'Đông cứng đối thủ hơn 2 giây.', dmg: 0.7, knock: 0.5, freeze: 2.3 },
  { id: 'da', name: 'Tên Đá Tảng', icon: '🪨', color: '#c9b79c', hint: 'Nặng và chậm, hất đối thủ xuống nước.', dmg: 1.25, knock: 3.6, speed: 0.88 },
  { id: 'ong', name: 'Tên Ong', icon: '🐝', color: '#ffd23f', hint: 'Tự lượn về phía đối thủ.', dmg: 1.5, knock: 1.4, homing: 4 },
  { id: 'loc', name: 'Tên Lốc', icon: '🌪️', color: '#c9b6ff', hint: 'Cuốn đối thủ bay lên trời.', dmg: 0.95, knock: 0.8, lift: 8 },
];
export const SPECIAL_IDS = ARROWS.slice(1).map((a) => a.id);
export const arrowIndex = (id) => Math.max(0, ARROWS.findIndex((a) => a.id === id));
export const stanceIndex = (id) => Math.max(0, STANCES.findIndex((s) => s.id === id));

/** { [playerId]: { stance, special } } for exactly these people; whoever has not chosen gets something of their own. */
export function normalizeArcherPicks(ids, picks = {}) {
  return Object.fromEntries(
    ids.map((id, i) => {
      const p = picks?.[id] || {};
      return [id, { stance: STANCES[p.stance] ? Number(p.stance) : 0, special: SPECIAL_IDS.includes(p.special) ? p.special : SPECIAL_IDS[i % SPECIAL_IDS.length] }];
    })
  );
}

export const GIFTS = {
  mau: { name: 'Hồi máu', icon: '❤️', color: '#ff6b81' },
  khien: { name: 'Khiên', icon: '🛡️', color: '#6cc7ff' },
  no: { name: 'Đầy nộ', icon: '🔥', color: '#ff9d3c' },
  gio: { name: 'Tay nhanh', icon: '⚡', color: '#ffe25a' },
};
export const GIFT_IDS = Object.keys(GIFTS);

/** Picked between waves. max: how many times one puppet can take it. */
export const BLESSINGS = {
  gan: { name: 'Gân Thép', icon: '💪', hint: 'Kéo cung nhanh hơn 22%', max: 3 },
  nhon: { name: 'Mũi Nhọn', icon: '🗡️', hint: 'Sát thương thêm 18%', max: 4 },
  mat: { name: 'Mắt Chim Cắt', icon: '🦅', hint: 'Trúng đầu đau thêm 30%', max: 3 },
  tim: { name: 'Tim Gỗ Lim', icon: '🪵', hint: 'Máu tối đa thêm 25', max: 4 },
  thuoc: { name: 'Nồi Lá Xông', icon: '🍲', hint: 'Hồi ngay 60 máu', max: 99 },
  phoi: { name: 'Lá Phổi Lớn', icon: '🫁', hint: 'Hồi hơi nhanh hơn 35%', max: 2 },
  re: { name: 'Bén Rễ', icon: '🌱', hint: 'Bị hất nhẹ đi 40%', max: 2 },
  nhua: { name: 'Nhựa Cây', icon: '🍯', hint: 'Mỗi lần trúng đích hồi 4 máu', max: 3 },
  nong: { name: 'Máu Nóng', icon: '🔥', hint: 'Thanh nộ đầy nhanh hơn 40%', max: 2 },
  doi: { name: 'Tên Đôi', icon: '🥢', hint: 'Cứ 3 phát thì có 1 phát ra 2 mũi', max: 1 },
  bua: { name: 'Bùa Nước', icon: '🫧', hint: 'Đầu mỗi đợt có sẵn một lớp khiên', max: 1 },
  hat: { name: 'Cú Hất', icon: '🥋', hint: 'Hất mạnh hơn 60%', max: 2 },
};
export const BLESSING_IDS = Object.keys(BLESSINGS);

/** err: aiming error in radians, react: pause between shots in seconds. look: which mask the scene draws. */
export const FOES = {
  tapsu: { name: 'Rối Tập Sự', hp: 40, err: 0.1, react: 1.7, dmg: 0.55, look: 0 },
  lanh: { name: 'Lính Rơm', hp: 65, err: 0.065, react: 1.35, dmg: 0.7, look: 1 },
  nhanh: { name: 'Tay Tên Nhanh', hp: 50, err: 0.085, react: 0.45, dmg: 0.42, look: 2, draw: 1.5 },
  giap: { name: 'Giáp Tre', hp: 85, err: 0.06, react: 1.4, dmg: 0.75, look: 3, armor: 0.5 },
  thay: { name: 'Thầy Pháp', hp: 70, err: 0.055, react: 1.3, dmg: 0.75, look: 4, rage: 9, special: true },
  xathu: { name: 'Xạ Thủ', hp: 60, err: 0.026, react: 2, dmg: 0.95, look: 5 },
  cua: { name: 'Tướng Cua', hp: 170, err: 0.065, react: 1.25, dmg: 0.85, look: 6, size: 1.45, rage: 12, special: 'da', boss: true },
  ech: { name: 'Quan Ếch', hp: 220, err: 0.055, react: 1, dmg: 0.85, look: 7, size: 1.45, rage: 12, special: 'bang', boss: true },
  tho: { name: 'Thổ Địa Rừng', hp: 270, err: 0.048, react: 0.8, dmg: 0.9, look: 8, size: 1.5, rage: 14, special: 'chum', boss: true },
  long: { name: 'Lão Long Vương', hp: 320, err: 0.042, react: 0.75, dmg: 0.95, look: 9, size: 1.6, rage: 16, special: 'phao', boss: true },
};
export const BOSS_IDS = Object.keys(FOES).filter((id) => FOES[id].boss);

export const MAPS = [
  { id: 'sen', name: 'Ao Sen', icon: '🪷' },
  { id: 'den', name: 'Phố Đèn Lồng', icon: '🏮' },
  { id: 'nui', name: 'Vịnh Đá', icon: '⛰️' },
  { id: 'lua', name: 'Ruộng Lúa Chín', icon: '🌾' },
];
