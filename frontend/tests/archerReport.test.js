// Faults that a test report found in "Rối Gỗ Bắn Cung"
import { describe, expect, it } from 'vitest';
import { ARROWS, BLESSINGS, BLESSING_IDS, PERCHES, arrowIndex } from '../shared/archerData.js';
import { HIP, KEY_JUMP, KEY_LEFT, KEY_RIGHT, STEP_S, TUNE, createArcherState, setInput, stepArchers } from '../shared/archerRules.js';
import { GAME_TYPES } from '../shared/protocol.js';
import { buildResultModal } from '../src/state/gameReducer.js';
import { heightsFor } from '../src/utils/archerLevels.js';
import { ArcherTimeline, LocalSource } from '../src/utils/archerSource.js';
import { tiltAim } from '../src/utils/archerAim.js';

const duel = (options = {}) => {
  const roster = ['a', 'b'].map((id) => ({ id, team: id, name: id }));
  const s = createArcherState({ mode: 'duel', roster, seed: 3, wind: false, gifts: false, perch: 'choi', ...options });
  while (s.phase !== 'fight') stepArchers(s);
  return s;
};
const steps = (s, n) => {
  const out = [];
  for (let i = 0; i < n; i++) out.push(...stepArchers(s));
  return out;
};
/** An arrow that hits the chest of p in the next step. */
const aimed = (p, by, type = 0, more = {}) => ({ id: 900, by, team: by, type, x: p.p[HIP * 2] - 0.4, y: p.p[HIP * 2 + 1] + 0.25, vx: 20, vy: 0, age: 0.1, dmg: 30, knock: ARROWS[type].knock, head: 1, ...more });

