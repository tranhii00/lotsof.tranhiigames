// The single-player journey: 20 stages on four maps. map: index in MAPS, foes: see startWave in archerRules.js.
import { FOES, PERCHES } from '../../shared/archerData.js';

const R = 17; // Usual distance of the other side

export const LEVELS = [
  { name: 'Phát tên đầu tiên', map: 0, soft: 0.8, tip: 'Kéo ngược hướng muốn bắn rồi thả. Kéo càng xa tên bay càng mạnh.', waves: [{ hero: 'choi', foes: [{ kind: 'tapsu', perch: 'choi', at: [12.5, 1.6], react: 1.6 }] }] },
  { name: 'Bè trôi', map: 0, soft: 0.9, tip: 'Chỗ đứng của đối thủ biết trôi, nhớ ngắm đón đầu.', waves: [{ hero: 'choi', foes: [{ kind: 'tapsu', perch: 'be', at: [14.5, 0.3] }] }] },
  { name: 'Trúng đầu mới đau', map: 0, soft: 0.85, tip: 'Trúng đầu đau gần gấp đôi. Giáp Tre che thân nên cứ nhắm đầu.', waves: [{ hero: 'mai', foes: [{ kind: 'giap', perch: 'choi', at: [14.5, 2.6], hp: 60 }] }] },
  { name: 'Hai đánh một', map: 0, soft: 0.6, tip: 'Bấm nhảy để né, đi qua lại để khó bị bắt bài.', waves: [{ hero: 'be', foes: [{ kind: 'tapsu', perch: 'choi', at: [12, 1.6] }, { kind: 'lanh', perch: 'cot', at: [R, 4] }] }] },
  { name: 'Tướng Cua', map: 0, soft: 0.7, tip: 'Trùm to và chắc. Bắn trúng để đầy thanh nộ rồi lắp tên đặc biệt.', waves: [{ hero: 'choi', foes: [{ kind: 'cua', perch: 'be', at: [15.5, 0.3] }] }] },

  { name: 'Xích đu đêm hội', map: 1, tip: 'Đứng xích đu thì canh lúc đu ra phía trước hãy thả tên.', waves: [{ hero: 'du', foes: [{ kind: 'lanh', perch: 'du', at: [15.5, 3] }] }] },
  { name: 'Mái ngói trơn', map: 1, soft: 0.75, tip: 'Đẩy đối thủ rơi xuống nước là mất thêm 25 máu.', waves: [{ hero: 'mai', foes: [{ kind: 'nhanh', perch: 'mai', at: [15.5, 3.2] }] }] },
  { name: 'Gánh xiếc', map: 1, soft: 0.6, tip: 'Trúng chân là sụm, trúng đầu là ngã ngửa. Bị ngã thì bấm Đứng lên.', waves: [{ hero: 'cot', heroSpot: [3, 3], foes: [{ kind: 'tapsu', perch: 'cot', at: [11.5, 1.6] }, { kind: 'lanh', perch: 'may', at: [R, 4.6] }] }] },
  { name: 'Ba đợt lồng đèn', map: 1, soft: 0.68, tip: 'Bắn trúng đèn trời để nhận quà.', waves: [{ hero: 'choi', foes: [{ kind: 'tapsu', at: [13, 1.6] }] }, { foes: [{ kind: 'lanh', perch: 'con', at: [15, 2.8] }] }, { foes: [{ kind: 'nhanh', perch: 'cot', at: [12, 2] }, { kind: 'tapsu', perch: 'choi', at: [R, 4.6] }] }] },
  { name: 'Quan Ếch', map: 1, soft: 0.68, tip: 'Tên băng của Quan Ếch làm bạn cứng đơ. Nhảy né ngay khi thấy tên phát sáng.', waves: [{ hero: 'mai', foes: [{ kind: 'ech', perch: 'mai', at: [15.5, 2.4] }] }] },

  { name: 'Gió vịnh', map: 2, tip: 'Có gió! Cánh hoa bay hướng nào thì tên lệch hướng đó.', waves: [{ hero: 'choi', wind: 1.8, foes: [{ kind: 'lanh', perch: 'choi', at: [15, 3] }] }] },
  { name: 'Rùa đua rùa', map: 2, soft: 0.82, tip: 'Cả hai cùng trôi. Lúc rùa quay đầu là lúc dễ trúng nhất.', waves: [{ hero: 'rua', foes: [{ kind: 'nhanh', perch: 'rua', at: [14.5, 0.55] }] }] },
  { name: 'Thầy Pháp trên mây', map: 2, tip: 'Thầy Pháp có tên phép. Hạ nhanh trước khi thầy đầy nộ.', waves: [{ hero: 'choi', heroSpot: [3, 3.6], foes: [{ kind: 'thay', perch: 'may', at: [15.5, 4.6] }] }] },
  { name: 'Cọn nước quay', map: 2, soft: 0.63, tip: 'Cọn nước đi vòng tròn: chọn một điểm rồi chờ đối thủ tới.', waves: [{ hero: 'con', wind: -1.2, foes: [{ kind: 'lanh', perch: 'con', at: [12.8, 2.6] }, { kind: 'giap', perch: 'con', at: [R, 3], hp: 70 }] }] },
  { name: 'Thổ Địa Rừng', map: 2, soft: 0.52, tip: 'Tên chùm tỏa 3 mũi. Ngã thì lăn qua bên mà né, nằm cũng bắn được.', waves: [{ hero: 'choi', foes: [{ kind: 'tho', perch: 'choi', at: [16, 2.4] }] }] },

  { name: 'Xạ Thủ bờ ruộng', map: 3, tip: 'Xạ Thủ bắn chậm mà chuẩn. Đi liên tục, đừng đứng yên.', waves: [{ hero: 'mai', foes: [{ kind: 'xathu', perch: 'choi', at: [16.5, 4.4] }] }] },
  { name: 'Diều no gió', map: 3, soft: 0.53, tip: 'Gió ngược rất mạnh: bắn cao và kéo hết tay.', waves: [{ hero: 'may', wind: -2.4, foes: [{ kind: 'nhanh', perch: 'may', at: [13, 4.4] }, { kind: 'lanh', perch: 'mai', at: [R, 1.8] }] }] },
  { name: 'Hội làng', map: 3, soft: 0.4, tip: 'Tên Pháo và Tên Đá hất cả đám xuống nước.', waves: [{ hero: 'choi', foes: [{ kind: 'tapsu', perch: 'cot', at: [11, 1.4] }, { kind: 'nhanh', perch: 'cot', at: [13.8, 3.4] }, { kind: 'lanh', perch: 'cot', at: [R, 1.6] }] }] },
  { name: 'Tam quái', map: 3, soft: 0.62, tip: 'Đợt cuối có Thầy Pháp và Xạ Thủ. Để dành nộ nha.', waves: [{ hero: 'mai', foes: [{ kind: 'giap', perch: 'rua', at: [14, 0.55] }] }, { wind: 1.4, foes: [{ kind: 'nhanh', perch: 'du', at: [15.5, 3.4] }] }, { foes: [{ kind: 'thay', perch: 'may', at: [13, 4.8] }, { kind: 'xathu', perch: 'choi', at: [R, 1.8] }] }] },
  { name: 'Lão Long Vương', map: 3, soft: 0.57, tip: 'Trận cuối! Tên pháo nổ rộng, đừng đứng sát mép.', waves: [{ hero: 'be', wind: 0.8, foes: [{ kind: 'long', perch: 'choi', at: [16, 2.2] }] }] },
];

