import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CRACKED, EMPTY, KEY_ITEM, KEY_JUMP, KEY_RIGHT, PANEL, SHAPES, SHOES, SPRING, STEP_S, TUNE,
  createRace, crossSection, isOver, makeCourse, mulberry32, normalizeShoes, packRunner, ranking, stepRace, stepRunner, unpackRunner,
} from '../shared/tunnelRules.js';
import { tunnelBotKeys } from '../shared/tunnelBot.js';
import { RemoteRace } from '../src/utils/tunnelSource.js';
import { cleanLantern, timeText } from '../src/utils/tunnelStore.js';
import { validateTunnelInput } from '../worker/validators.js';

const roster = (n) => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, shoe: 0 }));

/** A tunnel without holes, where single panels can be changed. */
function plain(shape = 0, { n = 1, last = false, change = () => {} } = {}) {
  const race = createRace({ roster: roster(n), seed: 5, shape, sections: 6, last, items: false });
  const { course } = race;
  for (let r = 0; r < (last ? 60 : course.end); r++) change(course.row(r).fill(PANEL), r);
  return race;
}
const run = (race, r, keys, steps) => {
  const out = [];
  for (let i = 0; i < steps; i++) stepRace(race, r, typeof keys === 'function' ? keys(i) : keys, out);
  return out;
};

describe('Đèn Kéo Quân: đường đua', () => {
  it('cùng hạt giống thì mọi máy ra cùng một đường, kể cả đường vô tận', () => {
    for (const sections of [8, 0]) {
      const [a, b] = [0, 1].map(() => makeCourse({ seed: 77, shape: 1, sections, hard: 0.4 }));
      b.row(250); // One device looks further ahead than the other
      for (let r = 0; r < 200; r++) expect([...a.row(r)]).toEqual([...b.row(r)]);
      expect(a.starts.slice(0, 5)).toEqual(b.starts.slice(0, 5));
    }
  });

  it('đầu mỗi đoạn là vòng ô kín, và chỗ quay lại sau khi rơi luôn có sàn', () => {
    for (let shape = 0; shape < SHAPES.length; shape++) {
      const c = makeCourse({ seed: 9 + shape, shape, sections: 20, hard: 0.7 });
      c.starts.forEach((row, i) => {
        for (let r = row; r < row + 3; r++) expect([...c.row(r)].includes(EMPTY)).toBe(false);
        expect(c.entries[i]).toBeLessThan(c.cols);
      });
    }
  });

  it('đường khó nhất vẫn chạy tới đích được', () => {
    for (let shape = 0; shape < SHAPES.length; shape++) {
      const race = createRace({ roster: roster(1), seed: 31 + shape, shape, sections: 8, hard: 0.85, items: false });
      const memo = {};
      const rng = mulberry32(1);
      const [r] = race.runners;
      for (let i = 0; i < 60 * 80 && !r.finish; i++) stepRace(race, r, tunnelBotKeys(race.world, r, memo, rng, { slip: 0 }), []);
      expect(r.finish).toBeGreaterThan(0);
      expect(r.falls).toBeLessThan(6);
    }
  });
});

