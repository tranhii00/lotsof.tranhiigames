// "Trúng đâu đau đó": what a hit does to each part, falling over, getting up, shooting from the ground
import { describe, expect, it } from 'vitest';
import { ARROWS, PERCHES, SPECIAL_IDS, arrowIndex } from '../shared/archerData.js';
import {
  HAND_BOW,
  HEAD,
  HEAD_R,
  HIP,
  KEY_JUMP,
  KEY_LEFT,
  KEY_RIGHT,
  KNEE_FRONT,
  NECK,
  STEP_S,
  TUNE,
  createArcherState,
  maxPull,
  packArchers,
  setInput,
  setupOf,
  shoot,
  stepArchers,
  unpackArchers,
} from '../shared/archerRules.js';
import { playBot } from '../shared/archerBot.js';

const duel = (options = {}) => {
  const roster = ['a', 'b'].map((id) => ({ id, team: id, name: id }));
  const s = createArcherState({ mode: 'duel', roster, seed: 3, wind: false, gifts: false, perch: 'choi', ...options });
  while (s.phase !== 'fight') stepArchers(s);
  return s;
};
const steps = (s, n, each) => {
  const out = [];
  for (let i = 0; i < n; i++) {
    each?.(s);
    out.push(...stepArchers(s));
  }
  return out;
};
const seconds = (n) => Math.round(n / STEP_S);
/** An arrow that flies towards a point of p at this angle, `back` units before it. */
function shotAt(s, p, point, { angle = 0, speed = 22, back = 1.6, type = 0, shift = 0 } = {}) {
  const [dx, dy] = [Math.cos(angle), Math.sin(angle)];
  const x = p.p[point * 2] - dy * shift;
  const y = p.p[point * 2 + 1] + dx * shift;
  s.arrows.push({ id: 900 + s.arrows.length, by: 'a', team: 'a', type, x: x - dx * back, y: y - dy * back, vx: dx * speed, vy: dy * speed, age: 0.1, dmg: TUNE.DAMAGE, knock: ARROWS[type].knock, head: 1 });
}
const hitOn = (s, p, point, more, n = 14) => {
  shotAt(s, p, point, more);
  return steps(s, n);
};
const laidDown = (options) => {
  const s = duel(options);
  const [, b] = s.puppets;
  hitOn(s, b, HEAD);
  expect(b.state).toBe('down');
  return [s, b];
};

