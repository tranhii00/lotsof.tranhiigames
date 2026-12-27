import { describe, expect, it } from 'vitest';
import { BLESSING_IDS, FOES, PERCHES, STANCES, normalizeArcherPicks } from '../shared/archerData.js';
import { aimAngle, playBot } from '../shared/archerBot.js';
import {
  BONES,
  HIP,
  STEP_S,
  TUNE,
  arrowSpeed,
  createArcherState,
  packArchers,
  pickBlessing,
  poseOf,
  removeArcher,
  saveHeroes,
  setInput,
  shoot,
  stepArchers,
  unpackArchers,
} from '../shared/archerRules.js';
import { LEVELS, customScript, scriptOf, starsFor } from '../src/utils/archerLevels.js';
import { ArcherTimeline, LocalSource, RemoteSource } from '../src/utils/archerSource.js';
import { cleanArcher } from '../src/utils/archerStore.js';

const person = (id, team = id) => ({ id, team, name: id, avatar: 'fox', stance: 0, special: 'phao' });
const duel = (ids = ['a', 'b'], more = {}) => createArcherState({ mode: 'duel', seed: 7, roster: ids.map((id) => person(id)), wind: false, gifts: false, perch: 'choi', ...more });
const run = (state, seconds, each) => {
  const events = [];
  for (let i = 0; i < seconds / STEP_S; i++) {
    each?.(state);
    events.push(...stepArchers(state));
  }
  return events;
};
const get = (state, id) => state.puppets.find((p) => p.id === id);

/** Draws fully and shoots at the chest of the other one. */
function fire(state, id, at) {
  const p = get(state, id);
  const t = get(state, at);
  run(state, 0.8, () => {
    const dx = t.p[2] - p.p[8];
    const a = aimAngle(dx, t.p[3] - 0.2 - p.p[9], arrowSpeed(1, p.stance));
    setInput(state, id, { a, p: 1, d: true });
  });
  return shoot(state, id, p.aim, 1);
}

describe('Rối Gỗ Bắn Cung: luật', () => {
  it('đứng yên thì không tự ngã, ở mọi thế và mọi chỗ đứng', () => {
    for (let s = 0; s < STANCES.length; s++) {
      for (const perch of Object.keys(PERCHES)) {
        const state = duel(['a', 'b'], { perch });
        for (const p of state.puppets) p.stance = s;
        run(state, 12);
        expect(state.puppets.map((p) => p.state), `${STANCES[s].id} ${perch}`).toEqual(['up', 'up']);
        expect(state.puppets[0].hp).toBe(TUNE.HP);
      }
    }
  });

  it('xương không dãn trong mọi thế', () => {
    for (let s = 0; s < STANCES.length; s++) {
      for (const aim of [-0.6, 0, 0.9, 2.4, 3.6]) {
        const p = poseOf({ stance: s, aim, pull: 0.7 });
        for (const [i, j, len] of BONES) expect(Math.hypot(p[i * 2] - p[j * 2], p[i * 2 + 1] - p[j * 2 + 1])).toBeLessThan(len + 0.05);
      }
    }
  });

  it('không bắn được trước hiệu lệnh, bắn trúng thì mất máu', () => {
    const state = duel();
    expect(fire(state, 'a', 'b')).toBe(false);
    run(state, TUNE.READY_S);
    expect(fire(state, 'a', 'b')).toBe(true);
    const events = run(state, 2);
    expect(events.some((e) => e.k === 'hit' && e.id === 'b' && e.by === 'a')).toBe(true);
    expect(get(state, 'b').hp).toBeLessThan(TUNE.HP);
  });

  it('chạm nhẹ dây cung thì không ra tên', () => {
    const state = duel();
    run(state, 2.1);
    setInput(state, 'a', { d: true, p: 0.05 });
    run(state, 0.2);
    expect(shoot(state, 'a', 0, 0.05)).toBe(false);
    expect(state.arrows).toHaveLength(0);
  });

  it('tên đặc biệt cần đầy nộ và chỉ dùng được một lần', () => {
    const state = duel();
    run(state, 2.1);
    setInput(state, 'a', { x: true });
    expect(get(state, 'a').armed).toBe(false);
    get(state, 'a').rage = 100;
    setInput(state, 'a', { x: true });
    fire(state, 'a', 'b');
    expect(state.arrows.at(-1).type).toBe(1);
    expect(get(state, 'a').rage).toBeLessThan(5);
    expect(get(state, 'a').armed).toBe(false);
  });

  it('rơi xuống nước mất máu rồi leo lên lại', () => {
    const state = duel();
    run(state, 2.1);
    const a = get(state, 'a');
    a.vx = -9; // A mighty push
    const events = run(state, 5);
    expect(events.some((e) => e.k === 'splash' && e.id === 'a')).toBe(true);
    expect(a.hp).toBe(TUNE.HP - TUNE.SWIM_HP);
    expect(a.state).toBe('up');
  });

  it('không ai bắn thì nước dâng, round vẫn kết thúc', () => {
    const state = duel();
    const events = run(state, 100);
    expect(events.some((e) => e.k === 'roundEnd')).toBe(true);
  });

  it('người bỏ cuộc không có mặt ở round sau, ba người vẫn đấu tiếp', () => {
    const state = duel(['a', 'b', 'c'], { target: 1 });
    run(state, 3);
    removeArcher(state, 'b');
    expect(state.phase).toBe('fight');
    run(state, 0.1);
    expect(state.phase).toBe('fight');
    removeArcher(state, 'c');
    run(state, 5);
    expect(state.phase).toBe('over');
    expect(state.winner).toBe('a');
  });

  it('đủ điểm thì hết trận và điểm không cộng nữa', () => {
    const state = duel(['a', 'b'], { target: 1 });
    run(state, 3);
    removeArcher(state, 'b');
    const events = run(state, 10);
    expect(events.filter((e) => e.k === 'over')).toHaveLength(1);
    expect(state.scores.a).toBe(1);
  });
});

