// What the billiard screen says: whose turn it is, what to hit, what just happened.
import {
  GROUP_LABELS,
  TIMEOUTS_TO_LOSE,
  groupOf,
  legalTargets,
  rankLabel,
  teamGroup,
} from '../../shared/poolRules.js';
import { CAROM_NAMES } from './poolLook.js';

const FOULS = {
  no_hit: 'không chạm bi',
  wrong_ball: 'chạm sai bi',
  scratch: 'bi cái rơi lỗ',
  weak_break: 'phá bi nhẹ quá',
  no_rail: 'không chạm băng',
};

const RACK_TEXT = {
  eight: 'Đánh rơi bi 8 đúng luật.',
  eight_early: 'Đối phương đánh rơi bi 8 quá sớm.',
  eight_foul: 'Đối phương phạm lỗi khi đánh bi 8.',
  nine: 'Bi 9 đã vào lỗ.',
  cards: 'Hết bài đầu tiên.',
};

export const nameIn = (players, me) => (id) => (id === me ? 'Bạn' : players?.[id]?.name || 'Người chơi');

/** For the one-line messages, which must fit a phone. */
const brief = (name) => (name.length > 12 ? `${name.slice(0, 11).trimEnd()}…` : name);

const listNames = (names) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} và ${names.at(-1)}`);

/** One line about the current turn. */
export function turnHint(view, me, players) {
  if (!view) return '';
  const name = nameIn(players, me);
  if (view.quit?.[me]) return `Lượt của ${name(view.turn)}`;
  if (view.turn !== me) return `Lượt của ${name(view.turn)}`;
  const { mode } = view;
  if (view.breaking) return 'Lượt của bạn: phá bi thật mạnh!';
  if (mode === 'carom') {
    const { cushions } = view.settings;
    return `Bi ${CAROM_NAMES[view.cueId]} của bạn: chạm 2 bi kia${cushions > 0 ? ` sau ít nhất ${cushions} băng` : ''}`;
  }
  const start = view.ballInHand ? 'Kéo bi cái để đặt — ' : 'Lượt của bạn: ';
  if (mode === 'nine') return `${start}chạm bi ${legalTargets(view, me)[0]} trước`;
  if (mode === 'cards') return `${start}đánh rơi bi có trong bài`;
  const group = teamGroup(view, view.teams[me]);
  if (!group) return `${start}bi nào cũng được, trừ bi 8`;
  return legalTargets(view, me)[0] === 8 && !view.balls.some((b) => groupOf(b.id) === group)
    ? `${start}đánh bi 8 để thắng!`
    : `${start}đánh ${GROUP_LABELS[group]}`;
}

/**
 * Only what the table does not show by itself: a hit, a miss or a ball going down needs no words.
 * @returns { tone: 'good'|'bad'|'info', title, text, big? } or null. Big ones are for the end of a rack.
 */
export function describeResult(result, view, me, players) {
  const name = nameIn(players, me);
  const by = name(result.by);

  if (result.rackEnd) {
    const { winners, how, over } = result.rackEnd;
    const won = winners.includes(me);
    return {
      big: true,
      tone: won ? 'good' : 'info',
      title: `${listNames(winners.map(name))} thắng ${over ? 'trận' : 'ván này'}!`,
      text: RACK_TEXT[how] || '',
    };
  }

  if (view.mode === 'carom') return null; // The cushion counter and the score tell it

  if (result.foul) {
    return { tone: 'bad', title: `${brief(by)} phạm lỗi`, text: `${FOULS[result.foul]}${result.drew ? ', +1 lá' : ''}` };
  }

  if (result.notes.includes('groups')) {
    const id = view.teams[me] ? me : result.by; // Spectators have no balls of their own
    return { tone: 'info', title: `${name(id)} đánh ${GROUP_LABELS[teamGroup(view, view.teams[id])]}`, text: '' };
  }
  if (result.notes.includes('eight_respot')) return { tone: 'info', title: 'Bi 8 được đặt lại', text: '' };

  if (view.mode === 'cards' && result.potted.length > 0) {
    const shed = Object.entries(result.shed || {});
    if (shed.length === 0) return null;
    const ranks = [...new Set(shed.flatMap(([, cards]) => cards.map((c) => c.n)))].sort((a, b) => a - b).map(rankLabel);
    return { tone: result.shed[me] ? 'good' : 'info', title: `${listNames(shed.map(([id]) => name(id)))} bỏ lá ${ranks.join(', ')}`, text: '' };
  }
  return null;
}

export function describeNotice(last, me, players) {
  if (!last) return null;
  const by = nameIn(players, me)(last.by);
  if (last.type === 'timeout') {
    return { tone: 'bad', title: `${by} hết giờ (${last.count}/${TIMEOUTS_TO_LOSE})`, text: `${TIMEOUTS_TO_LOSE} lần liên tiếp là thua` };
  }
  return { tone: 'info', title: `${by} đã rút khỏi trận`, text: '' };
}