describe('Rối Gỗ: trúng đâu đau đó', () => {
  it('tên bay vào đầu thì tính là trúng đầu, dù có cánh tay giơ ngang trước mặt', () => {
    const zones = {};
    for (let n = 0; n < 240; n++) {
      const s = duel({ perch: ['choi', 'rua', 'du'][n % 3], seed: 1 + (n % 5) });
      const [, b] = s.puppets;
      setInput(s, 'b', { a: Math.PI - 0.25 + ((n % 7) - 3) * 0.15, d: n % 2 === 0, p: 1 });
      steps(s, 24);
      // From every side, and not only at the very middle of the face
      const out = hitOn(s, b, HEAD, { angle: ((n % 25) - 12) * 0.06, shift: ((n % 9) - 4) * 0.05 * HEAD_R * 4 * 0.9 });
      const zone = out.find((e) => e.k === 'hit')?.zone || 'miss';
      zones[zone] = (zones[zone] || 0) + 1;
    }
    expect(zones).toEqual({ head: 240 });
  });

  it('đang nằm dưới đất bị bắn vào đầu vẫn tính là trúng đầu', () => {
    for (let seed = 1; seed < 12; seed++) {
      const [s, b] = laidDown({ seed });
      steps(s, 30);
      if (b.state !== 'down') continue; // This one rolled into the water
      const out = hitOn(s, b, HEAD, { angle: -Math.PI / 2 }); // From above, where nothing is in the way
      expect(out.find((e) => e.k === 'hit').zone).toBe('head');
    }
  });

  it('trúng đầu thì ngã ngửa và choáng', () => {
    const s = duel();
    const [, b] = s.puppets;
    const before = b.p[HEAD * 2] - b.p[HIP * 2];
    const out = hitOn(s, b, HEAD);
    expect(out.some((e) => e.k === 'fall' && e.id === 'b')).toBe(true);
    expect(b.dizzy).toBeGreaterThan(0);
    steps(s, 12);
    expect(b.p[HEAD * 2] - b.p[HIP * 2]).toBeGreaterThan(before + 0.15); // The arrow came from the left
  });

  it('trúng tay thì tay rũ xuống, kéo cung yếu hoặc chậm đi, một lúc sau mới khỏi', () => {
    const s = duel();
    const [, b] = s.puppets;
    const level = b.p[HAND_BOW * 2 + 1];
    b.sore[0] = TUNE.SORE_S;
    steps(s, 24);
    expect(b.p[HAND_BOW * 2 + 1]).toBeLessThan(level - 0.12);
    expect(shoot(s, 'b', Math.PI, 1)).toBe(false);
    const drawn = (sore) => {
      const t = duel();
      const p = t.puppets[1];
      p.sore = sore.map((v) => v * (TUNE.SORE_S - TUNE.LIMP_S - 0.01));
      steps(t, seconds(0.5), () => setInput(t, 'b', { d: true, p: 1 }));
      return p.pull;
    };
    const [well, bow, string] = [drawn([0, 0, 0, 0]), drawn([1, 0, 0, 0]), drawn([0, 1, 0, 0])];
    expect(bow).toBeLessThan(well * 0.75);
    expect(string).toBeCloseTo(0.75, 1);
    steps(s, seconds(TUNE.SORE_S));
    expect(b.sore).toEqual([0, 0, 0, 0]);
    expect(maxPull(b)).toBeGreaterThanOrEqual(1);
  });

  it('trúng chân nhẹ thì đi khập khiễng, trúng lần nữa thì sụm', () => {
    const s = duel();
    const [, b] = s.puppets;
    expect(hitOn(s, b, KNEE_FRONT, { speed: 14 }).some((e) => e.k === 'fall')).toBe(false);
    expect(b.sore[2] + b.sore[3]).toBeGreaterThan(0);
    const walked = (p, state) => {
      const from = p.ox;
      setInput(state, 'b', { k: KEY_LEFT });
      steps(state, 20);
      setInput(state, 'b', { k: 0 });
      return Math.abs(p.ox - from);
    };
    const well = duel();
    expect(walked(b, s)).toBeLessThan(walked(well.puppets[1], well) * 0.8);
    expect(hitOn(s, b, KNEE_FRONT, { speed: 14 }).some((e) => e.k === 'fall')).toBe(true);
  });

  it('một mũi tên thường trúng thân thì chỉ loạng choạng, không ngã', () => {
    const s = duel();
    expect(hitOn(s, s.puppets[1], HIP, { angle: 0.1 }, 60).some((e) => e.k === 'fall')).toBe(false);
  });
});

