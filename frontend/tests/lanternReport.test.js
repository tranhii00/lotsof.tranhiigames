// Faults that a test report found in "Đèn Kéo Quân"
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EMPTY, KEY_JUMP, PANEL, SHAPES, STEP_S, TUNE, createRace, packRunner, stepRace, stepRunner } from '../shared/tunnelRules.js';
import { tunnelBotKeys } from '../shared/tunnelBot.js';
import { LocalRace, RemoteRace } from '../src/utils/tunnelSource.js';
import { EVENTS } from '../shared/protocol.js';
import { handleTunnelEvent } from '../worker/games/lanternRun.js';

const roster = (n) => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, shoe: 0 }));

function plain(shape = 0, change = () => {}, options = {}) {
  const race = createRace({ roster: roster(1), seed: 5, shape, sections: 6, items: false, ...options });
  for (let r = 0; r < race.course.end; r++) change(race.course.row(r).fill(PANEL), r);
  return race;
}

describe('Đèn Kéo Quân: lỗi trong báo cáo', () => {
  it('ô thủng ở vách dưới chân không làm rơi khi người chơi đang chạm vách bên còn nguyên', () => {
    for (let shape = 0; shape < SHAPES.length; shape++) {
      const { lanes } = SHAPES[shape];
      const race = plain(shape, (row, i) => i > 5 && row.fill(EMPTY, 0, lanes)); // Only wall 0 is gone
      const [r] = race.runners;
      Object.assign(r, { s: 20, x: race.course.W - 0.02, h: 0.1, vx: 3, vh: -3, vs: 11, ground: 0 });
      const out = [];
      for (let i = 0; i < 20; i++) stepRace(race, r, 0, out);
      expect(out.some((e) => e.k === 'fall')).toBe(false);
      expect(r).toMatchObject({ state: 'run', f: 1, ground: 1 });
    }
  });

  it('giữa ô thủng thì vẫn rơi', () => {
    const race = plain(0, (row, i) => i > 5 && row.fill(EMPTY, 0, 4));
    const [r] = race.runners;
    Object.assign(r, { s: 20, x: race.course.W / 2, h: 0.1, vh: -3, vs: 11, ground: 0 });
    const out = [];
    for (let i = 0; i < 20; i++) stepRace(race, r, 0, out);
    expect(out.some((e) => e.k === 'fall')).toBe(true);
  });

  it('rơi 3 lần ở đoạn cuối thì được đưa tới sát đích, không kẹt mãi', () => {
    const race = plain(0);
    const { course } = race;
    const from = course.starts.at(-1) + 8; // The rows before it are shared by all sections
    for (let i = from; i < course.end - 2; i++) course.row(i).fill(EMPTY);
    const [r] = race.runners;
    Object.assign(r, { section: course.starts.length - 1, s: course.starts.at(-1) * 2 + 1 });
    const out = [];
    for (let i = 0; i < 60 * 30 && !r.finish; i++) stepRace(race, r, 0, out);
    expect(out.filter((e) => e.k === 'back').map((e) => e.carried)).toEqual([false, false, true]);
    expect(r.finish).toBeGreaterThan(0);
  });

  it('nhặt quà rồi rơi ngay sau đó thì vẫn nhận được quà', () => {
    const race = plain(0);
    const [r] = race.runners;
    race.world.fx.push({ id: r.id, at: 12, k: 'item', v: 2 });
    Object.assign(r, { state: 'lost', timer: TUNE.LOST_TICKS });
    for (let i = 0; i < 80; i++) stepRace(race, r, 0, []);
    expect(r).toMatchObject({ state: 'run', item: 2 });
  });

  it('các máy không nghĩ cùng một lúc', () => {
    const src = new LocalRace('me');
    src.start({ seed: 501, sections: 6 }, [{ id: 'me' }, { id: 'a' }, { id: 'b' }, { id: 'c' }], { a: { slip: 0 }, b: { slip: 0 }, c: { slip: 0 } }, 0);
    let busiest = 0;
    for (let i = 0; i < 30; i++) {
      const before = Object.fromEntries(Object.entries(src.memo).map(([id, m]) => [id, m.plans || 0]));
      src.step(STEP_S * 1.0001);
      busiest = Math.max(busiest, Object.entries(src.memo).filter(([id, m]) => (m.plans || 0) > (before[id] || 0)).length);
    }
    expect(busiest).toBe(1);
  });

  it('chạm nhanh hơn một khung hình vẫn được tính', () => {
    const src = new LocalRace('me');
    src.start({ seed: 501, sections: 6 }, [{ id: 'me' }], {}, 0);
    for (let i = 0; i < 10; i++) src.step(STEP_S);
    src.setKeys(KEY_JUMP);
    src.setKeys(0);
    const out = [];
    for (let i = 0; i < 4; i++) out.push(...src.step(STEP_S));
    expect(out.filter((e) => e.k === 'jump')).toHaveLength(1);
    expect(src.runner().keys).toBe(0);
  });
});