describe('Rối Gỗ: lỗi trong báo cáo', () => {
  it('khiên đỡ trọn một mũi Tên Pháo, kể cả vụ nổ', () => {
    const s = duel();
    const [, b] = s.puppets;
    b.shield = 1;
    s.arrows.push(aimed(b, 'a', arrowIndex('phao')));
    const out = steps(s, 3);
    expect(out.filter((e) => e.k === 'blast')).toHaveLength(1);
    expect(out.filter((e) => e.k === 'ward')).toHaveLength(1);
    expect(b).toMatchObject({ shield: 0, hp: b.maxHp, state: 'up' });
  });

  it('đang đi mà thả phím sát mép, đứng dưới đất hay đang nhảy, thì không trượt khỏi chỗ đứng', () => {
    for (const perch of ['choi', 'cot']) {
      for (const jump of [0, KEY_JUMP]) {
        for (const [key, dir] of [[KEY_LEFT, -1], [KEY_RIGHT, 1]]) {
          const s = duel({ perch });
          const [a] = s.puppets;
          a.ox = (PERCHES[perch].w - 0.2) * dir;
          a.vx = TUNE.WALK * dir;
          setInput(s, 'a', { k: key | jump });
          steps(s, 1);
          setInput(s, 'a', { k: 0 });
          expect(steps(s, 90).some((e) => e.k === 'fall' && e.id === 'a')).toBe(false);
        }
      }
    }
  });

  it('bị hất mạnh thì vẫn văng khỏi chỗ đứng', () => {
    const s = duel({ perch: 'cot' });
    const [, b] = s.puppets;
    s.arrows.push(aimed(b, 'a', arrowIndex('da')));
    expect(steps(s, 90).some((e) => e.k === 'fall' && e.id === 'b')).toBe(true);
  });

  it('có đủ mọi món quà rồi thì không bắt chờ 15 giây', () => {
    const s = createArcherState({ mode: 'waves', roster: [{ id: 'me', team: 'P', name: 'me' }], seed: 4 });
    const [me] = s.puppets;
    for (const id of BLESSING_IDS) me.blessings[id] = BLESSINGS[id].max;
    while (s.phase !== 'fight') stepArchers(s);
    for (const p of s.puppets) if (p.team === 'E') Object.assign(p, { hp: 0, state: 'dead' });
    let n = 0;
    while (s.wave === 1 && n < 60 * 20) {
      stepArchers(s);
      n++;
    }
    expect(n * STEP_S).toBeLessThan(4);
  });

  it('sang đợt mới mỗi người về đúng chỗ của mình, không đứng nhờ chỗ đối thủ hay chung một chỗ', () => {
    const s = createArcherState({ mode: 'waves', roster: ['x', 'y'].map((id) => ({ id, team: 'P', name: id })), seed: 4 });
    const home = s.puppets.slice(0, 2).map((p) => s.perches[p.perch].x);
    s.puppets[0].perch = 2; // Landed on the perch of a foe
    s.puppets[1].perch = 0; // And this one where the first one stood
    s.phase = 'bless';
    s.phaseLeft = 0;
    s.offers = {};
    stepArchers(s);
    expect(s.wave).toBe(2);
    expect(s.puppets.slice(0, 2).map((p) => s.perches[p.perch].x)).toEqual(home);
  });

  it('tên xuyên qua đèn trời vẫn trúng người đứng ngay sau đèn', () => {
    const s = duel();
    const [, b] = s.puppets;
    const arrow = aimed(b, 'a');
    s.arrows.push(arrow);
    s.lanterns.push({ id: 901, gift: 'mau', x: arrow.x + 0.02, y: arrow.y, age: 0, sway: 0 });
    const out = steps(s, 1); // Both lie on the way of this one step
    expect(out.some((e) => e.k === 'gift')).toBe(true);
    expect(out.some((e) => e.k === 'hit' && e.id === 'b')).toBe(true);
  });

  it('vừa trồi lên khỏi nước thì tên bay xuyên qua: không mất khiên, không bị hất, không hiện số', () => {
    const s = duel();
    const [, b] = s.puppets;
    Object.assign(b, { safe: 1, shield: 1 });
    s.arrows.push(aimed(b, 'a'), aimed(b, 'a', arrowIndex('phao'), { id: 902 }));
    const out = steps(s, 3);
    expect(out.filter((e) => ['hit', 'hurt', 'ward'].includes(e.k))).toEqual([]);
    expect(b).toMatchObject({ shield: 1, hp: b.maxHp });
  });

  it('nhảy lúc gần hết hơi thì thanh hơi không xuống dưới 0', () => {
    const s = duel();
    const [a] = s.puppets;
    a.stamina = 12.5;
    setInput(s, 'a', { k: KEY_JUMP });
    expect(steps(s, 1).some((e) => e.k === 'jump')).toBe(true);
    expect(a.stamina).toBeGreaterThanOrEqual(0);
  });

  it('bị vụ nổ hất xuống nước mà gục thì tính công cho người bắn', () => {
    const s = duel();
    const [, b] = s.puppets;
    b.hp = 45;
    s.arrows.push(aimed(b, 'a', arrowIndex('phao'), { x: b.p[HIP * 2] - 0.9, y: b.p[HIP * 2 + 1] - 1.6, vy: 0, vx: 1, dmg: 0 }));
    s.arrows.at(-1).y = s.floors[b.perch].y - 0.1; // Goes off at the edge of the perch, beside the puppet
    s.arrows.at(-1).x = s.floors[b.perch].x - PERCHES.choi.w - 0.01;
    steps(s, 4);
    expect(b.hp).toBeLessThan(45);
    expect(b.lastBy).toBe('a');
  });

  it('ngắm bằng phím mũi tên dừng ở phương thẳng đứng, không giật qua lại', () => {
    for (const [from, up, end] of [[1.4, 1, Math.PI / 2], [1.8, 1, Math.PI / 2], [-1.4, -1, -Math.PI / 2], [-1.8, -1, -Math.PI / 2], [4.5, -1, (3 * Math.PI) / 2]]) {
      let aim = from;
      const side = Math.cos(aim) >= 0;
      for (let i = 0; i < 100; i++) {
        const next = tiltAim(aim, up, 0.02);
        expect(Math.cos(next) >= 0).toBe(side);
        aim = next;
      }
      expect(Math.abs(aim - end)).toBeLessThan(0.01);
    }
  });

  it('đổi đợt: hình và việc xảy ra trong đó luôn tới cùng lúc', () => {
    const t = new ArcherTimeline();
    const pack = (time, r) => ({ r, t: time, h: 0, l: 0, f: 0, pts: 0, p: [], a: [], g: [] });
    t.push(pack(1000, 1));
    t.push(pack(1017, 2), [{ k: 'setup', setup: { rev: 2 } }]);
    t.clock = 1.017 - 5e-7; // Rounding of the clock
    const [setup] = t.due();
    expect(t.sample().rev).toBe(setup ? 2 : 1);
  });

  it('hết giờ mới có quà thì bảng quà đóng lại trước khi đợt mới bắt đầu', () => {
    const src = new LocalSource({ mode: 'waves', roster: [{ id: 'me', team: 'P', name: 'me' }], seed: 4 }, 'me');
    src.state.phase = 'end';
    src.state.phaseLeft = 0;
    src.state.winner = 'P';
    const seen = [];
    for (let i = 0; i < 60 * 17 && src.state.wave === 1; i++) seen.push(...src.step(STEP_S));
    for (let i = 0; i < 5; i++) seen.push(...src.step(STEP_S));
    const kinds = seen.filter((e) => e.k === 'offers' || e.k === 'setup').map((e) => e.k);
    // The screens close the window on 'setup', so nothing may reopen it afterwards
    expect(kinds.at(-1)).toBe('setup');
  });

  it('người xem trận chơi chung thấy cả nhóm qua mấy đợt, không phải "Trận hòa"', () => {
    const result = { gameType: GAME_TYPES.PUPPET_ARCHERS, stats: { coop: true, waves: 7, points: 1200 }, myId: 'z', spectating: true };
    expect(buildResultModal(result).title).toBe('Qua 7 đợt!');
  });

  it('chỗ đứng chỉ cho chọn những độ cao có thật', () => {
    expect(heightsFor('choi')).toEqual(['thap', 'vua', 'cao']);
    expect(heightsFor('may')).toEqual(['vua', 'cao']);
    expect(heightsFor('be')).toEqual([]);
  });
});