describe('Rối Gỗ: ngã rồi đứng lên', () => {
  it('bấm nhảy là đứng dậy, bấm sớm cũng được nhớ, và không nhảy luôn một cái', () => {
    const [s, b] = laidDown();
    setInput(s, 'b', { k: KEY_JUMP }); // Still dizzy
    const out = steps(s, seconds(1.4));
    expect(out.some((e) => e.k === 'up' && e.id === 'b')).toBe(true);
    expect(out.some((e) => e.k === 'jump')).toBe(false);
    expect(b.state).toBe('up');
  });

  it('giữ phím nhảy từ trước lúc ngã thì chưa tính là muốn đứng lên', () => {
    const s = duel();
    const [, b] = s.puppets;
    Object.assign(b, { keys: KEY_JUMP, jumpHeld: true });
    hitOn(s, b, HEAD);
    steps(s, seconds(1.4));
    expect(b.state).toBe('down');
  });

  it('không bấm gì thì nằm một lúc rồi cũng tự dậy, ở mọi chỗ đứng', () => {
    let up = 0;
    for (const perch of Object.keys(PERCHES)) {
      for (let seed = 1; seed < 5; seed++) {
        const [s, b] = laidDown({ perch, seed });
        const out = steps(s, seconds(9));
        expect(b.state, perch).toBe('up');
        if (out.some((e) => e.k === 'up')) up++;
      }
    }
    expect(up).toBeGreaterThan(12); // Not all of them by way of the water
  });

  it('nằm dưới đất thì lăn được sang hai bên', () => {
    const moved = (key) => {
      const [s, b] = laidDown({ perch: 'mai', seed: 2 });
      steps(s, 60);
      setInput(s, 'b', { k: key });
      const from = b.p[HIP * 2] - s.floors[b.perch].x;
      steps(s, 30);
      return b.p[HIP * 2] - s.floors[b.perch].x - from;
    };
    expect(moved(KEY_RIGHT) - moved(KEY_LEFT)).toBeGreaterThan(0.5);
  });

  it('nằm cũng bắn được, tay giương cung về đúng hướng', () => {
    const [s, b] = laidDown();
    const aim = Math.PI - 0.4;
    steps(s, seconds(1.9), () => setInput(s, 'b', { a: aim, p: 1, d: true }));
    expect(b.state).toBe('down');
    expect(b.pull).toBeGreaterThan(0.5);
    const real = Math.atan2(b.p[HAND_BOW * 2 + 1] - b.p[NECK * 2 + 1], b.p[HAND_BOW * 2] - b.p[NECK * 2]);
    expect(Math.abs(Math.atan2(Math.sin(real - aim), Math.cos(real - aim)))).toBeLessThan(0.35);
    expect(shoot(s, 'b', aim, 1)).toBe(true);
    expect(s.arrows.at(-1).by).toBe('b');
  });

  it('vừa đứng dậy thì khó bị quật ngã lại ngay', () => {
    const s = duel();
    const [, b] = s.puppets;
    b.fresh = TUNE.FRESH_S;
    b.sore = [0, 0, 0, 0];
    expect(hitOn(s, b, KNEE_FRONT, {}, 10).some((e) => e.k === 'fall')).toBe(false);
  });

  it('máy cũng biết tự bò dậy, trận nào cũng xong', () => {
    let falls = 0;
    let ups = 0;
    for (let seed = 1; seed <= 25; seed++) {
      const roster = ['a', 'b'].map((id) => ({ id, team: id, name: id, skill: { err: 0.045, react: 0.5 } }));
      const s = createArcherState({ mode: 'duel', roster, seed, target: 1 });
      const out = steps(s, seconds(80), () => s.puppets.forEach((p) => playBot(s, p)));
      falls += out.filter((e) => e.k === 'fall').length;
      ups += out.filter((e) => e.k === 'up').length;
      expect(s.phase).toBe('over');
      expect(s.puppets.every((p) => p.p.every(Number.isFinite))).toBe(true);
    }
    expect(falls).toBeGreaterThan(25);
    expect(ups).toBeGreaterThan(10);
  });
});

describe('Rối Gỗ: tên đặc biệt chung cho cả sân', () => {
  it('mỗi ván bốc một loại, ai cũng giống nhau, không trùng ván trước', () => {
    const s = createArcherState({ mode: 'duel', roster: ['a', 'b', 'c'].map((id) => ({ id, team: id, name: id })), seed: 9, target: 5 });
    const seen = [];
    for (let round = 1; round <= 6; round++) {
      expect(s.round).toBe(round);
      expect(SPECIAL_IDS).toContain(s.special);
      expect(s.puppets.map((p) => p.special)).toEqual(Array(3).fill(arrowIndex(s.special)));
      expect(setupOf(s).special).toBe(arrowIndex(s.special));
      expect(s.special).not.toBe(seen.at(-1));
      seen.push(s.special);
      s.phase = 'end';
      s.winner = null;
      s.phaseLeft = 0;
      stepArchers(s);
    }
    expect(new Set(seen).size).toBeGreaterThan(2);
  });

  it('chơi vượt đợt cũng vậy, cả nhóm cùng một loại', () => {
    const s = createArcherState({ mode: 'waves', roster: ['x', 'y'].map((id) => ({ id, team: 'P', name: id })), seed: 4 });
    for (let i = 0; i < 4; i++) {
      const people = s.puppets.filter((p) => p.team === 'P');
      expect(people.map((p) => p.special)).toEqual([arrowIndex(s.special), arrowIndex(s.special)]);
      const last = s.special;
      Object.assign(s, { phase: 'bless', phaseLeft: 0, offers: {} });
      stepArchers(s);
      expect(s.special).not.toBe(last);
    }
  });

  it('chỗ đau và choáng đi kèm trong gói tin', () => {
    const s = duel();
    s.puppets[1].sore = [0, 3, 0, 1];
    s.puppets[1].dizzy = 0.4;
    const [a, b] = unpackArchers(packArchers(s)).puppets;
    expect(a).toMatchObject({ sore: 0, dizzy: false });
    expect(b).toMatchObject({ sore: 0b1010, dizzy: true });
  });
});