describe('Rối Gỗ Bắn Cung: đợt và quà', () => {
  const waves = (more) => createArcherState({ mode: 'waves', seed: 5, roster: [person('a', 'P'), person('b', 'P')], ...more });
  const clear = (state) => {
    for (const p of state.puppets) if (p.team === 'E') removeArcher(state, p.id);
  };

  it('qua đợt thì được chọn quà, chỉ chọn được món đang mời', () => {
    const state = waves();
    run(state, 2.1);
    clear(state);
    run(state, 2);
    expect(state.phase).toBe('bless');
    const offer = state.offers.a;
    expect(offer.options).toHaveLength(3);
    expect(pickBlessing(state, 'a', BLESSING_IDS.find((id) => !offer.options.includes(id)))).toBe(false);
    expect(pickBlessing(state, 'a', offer.options[1])).toBe(true);
    expect(pickBlessing(state, 'a', offer.options[2])).toBe(false);
    run(state, 1);
    expect(state.phase).toBe('bless'); // Chờ b
    pickBlessing(state, 'b', state.offers.b.options[0]);
    run(state, 1);
    expect(state.wave).toBe(2);
    expect(get(state, 'a').blessings[offer.options[1]]).toBe(1);
  });

  it('không chọn thì hết giờ máy chọn giúp', () => {
    const state = waves();
    run(state, 2.1);
    clear(state);
    run(state, TUNE.BLESSING_S + 4);
    expect(state.wave).toBe(2);
  });

  it('máy chủ khởi động lại thì chơi tiếp đợt đó với quà cũ', () => {
    const state = waves();
    run(state, 2.1);
    clear(state);
    run(state, TUNE.BLESSING_S + 4);
    const saved = saveHeroes(state);
    const again = waves({ wave: state.wave - 1, saved });
    expect(again.wave).toBe(state.wave);
    expect(get(again, 'a').blessings).toEqual(get(state, 'a').blessings);
    expect(again.points).toBe(state.points);
  });
});

