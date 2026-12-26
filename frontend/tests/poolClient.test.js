import { describe, expect, it } from 'vitest';
import { CAROM_TABLE, POOL_TABLE, PoolSim, packShot } from '../shared/poolPhysics.js';
import { applyShot, createPoolMatch, simulateShot, viewMatch } from '../shared/poolRules.js';
import { cueCamera, cueLine } from '../src/three/poolCamera.js';
import { defaultAim, guideReach, traceShot } from '../src/utils/poolGuide.js';
import { buildResultModal } from '../src/state/gameReducer.js';
import { describeNotice, describeResult, turnHint } from '../src/utils/poolText.js';

const { R } = POOL_TABLE;
const straight = (power, extra = {}) => packShot({ dx: 1, dy: 0, power, sx: 0, sy: 0, ...extra });
const PLAYERS = { a: { name: 'An' }, b: { name: 'Bình' }, c: { name: 'Chi' } };
const SETTINGS = { racks: 1, handSize: 4, points: 5, cushions: 3, turnMs: 30000, guide: 'long' };
const match = (mode, ids = ['a', 'b']) => createPoolMatch(ids, { ...SETTINGS, mode }, { starter: 0 });

describe('Aiming guide', () => {
  const balls = [{ id: 0, x: -0.4, y: 0 }, { id: 3, x: 0.2, y: 0.03 }];

  it('ends exactly where the real shot will touch the ball', () => {
    const trace = traceShot(POOL_TABLE, balls, straight(0.5), 0, guideReach('long', 'eight'));
    expect(trace.hitId).toBe(3);
    expect(Math.hypot(trace.ghost[0] - 0.2, trace.ghost[1] - 0.03)).toBeCloseTo(2 * R, 4);

    const sim = new PoolSim(POOL_TABLE, balls);
    sim.strike(straight(0.5), 0);
    sim.run();
    expect(sim.events.find((e) => e.type === 'hit')).toBeTruthy();
    // The object ball leaves along the line drawn for it
    const [from, to] = [trace.ball[0], trace.ball.at(-1)];
    const angle = Math.atan2(to[1] - from[1], to[0] - from[0]);
    const real = new PoolSim(POOL_TABLE, balls);
    real.strike(straight(0.5), 0);
    while (!real.events.some((e) => e.type === 'hit')) real.step();
    for (let i = 0; i < 20; i++) real.step();
    const ball = real.ball(3);
    expect(Math.atan2(ball.y - 0.03, ball.x - 0.2)).toBeCloseTo(angle, 2);
  });

  it('shows less when the room asks for it', () => {
    const length = (points) => points.reduce((sum, p, i) => (i ? sum + Math.hypot(p[0] - points[i - 1][0], p[1] - points[i - 1][1]) : 0), 0);
    const long = traceShot(POOL_TABLE, balls, straight(0.6), 0, guideReach('long', 'eight'));
    const short = traceShot(POOL_TABLE, balls, straight(0.6), 0, guideReach('short', 'eight'));
    expect(length(short.ball)).toBeLessThan(length(long.ball) / 3);
    expect(guideReach('off', 'eight')).toBeNull();
  });

  it('follows the cushions in the three-cushion game and always comes to an end', () => {
    const empty = [{ id: 0, x: 0, y: 0 }, { id: 2, x: 1.2, y: 0.6 }];
    const shot = packShot({ dx: -0.5, dy: 0.86, power: 0.6, sx: 0, sy: 0 });
    const trace = traceShot(CAROM_TABLE, empty, shot, 0, guideReach('long', 'carom'));
    expect(trace.path.length).toBeGreaterThan(3); // Start, two cushions, end
    expect(traceShot(CAROM_TABLE, empty, straight(0.01), 0, guideReach('long', 'carom')).ghost).toBeNull();
  });

  it('first points at the nearest legal ball that is not hidden behind another one', () => {
    const table = [{ id: 0, x: 0, y: 0 }, { id: 9, x: 0.2, y: 0 }, { id: 1, x: 0.4, y: 0 }, { id: 2, x: 0, y: 0.5 }];
    expect(defaultAim(table, 0, [1, 2])).toEqual({ dx: 0, dy: 1 });
    expect(defaultAim(table, 0, [1])).toEqual({ dx: 1, dy: 0 }); // Nothing better: straight at it
    expect(defaultAim([{ id: 0, x: 0, y: 0 }], 0, [])).toEqual({ dx: 1, dy: 0 });
  });
});

