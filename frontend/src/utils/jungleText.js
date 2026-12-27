// Sentences of Cờ Thú, apart from the screens so that tests can read them
import { ANIMAL_NAMES, ELEPHANT, RAT, rankOf } from '../../shared/jungleRules.js';

const WON = {
  den: 'Thú của bạn đã vào hang đối thủ!',
  wiped: 'Bạn đã ăn hết thú của đối thủ!',
  stuck: 'Đối thủ không còn nước nào để đi.',
  quiet: 'Lâu không ai ăn ai, tính điểm thú đã ăn thì bạn hơn.',
  idle: 'Đối thủ hết giờ 3 lần liên tiếp.',
  forfeit: 'Đối thủ đã đầu hàng.',
  left: 'Đối thủ đã rời phòng.',
  timeout: 'Đối thủ mất kết nối quá lâu.',
};

const LOST = {
  den: (who) => `${who} đã đưa thú vào hang của bạn.`,
  wiped: (who) => `${who} đã ăn hết thú của bạn.`,
  stuck: () => 'Bạn không còn nước nào để đi.',
  quiet: (who) => `Lâu không ai ăn ai, tính điểm thú đã ăn thì ${who} hơn.`,
  idle: () => 'Bạn để hết giờ 3 lần liên tiếp.',
  forfeit: () => 'Bạn đã đầu hàng ván này.',
};

/** What the table calls out: big letters for the great moments, one line for an ordinary catch, nothing for a step. */
export function jungleShout(e, nameOf) {
  if (e.t === 'over') {
    const big = { den: 'VÀO HANG!', wiped: 'ĂN SẠCH!', stuck: 'HẾT ĐƯỜNG!' }[e.how];
    const who = nameOf(e.winner);
    return big ? { big, text: `${who} thắng ván này`, kind: 'uno', key: 'over' } : { text: `${who} thắng ván này`, key: 'over' };
  }
  if (e.auto) return { text: `${nameOf(e.side)} hết giờ, máy đi giúp 1 nước` };
  if (!e.prey) return null;
  const [hunter, prey] = [rankOf(e.piece), rankOf(e.prey)];
  const text = `${ANIMAL_NAMES[hunter]} ăn ${ANIMAL_NAMES[prey]}`;
  if (hunter === RAT && prey === ELEPHANT) return { big: 'CHUỘT HẠ VOI!', text: `Chuột của ${nameOf(e.side).replace(/^Bạn$/, 'bạn')} ăn Voi`, kind: 'uno' };
  if (e.leap) return { big: 'VỒ MỒI!', text, kind: 'uno' };
  return { text };
}

/** For the result box. `sides`, `taken`: see worker/games/jungle.js. */
export function buildJungleResult({ winnerId, winnerName, reason, stats, myId }) {
  const side = stats?.sides?.indexOf(myId) ?? -1;
  const eaten = side >= 0 ? stats.taken[side] : [];
  const detail = eaten.length > 0 ? `Bạn đã ăn ${eaten.length} con: ${eaten.map((p) => ANIMAL_NAMES[rankOf(p)]).join(', ')}` : null;
  if (!winnerId) return { title: 'Hòa!', msg: 'Lâu không ai ăn ai, và điểm thú đã ăn bằng nhau.', detail, type: 'draw' };
  if (winnerId === myId) return { title: 'Chiến thắng!', msg: WON[reason] || WON.forfeit, detail, type: 'win' };
  const who = winnerName || 'Đối thủ';
  return { title: 'Thất bại', msg: (LOST[reason] || (() => `${who} đã thắng ván này.`))(who), detail, type: 'lose' };
}
