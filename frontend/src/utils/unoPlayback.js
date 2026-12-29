import { UNO_COLORS, cardOf, drawValue } from '../../shared/unoRules.js';

export const COLOR_NAMES = { r: 'Đỏ', y: 'Vàng', g: 'Xanh lá', b: 'Xanh dương' };
export const CARD_COLORS = { r: '#e2342f', y: '#f4b30c', g: '#1e9e4f', b: '#1a6fd8', w: '#171a24' };

const SYMBOL_NAMES = {
  skip: 'Cấm lượt',
  rev: 'Đổi chiều',
  d2: '+2',
  d4: '+4',
  all: 'Bỏ hết màu',
  skipall: 'Cấm cả bàn',
  wild: 'Đổi màu',
  w4: 'Đổi màu +4',
  wr4: 'Đổi chiều +4',
  w6: '+6',
  w10: '+10',
  roulette: 'Quay màu',
};

export function cardName({ c, v }) {
  const symbol = SYMBOL_NAMES[v] || v;
  return c === 'w' ? symbol : `${symbol} ${COLOR_NAMES[c].toLowerCase()}`;
}

const ORDER = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', 'skip', 'rev', 'd2', 'd4', 'all', 'skipall'];

/** By colour, then number, then action cards; wild cards last. */
export function sortHand(mode, hand) {
  const rank = (id) => {
    const { c, v } = cardOf(mode, id);
    return (c === 'w' ? 4 : UNO_COLORS.indexOf(c)) * 1000 + Math.max(0, ORDER.indexOf(v)) * 10;
  };
  return [...hand].sort((a, b) => rank(a) - rank(b) || a - b);
}

/** Where each card of a hand lies. Enough of every card stays free that a thumb hits the right one. */
export function layoutHand(count, width, cardW, cardH, { minStep = 34, maxRows = 3, room = Infinity } = {}) {
  if (count === 0) return { cards: [], height: cardH };
  const perRow = Math.max(1, Math.floor((width - cardW) / minStep) + 1);
  const rows = Math.min(maxRows, Math.ceil(count / perRow));
  // Rows move closer when the hand would take too much of the table; the corner of a card always shows
  const rowGap = Math.round(Math.max(cardH * 0.36, Math.min(cardH * 0.56, rows > 1 ? (room - cardH) / (rows - 1) : 0)));
  const cards = [];
  let left = count;
  for (let row = 0; row < rows; row++) {
    const n = Math.ceil(left / (rows - row));
    left -= n;
    const step = n > 1 ? Math.min(cardW * 0.82, (width - cardW) / (n - 1)) : 0;
    const start = (width - (step * (n - 1) + cardW)) / 2;
    for (let i = 0; i < n; i++) {
      const off = n > 1 ? i / (n - 1) - 0.5 : 0;
      cards.push({ x: start + i * step, y: row * rowGap + (rows === 1 ? off * off * cardH * 0.14 : 0), turn: rows === 1 ? off * Math.min(n, 9) * 1.5 : 0 });
    }
  }
  return { cards, height: (rows - 1) * rowGap + cardH };
}

const bump = (counts, id, n) => ({ ...counts, [id]: Math.max(0, (counts[id] || 0) + n) });

/** The table right after one event; the last one of a packet is followed by the real view from the server. */
export function applyUnoEvent(view, e, final, me) {
  if (!view || e.t === 'deal') return final;
  switch (e.t) {
    case 'play': {
      const gone = new Set([e.card, ...e.extra]);
      return {
        ...view,
        turn: e.by,
        phase: 'play',
        drawn: null,
        color: e.color,
        pending: view.pending + drawValue(cardOf(view.mode, e.card)),
        discard: [...view.discard, e.card].slice(-5),
        counts: bump(view.counts, e.by, -gone.size),
        hand: e.by === me ? view.hand.filter((id) => !gone.has(id)) : view.hand,
        partner: view.partner?.id === e.by ? { ...view.partner, hand: view.partner.hand.filter((id) => !gone.has(id)) } : view.partner,
      };
    }
    case 'draw':
    case 'roulette': {
      const n = e.t === 'draw' ? e.n : e.cards.length;
      const next = { ...view, counts: bump(view.counts, e.by, n) };
      if (e.t === 'roulette') next.color = e.color;
      if (e.why === 'penalty' || e.why === 'caught') next.pending = 0;
      if (e.by === me) {
        const known = new Set(view.hand);
        next.hand = [...view.hand, ...final.hand.filter((id) => !known.has(id)).slice(0, n)];
      }
      return next;
    }
    case 'reverse':
      return { ...view, dir: -view.dir };
    case 'back':
      return { ...view, auto: { ...view.auto, [e.by]: false } };
    case 'swap':
    case 'rotate':
      return { ...view, hand: final.hand, counts: final.counts, partner: final.partner };
    case 'out':
      return {
        ...view,
        counts: { ...view.counts, [e.who]: 0 },
        out: { ...view.out, [e.who]: true },
        hand: e.who === me ? [] : view.hand,
      };
    default:
      return view;
  }
}