describe('What the screen says', () => {
  it('tells everybody whose turn it is and what to do', () => {
    for (const mode of ['eight', 'cards', 'nine', 'carom']) {
      const m = match(mode);
      expect(turnHint(viewMatch(m, 'a'), 'a', PLAYERS)).toMatch(/bạn/i);
      expect(turnHint(viewMatch(m, 'b'), 'b', PLAYERS)).toBe('Lượt của An');
    }
    const m = match('eight');
    m.breaking = false;
    m.ballInHand = null;
    m.group = 'stripe';
    expect(turnHint(m, 'a', PLAYERS)).toBe('Lượt của bạn: đánh bi sọc');
    m.balls = m.balls.filter((b) => b.id <= 8);
    expect(turnHint(m, 'a', PLAYERS)).toBe('Lượt của bạn: đánh bi 8 để thắng!');
  });

  it('explains a foul from the point of view of the reader', () => {
    const m = match('nine');
    m.breaking = false;
    const result = applyShot(m, simulateShot(m, packShot({ dx: -1, dy: 0, power: 0.1, sx: 0, sy: 0 })).run());
    expect(result.foul).toBe('no_hit');
    expect(describeResult(result, viewMatch(m, 'a'), 'a', PLAYERS)).toMatchObject({ tone: 'bad', title: 'Bạn phạm lỗi', text: 'không chạm bi' });
    expect(describeResult(result, viewMatch(m, 'b'), 'b', PLAYERS)).toMatchObject({ title: 'An phạm lỗi', text: 'không chạm bi' });
  });

  it('names the cards that were shed, the winners and the cushions', () => {
    const cards = viewMatch(match('cards', ['a', 'b', 'c']), 'b');
    const shed = { by: 'a', foul: null, potted: [11], keeps: true, notes: [], rackEnd: null, shed: { a: [{ n: 11, s: 0 }], b: [{ n: 11, s: 1 }] } };
    expect(describeResult(shed, cards, 'b', PLAYERS)).toMatchObject({ tone: 'good', title: 'An và Bạn bỏ lá J' });
    const end = { by: 'a', foul: null, potted: [8], notes: [], rackEnd: { winners: ['a', 'c'], how: 'eight', over: true } };
    expect(describeResult(end, match('eight', ['a', 'b', 'c']), 'b', PLAYERS)).toMatchObject({ big: true, tone: 'info', title: 'An và Chi thắng trận!' });
    const carom = match('carom');
    // Plain hits and misses are not worth a message
    for (const more of [{ touched: 2, cushions: 1 }, { touched: 2, cushions: 3, points: 1 }, { touched: 0, cushions: 0 }]) {
      expect(describeResult({ by: 'a', potted: [], notes: [], ...more }, carom, 'a', PLAYERS)).toBeNull();
    }
    expect(describeResult({ by: 'a', foul: null, potted: [3], keeps: true, notes: [], rackEnd: null }, match('nine'), 'a', PLAYERS)).toBeNull();
    expect(describeResult({ ...shed, shed: {} }, cards, 'b', PLAYERS)).toBeNull();
    expect(describeNotice({ type: 'timeout', by: 'b', count: 2 }, 'a', PLAYERS).title).toBe('Bình hết giờ (2/3)');
  });
});

describe('Result dialog', () => {
  const result = (teamMap, scores, myId) => buildResultModal({ gameType: 'pool', stats: { winners: ['a'], quit: {}, how: 'eight' }, winnerName: 'An', teamMap, scores, myId });

  it('talks about teams only when there are teams', () => {
    expect(result({ a: 'A', b: 'B' }, { A: 1, B: 0 }, 'b').detail).toBeNull();
    expect(result({ a: 'A', b: 'B' }, { A: 2, B: 1 }, 'b').detail).toBe('Số ván: bạn 1 – 2');
    expect(result({ a: 'A', b: 'B', c: 'A' }, { A: 1, B: 0 }, 'b').detail).toMatch(/^Đội .* 1 – 0 Đội /);
  });
});