describe('Đèn Kéo Quân: lỗi khi chơi qua mạng', () => {
  let now;
  beforeEach(() => {
    now = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
  });
  afterEach(() => vi.restoreAllMocks());

  const options = { seed: 21, shape: 0, sections: 8, hard: 0.1, slope: 0.02, last: false, items: true };
  const open = () => {
    const sent = [];
    const page = new RemoteRace('p0', (m) => sent.push(m));
    page.start(options, roster(2), now);
    const play = (frames) => {
      const out = [];
      for (let i = 0; i < frames; i++) {
        now += 1000 / 60;
        out.push(...page.step(STEP_S));
      }
      return out;
    };
    return { page, sent, play };
  };

  it('chạm nhanh vẫn được gửi đi, kèm mã của cuộc đua', () => {
    const { page, sent, play } = open();
    play(20);
    page.setKeys(KEY_JUMP);
    page.setKeys(0);
    expect(play(10).some((e) => e.k === 'jump')).toBe(true);
    const keys = sent.flatMap((m) => m.e.filter((_, i) => i % 2));
    expect(keys).toEqual([KEY_JUMP, 0]);
    expect(sent.every((m) => m.s === options.seed)).toBe(true);
  });

  it('đang xem bảng điểm thì đứng yên: không chạy, không gửi, không kêu', () => {
    const { page, sent, play } = open();
    play(30);
    page.resting = true;
    sent.length = 0;
    const { s } = page.runner();
    expect(play(600)).toEqual([]);
    expect(sent).toEqual([]);
    expect(page.runner().s).toBe(s);
  });

  it('sửa theo máy chủ khi lệch về cánh, tăng tốc, giờ về đích', () => {
    for (const wrong of [{ wings: 300 }, { boost: 40 }, { finish: 9 }]) {
      const { page, play } = open();
      play(30);
      const me = page.runner();
      page.receive({ p0: packRunner({ ...page.past.get(me.tick).state, ...wrong }) }, []);
      const [key] = Object.keys(wrong);
      expect(me[key]).toBe(wrong[key]);
    }
  });

  it('việc của mình mà trang đoán thiếu thì máy chủ báo tới sẽ được diễn, đoán đúng thì không diễn lại', () => {
    const { page, play } = open();
    play(20);
    page.setKeys(KEY_JUMP);
    play(1);
    page.receive({ p0: packRunner(page.past.get(page.runner().tick).state) }, [{ k: 'crate', id: 'p0' }]);
    expect(play(1).filter((e) => e.k === 'crate')).toHaveLength(1);
    page.told.push({ k: 'crate', tick: page.runner().tick });
    page.receive({ p0: packRunner(page.past.get(page.runner().tick).state) }, [{ k: 'crate', id: 'p0' }]);
    expect(play(1).filter((e) => e.k === 'crate')).toHaveLength(0);
  });

  it('danh sách hiệu ứng cũ được dọn', () => {
    const { page, play } = open();
    play(400);
    for (let i = 0; i < 100; i++) page.world.fx.push({ id: 'p1', at: 5, k: 'item', v: 1 });
    play(2);
    expect(page.world.fx.length).toBeLessThan(5);
  });

  it('phím gửi từ cuộc đua trước không lọt vào cuộc đua sau', async () => {
    const race = createRace({ ...options, roster: roster(2) });
    const seat = { queue: [], keys: 0, upTo: 0, alone: false, forced: 0 };
    const ctx = { tunnelRuntime: { race, startAt: Date.now() - 1000, seats: { p0: seat }, standing: null } };
    const room = { gameState: { quit: {} } };
    await handleTunnelEvent(ctx, room, 'p0', EVENTS.TUNNEL_INPUT, { n: 30, e: [20, 1], s: 999 });
    expect(seat.upTo).toBe(0);
    await handleTunnelEvent(ctx, room, 'p0', EVENTS.TUNNEL_INPUT, { n: 30, e: [20, 1], s: options.seed });
    expect(seat.upTo).toBe(30);
  });
});

it('một lượt nghĩ của máy tốn vừa phải', () => {
  // Counts the steps in its head instead of time, which depends on the machine
  const race = createRace({ roster: roster(1), seed: 501, sections: 6, hard: 0.5, items: false });
  const [r] = race.runners;
  let steps = 0;
  const world = new Proxy(race.world, { get: (t, k) => t[k] });
  const memo = {};
  for (let i = 0; i < 700; i++) {
    stepRunner(race.world, r, tunnelBotKeys(world, r, memo, Math.random, { slip: 0 }));
    steps = Math.max(steps, memo.steps || Infinity);
  }
  expect(steps).toBeLessThan(2400);
  expect(memo.total / memo.plans).toBeLessThan(1300);
});