describe('Đèn Kéo Quân: chạy và nhảy', () => {
  it('rẽ qua mép thì chạy tiếp trên vách bên, đi hết một vòng thì về chỗ cũ', () => {
    for (let shape = 0; shape < SHAPES.length; shape++) {
      const race = plain(shape);
      const [r] = race.runners;
      const seen = new Set();
      for (let i = 0; i < 400 && r.state === 'run'; i++) {
        stepRace(race, r, KEY_RIGHT, []);
        seen.add(r.f);
        expect(r.ground).toBe(1);
      }
      expect(seen.size).toBe(SHAPES[shape].sides);
    }
  });

  it('chuyển vách không làm nhân vật nhảy sang chỗ khác', () => {
    const race = plain(1);
    const [r] = race.runners;
    let [x, y] = crossSection(race.course, r.f, r.x, r.h);
    for (let i = 0; i < 260; i++) {
      stepRace(race, r, KEY_RIGHT | (i % 50 < 20 ? KEY_JUMP : 0), []);
      const [nx, ny] = crossSection(race.course, r.f, r.x, r.h);
      expect(Math.hypot(nx - x, ny - y)).toBeLessThan(0.4);
      [x, y] = [nx, ny];
    }
  });

  it('giữ nút nhảy thì bay xa hơn chạm nhẹ', () => {
    const length = (hold) => {
      const race = plain(0);
      const [r] = race.runners;
      run(race, r, 0, 90);
      const from = r.s;
      run(race, r, (i) => (i < hold ? KEY_JUMP : 0), 1);
      let n = 0;
      while (!r.ground && n < 200) stepRace(race, r, ++n < hold ? KEY_JUMP : 0, []);
      return r.s - from;
    };
    expect(length(30)).toBeGreaterThan(length(2) * 1.4);
  });

  it('rơi thì mất một lúc rồi quay lại đầu đoạn; đua trụ thì bị loại', () => {
    for (const last of [false, true]) {
      const race = plain(0, { last, change: (row, i) => i > 8 && i < 16 && row.fill(EMPTY) });
      const [r] = race.runners;
      const out = run(race, r, 0, 60 * 4);
      expect(out.some((e) => e.k === 'fall')).toBe(true);
      expect(out.some((e) => e.k === (last ? 'out' : 'back'))).toBe(true);
      if (last) expect(isOver(race)).toBe(true);
    }
  });

  it('rơi 3 lần ở một đoạn thì được đưa sang đoạn sau', () => {
    const race = plain(0, { change: (row, i) => i > 8 && i < 16 && row.fill(EMPTY) });
    const [r] = race.runners;
    const out = [];
    for (let i = 0; i < 60 * 20 && r.section === 0; i++) stepRace(race, r, 0, out);
    expect(out.filter((e) => e.k === 'fall')).toHaveLength(3);
    expect(out.filter((e) => e.k === 'back').map((e) => e.carried)).toEqual([false, false, true]);
    expect(r).toMatchObject({ section: 1, tries: 0, state: 'run' });
  });

  it('khiên cứu một lần rơi', () => {
    const race = plain(0, { change: (row, i) => i > 8 && i < 11 && row.fill(EMPTY) });
    const [r] = race.runners;
    r.shield = 1;
    const out = run(race, r, 0, 60 * 4);
    expect(out.filter((e) => e.k === 'saved')).toHaveLength(1);
    expect(r.falls).toBe(0);
  });

  it('ô nứt rụng sau khi bị giẫm, rụng với mọi người, rồi mọc lại; Hài Lông Vũ không làm vỡ', () => {
    const race = plain(0, { n: 2, change: (row, i) => i > 8 && i < 12 && row.fill(CRACKED) });
    const [a, b] = race.runners;
    a.x = 2.1; // In the middle of a lane: a foot on the line would stand on the panel beside it
    b.x = 2.1;
    run(race, a, 0, 150);
    expect(race.world.cracks.size).toBeGreaterThan(0);
    b.s = 15;
    b.tick = 150;
    expect(run(race, b, 0, 120).some((e) => e.k === 'fall')).toBe(true);
    const light = plain(0, { change: (row, i) => i > 8 && i < 12 && row.fill(CRACKED) });
    light.runners[0].shoe = SHOES.findIndex((s) => s.light);
    run(light, light.runners[0], 0, 200);
    expect(light.world.cracks.size).toBe(0);
  });

  it('trống bật ném sang vách đối diện', () => {
    for (let shape = 0; shape < SHAPES.length; shape++) {
      const race = plain(shape, { change: (row, i) => i === 9 && row.fill(SPRING) });
      const [r] = race.runners;
      const out = run(race, r, 0, 200);
      expect(out.some((e) => e.k === 'spring')).toBe(true);
      expect(r.f).toBe(SHAPES[shape].sides / 2);
      expect(r.falls).toBe(0);
    }
  });
});

describe('Đèn Kéo Quân: đồ và xếp hạng', () => {
  it('sét chỉ trúng người phía trước, báo trước rồi mới làm chậm', () => {
    const race = plain(0, { n: 3 });
    const [back, front, far] = race.runners;
    front.s = 20;
    back.s = 10;
    far.s = 4;
    back.item = 4;
    const out = run(race, back, KEY_ITEM, 1);
    expect(out.filter((e) => e.k === 'fx').map((e) => e.id)).toEqual(['p1']);
    run(race, front, 0, TUNE.WARN_TICKS - 1);
    expect(front.stun).toBe(0);
    run(race, front, 0, 1);
    expect(front.stun).toBeGreaterThan(0);
  });

  it('về trước xếp trước, chưa về thì xếp theo quãng đường; người bỏ cuộc không tính', () => {
    const race = plain(0, { n: 4 });
    const [a, b, c, d] = race.runners;
    Object.assign(a, { finish: 900 });
    Object.assign(b, { finish: 800 });
    c.s = 40;
    d.s = 60;
    race.gone.p3 = true;
    expect(ranking(race).map((r) => r.id)).toEqual(['p1', 'p0', 'p2']);
  });

  it('đua trụ: còn một người thì dừng, người trụ lâu hơn xếp trước', () => {
    const race = plain(0, { n: 3, last: true });
    const [a, b, c] = race.runners;
    Object.assign(a, { state: 'out', finish: 500 });
    c.tick = 700;
    expect(isOver(race)).toBe(false);
    Object.assign(b, { state: 'out', finish: 600 });
    expect(isOver(race)).toBe(true);
    expect(ranking(race).map((r) => r.id)).toEqual(['p2', 'p1', 'p0']);
  });
});

