import { DOOR, STABLE, slotOf } from '../../shared/ludoRules.js';

/** short: fits under the icon on a phone */
export const SKILL_INFO = {
  shield: { icon: '🛡️', name: 'Khiên', short: 'Khiên', about: '1 ngựa không bị đá trong 3 lượt' },
  double: { icon: '⏩', name: 'Gấp đôi', short: 'Gấp đôi', about: 'Lần đổ này đi gấp đôi số ô' },
  choose: { icon: '🎯', name: 'Chọn số', short: 'Chọn số', about: 'Tự chọn số từ 1 đến 6' },
  leap: { icon: '🦘', name: 'Nhảy qua', short: 'Nhảy', about: 'Lần đổ này được nhảy qua đầu ngựa khác' },
};

const setAt = (list, i, value) => list.map((v, k) => (k === i ? value : v));

/** The board right after one event; the last one is followed by the real view from the server. */
export function applyLudoEvent(view, e, final) {
  if (!view) return final;
  switch (e.t) {
    case 'roll':
      return { ...view, turn: e.by, phase: 'roll', die: e.die, using: e.using };
    case 'move':
      return { ...view, horses: { ...view.horses, [e.id]: setAt(view.horses[e.id], e.i, e.to) } };
    case 'kick':
      return { ...view, horses: { ...view.horses, [e.id]: setAt(view.horses[e.id], e.i, STABLE) } };
    case 'skill': {
      const skills = [...view.skills[e.by]];
      skills.splice(skills.indexOf(e.skill), 1);
      return {
        ...view,
        skills: { ...view.skills, [e.by]: skills },
        shields: e.skill === 'shield' ? { ...view.shields, [e.id]: setAt(view.shields[e.id], e.i, 3) } : view.shields,
        using: e.skill === 'shield' ? view.using : e.skill,
      };
    }
    case 'gift':
      return { ...view, skills: { ...view.skills, [e.by]: [...view.skills[e.by], e.skill] } };
    case 'quit':
      return { ...view, quit: { ...view.quit, [e.who]: 'left' }, horses: final.horses };
    default:
      return view;
  }
}

/** What the table says about an event, or null. */
export function ludoShout(e, nameOf, me) {
  switch (e.t) {
    case 'kick':
      return { big: 'ĐÁ!', text: `${nameOf(e.by)} đá ngựa của ${nameOf(e.id)} về chuồng`, kind: e.id === me ? 'bad' : 'uno' };
    case 'stuck':
      return { text: `${nameOf(e.by)} không có ngựa nào đi được` };
    case 'skill':
      return { text: `${nameOf(e.by)} dùng phép ${SKILL_INFO[e.skill].icon} ${SKILL_INFO[e.skill].name}` };
    case 'gift':
      return { text: `${nameOf(e.by)} nhặt được ${SKILL_INFO[e.skill].icon} ${SKILL_INFO[e.skill].name}` };
    case 'home':
      return { big: 'VỀ ĐÍCH!', text: `${nameOf(e.by)} xong hết ngựa, giờ đi ngựa của đồng đội`, kind: 'uno' };
    case 'win':
      return e.how === 'win' ? { big: 'VỀ ĐÍCH!', text: `${e.winners.map(nameOf).join(' & ')} thắng ván này`, kind: 'uno' } : null;
    case 'timeout':
      return { text: `⏱ ${nameOf(e.by)} hết giờ (${e.count}/3)` };
    case 'quit':
      return { text: `${nameOf(e.who)} rời ván` };
    default:
      return null;
  }
}

/** Short enough for a button on a phone. */
export function moveLabel(move, nameOf) {
  const { from, to, kick } = move;
  if (kick) return `${from === STABLE ? 'Ra quân, đá' : 'Đá'} ${nameOf(kick.id)}`;
  if (from === STABLE) return 'Ra quân';
  if (to > DOOR) return `Lên ô ${slotOf(to)}`;
  return to === DOOR ? 'Tới cửa chuồng' : `Đi ${to - from} ô`;
}

export function ludoHint(view, me, nameOf, { tries, isTouch, riding }) {
  if (view.phase === 'over') return '';
  if (view.turn !== me) return `Lượt của ${nameOf(view.turn)}`;
  const press = isTouch ? '' : ' (phím Space)';
  if (view.phase === 'move') return `${view.die}! Chọn ngựa để đi${isTouch ? '' : ' (phím 1–4)'}`;
  if (view.using) return `Phép đã sẵn sàng, đổ xúc xắc đi!`;
  if (tries > 0) return `Còn ${3 - tries} lần đổ để ra quân${press}`;
  return `${riding ? 'Đổ xúc xắc đi ngựa của đồng đội' : 'Tới lượt bạn, đổ xúc xắc'}${press}`;
}
