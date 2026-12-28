import { TEAM_LABELS } from '../../shared/protocol.js';

/** The result box, as seen by the person at this device. */
export function buildWallResult({ stats, winnerName, winnerTeam, myId }) {
  const { winners = [], quit = {}, how, built = {}, steps = {}, mode } = stats || {};
  const canReviewBoard = true;
  const parts = [];
  if (built[myId] > 0) parts.push(`Rào của bạn bắt đối thủ đi thêm ${built[myId]} bước`);
  if (!winners.includes(myId) && steps[myId] > 0 && !quit[myId]) parts.push(`Bạn còn cách đích ${steps[myId]} bước`);
  const detail = parts.join(' • ') || null;
  if (quit[myId]) {
    return quit[myId] === 'idle'
      ? { title: 'Hết giờ!', msg: 'Bạn để hết giờ 3 lần liên tiếp nên bị loại.', detail, type: 'lose', canReviewBoard }
      : { title: 'Đã đầu hàng', msg: 'Bạn đã đầu hàng ván này.', detail, type: 'lose', canReviewBoard };
  }
  if (winners.length === 0) return { title: 'Trận hòa!', msg: 'Đi mãi không ai tới đích, mà ai cũng còn cách đích bằng nhau.', detail, type: 'draw', canReviewBoard };
  const goal = mode === 'crown' ? 'giành được vương miện' : 'sang tới bờ bên kia';
  const team = winners.length > 1;
  if (winners.includes(myId)) {
    const msg = {
      win: `${team ? 'Đội bạn' : 'Bạn'} ${goal} trước tiên!`,
      limit: 'Đi lâu quá nên tính theo khoảng cách: bạn đứng gần đích nhất!',
    }[how];
    return { title: team ? 'Đội bạn thắng!' : 'Chiến thắng!', msg: msg || 'Đối thủ đã bỏ cuộc, chiến thắng thuộc về bạn!', detail, type: 'win', canReviewBoard };
  }
  const who = winnerName || TEAM_LABELS[winnerTeam] || 'Đối thủ';
  const msg = { win: `${who} ${goal} trước.`, limit: `Đi lâu quá nên tính theo khoảng cách: ${who} đứng gần đích hơn.` }[how];
  return { title: 'Thất bại', msg: msg || `${who} thắng ván này.`, detail, type: 'lose', canReviewBoard };
}

/** What the table says about an event, or null. */
export function wallShout(e, nameOf, me, guide = true) {
  const inside = (id) => (id === me ? nameOf(id).toLowerCase() : nameOf(id)); // In the middle of a sentence
  switch (e.t) {
    case 'fence': {
      const [worst, n] = Object.entries(e.more).filter(([id]) => id !== e.by).sort((a, b) => b[1] - a[1])[0] || [];
      if (!guide || !worst || n < 4) return null; // Everyday fences only show their number over the pawn
      return { big: `+${n} BƯỚC!`, text: `${nameOf(e.by)} bắt ${inside(worst)} đi đường vòng`, kind: worst === me ? 'bad' : 'uno' };
    }
    case 'smash':
      return { big: 'RẦM!', text: `${nameOf(e.by)} phá rào${e.owner === e.by ? '' : ` của ${inside(e.owner)}`}`, kind: e.owner === me ? 'bad' : 'uno' };
    case 'skip':
      return { text: `${nameOf(e.by)} hết đường đi, mất lượt` };
    case 'timeout':
      return { text: `⏱ ${nameOf(e.by)} hết giờ (${e.count}/3), máy đi giùm 1 bước` };
    case 'quit':
      return { text: `${nameOf(e.who)} rời ván` };
    case 'win':
      if (e.winners.length === 0) return { big: 'HÒA!', text: 'Ai cũng còn cách đích bằng nhau', kind: 'uno' };
      return ['win', 'limit'].includes(e.how) ? { big: 'VỀ ĐÍCH!', text: `${e.winners.map(nameOf).join(' & ')} thắng ván này`, kind: 'uno' } : null;
    default:
      return null;
  }
}

export function problemText(problem, nameOf, me) {
  if (problem === 'none') return 'Hết rào rồi';
  if (problem?.shut) return `Bịt kín đường của ${problem.shut === me ? 'chính bạn' : nameOf(problem.shut)}, phải chừa 1 lối`;
  return problem ? 'Vướng rào khác' : '';
}