/** The waves of stage n as createArcherState wants them. soft below 1 makes the other side weaker, slower and less exact. */
export function scriptOf(n, soft = LEVELS[n].soft ?? 1) {
  const ease = (foe) => ({ ...foe, hp: Math.round((foe.hp || FOES[foe.kind].hp) * (0.5 + 0.5 * soft)), dmg: soft, react: (foe.react || 1) / soft, err: 1 / Math.sqrt(soft) });
  return LEVELS[n].waves.map((wave) => ({ ...wave, foes: wave.foes.map(ease) }));
}

export const STAR_HINTS = ['Thắng ải', 'Còn từ nửa máu', 'Còn từ nửa máu và có trúng đầu'];

/** me: the hero's line of numbers at the end. */
export function starsFor(won, me) {
  if (!won) return 0;
  if (me.hp * 2 < me.maxHp) return 1;
  return me.heads > 0 ? 3 : 2;
}

export const HEIGHTS = [
  { id: 'thap', name: 'Thấp', y: 1.3 },
  { id: 'vua', name: 'Vừa', y: 3 },
  { id: 'cao', name: 'Cao', y: 5 },
];

/** The heights that a perch can really have: rafts and turtles swim, clouds stay up. */
export function heightsFor(perch) {
  const [low, high] = PERCHES[perch].y;
  return HEIGHTS.filter((h) => h.y > low - 0.6 && h.y < high + 0.6).map((h) => h.id);
}

/** One free match from what was chosen on the custom screen. */
export function customScript(c) {
  const height = (id) => HEIGHTS.find((h) => h.id === id)?.y ?? 1.3;
  const y = height(c.foeHeight);
  const spots = { 1: [[16, y]], 2: [[12.6, y], [17.2, y > 3.5 ? 1.6 : y + 2.6]], 3: [[10.8, y], [14.2, y > 3.5 ? 1.6 : y + 2.8], [17.6, y]] }[c.count];
  return [{ hero: c.perch, heroSpot: [2.8, height(c.height)], wind: c.wind, foes: spots.map((at) => ({ kind: c.foe, perch: c.foePerch, at })) }];
}