/** What the table says about an event, or null. Only the big moments get `big` letters; the rest is one small line. */
export function unoShout(e, nameOf, me) {
  switch (e.t) {
    case 'uno':
      return { big: 'UNO!', text: nameOf(e.by), kind: 'uno' };
    case 'catch':
      return { big: 'BẮT!', text: e.who === me ? `${nameOf(e.by)} bắt bạn quên hô UNO, bốc 2` : `${nameOf(e.who)} quên hô UNO, bốc 2`, kind: 'bad' };
    case 'skip':
      return { text: e.who.length > 1 ? '⊘ Cả bàn mất lượt' : `⊘ ${nameOf(e.who[0])} mất lượt` };
    case 'reverse':
      return { text: '⇄ Đổi chiều' };
    case 'swap':
      return { text: `${nameOf(e.by)} đổi bài với ${nameOf(e.with)}` };
    case 'rotate':
      return { text: 'Cả bàn chuyền bài cho nhau' };
    case 'draw':
      if (e.why !== 'penalty') return null;
      return { big: e.n >= 6 ? `+${e.n}` : null, text: `${nameOf(e.by)} bốc ${e.n} lá, mất lượt`, kind: 'bad' };
    case 'challenge':
      return e.guilty
        ? { big: 'BẮT BÀI!', text: `${nameOf(e.who)} đánh láo, phải bốc bài`, kind: 'bad' }
        : { big: 'BẮT HỤT!', text: `${nameOf(e.who)} đánh đúng, ${nameOf(e.by)} bốc thêm 2`, kind: 'info' };
    case 'out':
      return { big: 'LOẠI', text: `${nameOf(e.who)} ôm đủ ${e.n || 25} lá`, kind: 'bad' };
    case 'timeout':
      if (e.auto) return { text: `⏱ ${nameOf(e.by)} vắng, bàn đánh hộ` };
      return { text: `⏱ ${nameOf(e.by)} hết giờ${e.auto === undefined ? ` (${e.count}/3)` : ''}` };
    case 'back':
      return { text: `${nameOf(e.by)} đã quay lại` };
    case 'quit':
      return { text: `${nameOf(e.who)} rời ván` };
    case 'shuffle':
      return { text: 'Hết bài úp, xào lại' };
    case 'play':
      return e.jump ? { big: 'CƯỚP LƯỢT!', text: nameOf(e.by), kind: 'uno' } : null;
    default:
      return null;
  }
}

/** One line under the table: whose move it is and what they can do. */
export function unoHint(view, me, nameOf, { playable, isTouch }) {
  if (view.phase === 'hand_over' || view.phase === 'over') return '';
  if (view.out[me]) return 'Bạn bị loại khỏi ván này, chờ ván sau nha';
  if (view.quit[me]) return 'Bạn đã rút khỏi trận, đang xem';
  if (view.auto?.[me]) return 'Bàn đang đánh hộ bạn';
  if (view.turn !== me) {
    if (view.phase === 'roulette') return `${nameOf(view.turn)} đang chọn màu để quay`;
    return view.pending > 0 ? `${nameOf(view.turn)} đang bị phạt +${view.pending}` : `Lượt của ${nameOf(view.turn)}`;
  }
  if (view.phase === 'roulette') return 'Chọn 1 màu, bạn sẽ lật bài tới khi ra màu đó';
  if (view.mayChallenge) return `Bị +${view.pending}: nhận bài, hay bắt bài nếu nghi đánh láo?`;
  if (view.pending > 0) return `Đánh chồng lên để đẩy +${view.pending} đi, hoặc nhận bài`;
  if (view.phase === 'drawn') return view.mode === 'nomercy' ? 'Lá vừa bốc đánh được, phải đánh luôn' : 'Lá vừa bốc đánh được: đánh hay giữ?';
  if (playable === 0) return isTouch ? 'Không có lá hợp, bấm Bốc bài' : 'Không có lá hợp, bốc bài (phím cách)';
  return 'Tới lượt bạn!';
}