describe('Rối Gỗ Bắn Cung: màn chơi một mình', () => {
  it('ải nào cũng dựng được và có người thắng được', () => {
    LEVELS.forEach((level, i) => {
      const state = createArcherState({ mode: 'stage', seed: 3 + i, map: level.map, script: scriptOf(i), roster: [{ ...person('me', 'P'), skill: { err: 0.03, react: 0.35 } }] });
      expect(state.puppets.length).toBe(1 + level.waves[0].foes.length);
      for (const foe of level.waves.flatMap((w) => w.foes)) {
        expect(FOES[foe.kind], level.name).toBeTruthy();
        if (foe.perch) expect(PERCHES[foe.perch], level.name).toBeTruthy();
      }
      run(state, 6);
      expect(state.puppets.every((p) => p.p.every(Number.isFinite))).toBe(true);
    });
  });

  it('hết trận thì sự kiện cuối vẫn tới được màn hình', () => {
    const source = new LocalSource({ mode: 'stage', seed: 1, script: LEVELS[0].waves, roster: [person('me', 'P')] }, 'me');
    for (let i = 0; i < 150; i++) source.step(1 / 60);
    removeArcher(source.state, source.state.puppets[1].id);
    const seen = [];
    for (let i = 0; i < 300; i++) seen.push(...source.step(1 / 60));
    expect(seen.filter((e) => e.k === 'over')).toEqual([{ k: 'over', winner: 'P' }]);
  });

  it('sao, trận tùy chỉnh và dữ liệu hỏng', () => {
    expect(starsFor(false, { hp: 100, maxHp: 100, heads: 3 })).toBe(0);
    expect(starsFor(true, { hp: 40, maxHp: 100, heads: 3 })).toBe(1);
    expect(starsFor(true, { hp: 50, maxHp: 100, heads: 0 })).toBe(2);
    expect(starsFor(true, { hp: 50, maxHp: 100, heads: 1 })).toBe(3);
    const clean = cleanArcher({ stars: ['x', 9, -1], custom: { perch: 'nope', count: 7 }, loadout: { stance: 99, special: 5 }, best: 4 });
    expect(clean.stars.slice(0, 3)).toEqual([0, 3, 0]);
    expect(clean.loadout.special).toBe('phao');
    for (const count of [1, 2, 3]) expect(customScript({ ...clean.custom, count })[0].foes).toHaveLength(count);
  });
});

describe('Rối Gỗ Bắn Cung: gói tin', () => {
  it('thế đứng và tên của từng người: chỉ nhận giá trị có thật, không ai bị thiếu', () => {
    const picks = normalizeArcherPicks(['a', 'b'], { a: { stance: 6, special: 'loc' }, b: { stance: 'x', special: 'bom' }, c: { stance: 1 } });
    expect(picks.a).toEqual({ stance: 6, special: 'loc' });
    expect(STANCES[picks.b.stance]).toBeTruthy();
    expect(picks.c).toBeUndefined();
  });

  it('trang bị ẩn lâu thì vẫn không mất sự kiện dựng round mới', () => {
    const state = duel();
    const line = new ArcherTimeline();
    line.push(packArchers(state), [{ k: 'setup', setup: 1 }, { k: 'plop', x: 1 }]);
    for (let i = 0; i < 90; i++) {
      run(state, 0.03);
      line.push(packArchers(state));
    }
    line.clock = line.latest;
    expect(line.due()).toEqual([{ k: 'setup', setup: 1 }]);
  });

  it('đóng gói rồi mở ra vẫn đúng, và không quá nặng', () => {
    const state = duel(['a', 'b', 'c', 'd']);
    for (const p of state.puppets) p.skill = { err: 0.05, react: 0.4 };
    run(state, 8, (s) => s.puppets.forEach((p) => playBot(s, p)));
    const pack = packArchers(state);
    expect(JSON.stringify(pack).length).toBeLessThan(1900);
    const view = unpackArchers(pack);
    state.puppets.forEach((p, i) => {
      expect(view.puppets[i].state).toBe(p.state);
      expect(view.puppets[i].p[HIP * 2]).toBeCloseTo(p.p[HIP * 2], 1);
    });
  });

  it('hình ở giữa hai gói tin nằm giữa hai vị trí', () => {
    const state = duel();
    const line = new ArcherTimeline();
    run(state, 2.1);
    setInput(state, 'a', { k: 2 });
    line.push(packArchers(state));
    const from = get(state, 'a').p[HIP * 2];
    run(state, 0.1);
    line.push(packArchers(state));
    const to = get(state, 'a').p[HIP * 2];
    line.clock = line.latest - 0.05;
    const mid = line.sample().puppets.find((_, i) => state.puppets[i].id === 'a').p[HIP * 2];
    expect(mid).toBeGreaterThan(Math.min(from, to) - 0.011);
    expect(mid).toBeLessThan(Math.max(from, to) + 0.011);
  });

  it('gửi phím ngay, đổi thế và lắp tên lần nào cũng gửi', () => {
    const sent = [];
    const source = new RemoteSource('a', { send: (m) => sent.push(m), fire: () => {} });
    source.input({ k: 2 });
    source.input({ k: 2 });
    expect(sent).toEqual([{ k: 2 }]);
    source.input({ x: true });
    source.input({ x: true });
    expect(sent.slice(1)).toEqual([{ x: true }, { x: true }]);
  });
});