describe('Cue stick', () => {
  const top = 0.0473;
  const line = (shot) => cueLine({ R, halfL: POOL_TABLE.halfL, halfW: POOL_TABLE.halfW, top, length: 1.42, reachS: 0, reachT: 0, ...shot });

  it('lies almost flat in the open and rises over the rail, but never stands up', () => {
    expect(line({ x: 0.6, y: 0, dx: 1, dy: 0 }).slope).toBeLessThan(0.1);
    for (let gap = 0; gap < 0.3; gap += 0.004) {
      const { x, slope, z } = line({ x: -POOL_TABLE.halfL + R + gap, y: 0.2, dx: 1, dy: 0 });
      expect(slope).toBeLessThanOrEqual(0.45);
      const nose = x + POOL_TABLE.halfL;
      expect(z).toBeLessThan(1.81 * R); // Still on the ball
      expect(z + slope * nose).toBeGreaterThan(top - 0.004); // Not through the cushion
      expect(z + slope * (nose + 0.05)).toBeGreaterThan(top + 0.004); // Not through the wood
    }
  });

  it('goes over a ball behind the cue ball and does not jump while turning past it', () => {
    const balls = [{ x: 0, y: 0 }];
    const over = line({ x: 0.3, y: 0, dx: 1, dy: 0, balls });
    expect(over.z + over.slope * over.x).toBeGreaterThan(2 * R + 0.007);
    let before = line({ x: 0.3, y: 0, dx: Math.cos(-0.3), dy: Math.sin(-0.3), balls }).slope;
    for (let a = -0.3; a < 0.3; a += 0.001) {
      const { slope } = line({ x: 0.3, y: 0, dx: Math.cos(a), dy: Math.sin(a), balls });
      expect(Math.abs(slope - before)).toBeLessThan(0.04);
      before = slope;
    }
  });
});

describe('View along the cue', () => {
  const [hx, hy] = [POOL_TABLE.halfL + 0.146, POOL_TABLE.halfW + 0.146];
  const shapes = [{ portrait: true, aspect: 0.53, fov: 54 }, { portrait: false, aspect: 1.72, fov: 42 }];

  it('keeps the cue ball in the picture and never turns upside down, wherever it lies', () => {
    for (const shape of shapes) {
      for (let i = 0; i < 2000; i++) {
        const a = i * 2.399;
        const x = (((i * 37) % 201) / 100 - 1) * (POOL_TABLE.halfL - R);
        const y = (((i * 53) % 201) / 100 - 1) * (POOL_TABLE.halfW - R);
        const pitch = 0.16 + ((i % 34) / 33) * 0.99;
        const view = cueCamera({ x, y, dx: Math.cos(a), dy: Math.sin(a), pitch, ...shape, hx, hy, ballR: R });
        expect(view.down).toBeLessThan(Math.PI / 2);
        const steep = cueCamera({ x, y, dx: Math.cos(a), dy: Math.sin(a), pitch, ...shape, hx, hy, ballR: R, slope: 0.45 });
        const out = Math.hypot(steep.pos.x - x, steep.pos.y - y);
        expect(steep.pos.z).toBeGreaterThan(1.8 * R + 0.45 * out + 0.03); // The eye is above the steepest cue
        const tall = (shape.fov * Math.PI) / 180;
        const at = (view.ball - (view.down - tall / 2)) / tall;
        expect(at).toBeGreaterThan(0.25);
        expect(at).toBeLessThan(0.75);
        expect(Number.isFinite(view.pos.x + view.pos.y + view.pos.z + view.look.x + view.look.y + view.look.z)).toBe(true);
      }
    }
  });

  it('does not waste the picture on the room behind the table', () => {
    for (const shape of shapes) {
      const view = cueCamera({ x: -0.6, y: 0, dx: 1, dy: 0, pitch: 0.36, ...shape, hx, hy, ballR: R });
      const tall = (shape.fov * Math.PI) / 180;
      const empty = (view.edge - (view.down - tall / 2)) / tall;
      expect(empty).toBeGreaterThan(0);
      expect(empty).toBeLessThan(0.15);
    }
  });
});