describe('Đèn Kéo Quân: hai đầu dây', () => {
  let now;
  beforeEach(() => {
    now = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
  });
  afterEach(() => vi.restoreAllMocks());

  it('gói tin giữ nguyên nhân vật', () => {
    const race = plain(1);
    const [r] = race.runners;
    run(race, r, KEY_RIGHT | KEY_JUMP, 70);
    const copy = unpackRunner(JSON.parse(JSON.stringify(packRunner(r))), { id: r.id, shoe: r.shoe, pace: r.pace });
    for (const key of Object.keys(r)) typeof r[key] === 'number' ? expect(copy[key]).toBeCloseTo(r[key], 2) : expect(copy[key]).toBe(r[key]);
  });

  it('trang và máy chủ ra cùng kết quả dù gói tin tới trễ, và chỗ sai được sửa', () => {
    const options = { seed: 21, shape: 1, sections: 8, hard: 0.3, slope: 0.02, last: false, items: true };
    const server = createRace({ ...options, roster: roster(2) });
    const post = []; // Messages on their way: [arrives, to, data]
    const page = new RemoteRace('p0', (m) => post.push([now + 60, 'server', JSON.parse(JSON.stringify(m))]));
    page.start(options, roster(2), now);
    const queue = [];
    let keys = 0;
    let upTo = 0;
    const memo = {};
    const rng = mulberry32(3);
    let worst = 0;
    for (let i = 0; i < 1500; i++) {
      now += 16.6667;
      const me = page.runner();
      page.setKeys(tunnelBotKeys(page.world, me, memo, rng, { slip: 0.5 }));
      page.step(STEP_S);
      for (const m of post.splice(0).filter((x) => x[0] > now || (deliver(x), false))) post.push(m);
      if (i % 2 === 0) {
        const events = [];
        const r = server.runners[0];
        while (r.tick < upTo) {
          while (queue.length && queue[0][0] <= r.tick + 1) keys = queue.shift()[1];
          stepRace(server, r, keys, events);
        }
        post.push([now + 60, 'page', JSON.parse(JSON.stringify({ r: { p0: packRunner(r) }, e: events }))]);
      }
      const truth = server.runners[0];
      const past = page.past.get(truth.tick);
      if (past && past.state.f === truth.f && i > 60) worst = Math.max(worst, Math.abs(past.state.s - truth.s));
    }
    function deliver([, to, data]) {
      if (to === 'page') page.receive(data.r, data.e);
      else {
        for (let k = 0; k < data.e.length; k += 2) queue.push([data.e[k], data.e[k + 1]]);
        upTo = data.n;
      }
    }
    expect(server.runners[0].s).toBeGreaterThan(150);
    expect(server.runners[0].section).toBe(page.past.get(server.runners[0].tick).state.section);
    expect(worst).toBeLessThan(3); // Only for the moment until a gift that nobody could foresee arrives
    // A wrong picture is put right by the next message
    const truth = server.runners[0];
    page.runner().s += 9;
    for (const p of page.past.values()) p.state.s += 9;
    truth.tick += 1;
    page.receive({ p0: packRunner(truth) }, []);
    expect(Math.abs(page.runner().s - truth.s)).toBeLessThan(4);
  });

  it('chỉ nhận dữ liệu điều khiển hợp lệ', () => {
    expect(validateTunnelInput({ n: 30, e: [12, 1, 20, 0] })).toMatchObject({ ok: true, n: 30, keys: [[12, 1], [20, 0]] });
    for (const bad of [null, {}, { n: -1, e: [] }, { n: 1.5, e: [] }, { n: 5, e: [1] }, { n: 5, e: [1, 16] }, { n: 5, e: Array(90).fill(1) }, { n: 5, e: 'x' }]) expect(validateTunnelInput(bad).ok).toBe(false);
    expect(normalizeShoes(['a', 'b'], { a: { shoe: 2 }, b: { shoe: 'x' }, c: { shoe: 1 } })).toEqual({ a: { shoe: 2 }, b: { shoe: 0 } });
  });

  it('dữ liệu lưu trên máy bị hỏng vẫn mở được', () => {
    for (const raw of [null, 5, { stars: 'x', shoe: 99 }]) expect(cleanLantern(raw).stars.every((s) => s === 0)).toBe(true);
    expect(cleanLantern({ shoe: 99 }).shoe).toBe(SHOES.length - 1);
    expect(timeText(3725)).toBe('1:02,1');
  });
});
