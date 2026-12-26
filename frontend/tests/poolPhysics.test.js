import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  CAROM_TABLE,
  POOL_TABLE,
  PoolSim,
  isFreeSpot,
  nearestFreeSpot,
  packShot,
  powerToSpeed,
  spotBall,
} from '../shared/poolPhysics.js';
import { rackBalls } from '../shared/poolRules.js';

const T = POOL_TABLE;
const { R } = T;
const DEG = Math.PI / 180;

function seeded(seed) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

/** Slider position that gives this speed. */
function power(v, table = T) {
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (powerToSpeed(table, mid) < v) lo = mid;
    else hi = mid;
  }
  return hi;
}

const heading = (b) => Math.atan2(b.vy, b.vx) / DEG;
const until = (sim, type) => {
  while (!sim.events.some((e) => e.type === type) && sim.step());
  return sim;
};
const OPEN = { ...T, halfL: 50, halfW: 50, segments: [], points: [], pockets: [] };

describe('Ball physics', () => {
  it('uses nothing that differs between browsers', () => {
    const code = readFileSync(new URL('../shared/poolPhysics.js', import.meta.url), 'utf8').replace(/\/\/.*|\/\*[\s\S]*?\*\//g, '');
    const used = new Set(code.match(/Math\.\w+/g));
    expect([...used].sort()).toEqual(['Math.max', 'Math.min', 'Math.round', 'Math.sqrt']);
    expect(code).not.toMatch(/\*\*|Math\.random|Date\.now/);
  });

  it('gives the same result again after a trip through JSON', () => {
    const balls = rackBalls('eight', seeded(3));
    const shot = packShot({ dx: 1, dy: 0.004, power: 0.95, sx: 0.2, sy: 0.3 });
    const play = (b, s) => {
      const sim = new PoolSim(T, b);
      sim.strike(s);
      return sim.run();
    };
    const one = play(balls, shot);
    const two = play(JSON.parse(JSON.stringify(balls)), JSON.parse(JSON.stringify(shot)));
    expect(two.layout()).toEqual(one.layout());
    expect(two.time).toBe(one.time);
  });

  it('follows the 30 degree rule for a rolling cue ball', () => {
    for (const [fraction, low, high] of [[0.25, 24, 30], [0.5, 31, 36], [0.75, 24, 31]]) {
      const off = 2 * R * (1 - fraction);
      const sim = new PoolSim(OPEN, [{ id: 0, x: -0.9, y: 0 }, { id: 1, x: 0, y: off }]);
      sim.strike(packShot({ dx: 1, dy: 0, power: power(2), sy: 0.8 }));
      until(sim, 'hit');
      for (let i = 0; i < 200; i++) sim.step();
      expect(-heading(sim.ball(0))).toBeGreaterThan(low);
      expect(-heading(sim.ball(0))).toBeLessThan(high);
    }
  });

  it('draws back, stops or follows depending on where the cue ball is hit', () => {
    const after = (sy) => {
      const sim = new PoolSim(OPEN, [{ id: 0, x: -0.4, y: 0 }, { id: 1, x: 0, y: 0 }]);
      sim.strike(packShot({ dx: 1, dy: 0, power: power(3), sy }));
      return sim.run().ball(0).x;
    };
    expect(after(-0.9)).toBeLessThan(-0.3);
    expect(Math.abs(after(-0.13))).toBeLessThan(0.15);
    expect(after(0.8)).toBeGreaterThan(0.7);
  });

  it('bends the object ball a little by friction, more on a slow shot', () => {
    const throwOf = (v) => {
      const sim = new PoolSim(OPEN, [{ id: 0, x: -0.12, y: 0 }, { id: 1, x: 0, y: R }]);
      sim.strike(packShot({ dx: 1, dy: 0, power: power(v) }));
      until(sim, 'hit');
      return 30 - heading(sim.ball(1));
    };
    expect(throwOf(1)).toBeGreaterThan(2);
    expect(throwOf(1)).toBeLessThan(6);
    expect(throwOf(4)).toBeLessThan(throwOf(1));
    expect(throwOf(4)).toBeGreaterThan(0.3);
  });

  it('obeys the corner-five diamond system: 50 - 30 = 20', () => {
    const C = CAROM_TABLE;
    const diamond = C.halfL / 4;
    for (const n of [40, 30, 20]) {
      const from = [-C.halfL, -C.halfW - 0.095];
      const to = [C.halfL - (n / 10) * diamond, C.halfW + 0.095];
      const len = Math.hypot(to[0] - from[0], to[1] - from[1]);
      const [dx, dy] = [(to[0] - from[0]) / len, (to[1] - from[1]) / len];
      const y = -C.halfW + 0.25;
      const sim = new PoolSim(C, [{ id: 0, x: from[0] + (dx / dy) * (y - from[1]), y }]);
      sim.strike(packShot({ dx, dy, power: power(3.5, C), sx: 0.7, sy: 0.25 }));
      while (sim.events.filter((e) => e.type === 'cushion').length < 3) sim.step();
      expect(((C.halfL - sim.ball(0).x) / diamond) * 10).toBeCloseTo(50 - n, -0.9); // Within 4 of the target
    }
  });

  it('opens a cue ball path with running side and closes it with check side', () => {
    const leave = (sx) => {
      const sim = new PoolSim(CAROM_TABLE, [{ id: 0, x: -0.5, y: 0 }]);
      sim.strike(packShot({ dx: 0.5, dy: Math.sqrt(0.75), power: power(3, CAROM_TABLE), sx })); // 60 degrees
      until(sim, 'cushion');
      return Math.atan2(-sim.ball(0).vy, sim.ball(0).vx) / DEG; // Angle away from the cushion
    };
    expect(leave(0.8)).toBeLessThan(leave(0) - 10);
    expect(leave(-0.8)).toBeGreaterThan(leave(0) + 5);
  });

  it('passes a hit through a row of frozen balls like a Newton cradle', () => {
    const sim = new PoolSim(OPEN, [{ id: 0, x: -0.2, y: 0 }, ...[1, 2, 3].map((id) => ({ id, x: (id - 1) * 2 * R, y: 0 }))]);
    sim.strike(packShot({ dx: 1, dy: 0, power: 0.6 }));
    let v = 0;
    while (!sim.events.some((e) => e.type === 'hit')) {
      v = sim.ball(0).vx;
      sim.step();
    }
    expect(sim.ball(3).vx / v).toBeGreaterThan(0.9);
    expect(sim.balls.reduce((sum, b) => sum + b.vx, 0) / v).toBeCloseTo(1, 1);
  });

  it('spreads the rack on a full break', () => {
    const rng = seeded(5);
    let railed = 0;
    for (let i = 0; i < 12; i++) {
      const sim = new PoolSim(T, rackBalls('eight', rng));
      sim.strike(packShot({ dx: 1, dy: (rng() - 0.5) * 0.004, power: 1 }));
      sim.run();
      railed += new Set(sim.events.filter((e) => e.type === 'cushion' && e.a).map((e) => e.a)).size;
    }
    expect(railed / 12).toBeGreaterThan(7);
  });

  it('takes a ball aimed at a pocket and rejects one aimed at its edge', () => {
    const pot = (x, y, dx, dy) => {
      const len = Math.hypot(dx, dy);
      const sim = new PoolSim(T, [{ id: 0, x, y }]);
      sim.strike(packShot({ dx: dx / len, dy: dy / len, power: 0.4 }));
      return sim.run().events.some((e) => e.type === 'pocket');
    };
    const mouth = [T.halfL - T.cornerCut / 2, T.halfW - T.cornerCut / 2];
    expect(pot(0.5, 0, mouth[0] - 0.5, mouth[1])).toBe(true);
    expect(pot(0.3, -0.2, -0.3, T.halfW + 0.2)).toBe(true);
    expect(pot(0, 0.3, 0.075, T.halfW - 0.3)).toBe(false); // Into the cushion end beside the side pocket
    expect(pot(-0.6, T.halfW - R - 0.0005, 1, 0)).toBe(true); // Along the cushion, past the side pocket, into the corner
  });

  it.each(['eight', 'nine', 'cards', 'carom'])('never loses, overlaps or speeds up a ball (%s)', (mode) => {
    const rng = seeded(mode.length * 31);
    const table = mode === 'carom' ? CAROM_TABLE : T;
    const energy = (sim) => sim.balls.reduce((sum, b) => sum + (b.on ? b.vx ** 2 + b.vy ** 2 + 0.4 * table.R ** 2 * (b.wx ** 2 + b.wy ** 2 + b.wz ** 2) : 0), 0);
    let balls = rackBalls(mode, rng);
    for (let n = 0; n < 40; n++) {
      if (balls.length < 5 && mode !== 'carom') balls = rackBalls(mode, rng);
      if (!balls.some((b) => b.id === 0)) balls.push({ id: 0, ...nearestFreeSpot(table, balls, -0.8, 0) });
      const a = rng() * Math.PI * 2;
      const sim = new PoolSim(table, balls);
      const count = balls.length;
      sim.strike(packShot({ dx: Math.cos(a), dy: Math.sin(a), power: rng(), sx: rng() * 1.4 - 0.7, sy: rng() * 1.4 - 0.7 }));
      let last = energy(sim);
      let gained = 0;
      while (sim.step()) {
        const now = energy(sim);
        if (now > last * 1.0005 + 1e-9) gained += 1;
        last = now;
      }
      expect(gained).toBe(0);
      expect(sim.time).toBeLessThan(44);
      balls = sim.layout();
      expect(balls.length + sim.events.filter((e) => e.type === 'pocket').length).toBe(count);
      balls.forEach((b, i) => {
        expect(Math.abs(b.x)).toBeLessThan(table.halfL + 0.05);
        expect(Math.abs(b.y)).toBeLessThan(table.halfW + 0.05);
        for (const c of balls.slice(i + 1)) expect(Math.hypot(b.x - c.x, b.y - c.y)).toBeGreaterThan(2 * table.R - 2e-5);
      });
    }
  }, 30_000);

  it('finds a free place next to a crowd and respots on the foot line', () => {
    const balls = rackBalls('eight', seeded(9)).filter((b) => b.id);
    const spot = nearestFreeSpot(T, balls, T.footX + 0.05, 0);
    expect(isFreeSpot(T, balls, spot.x, spot.y)).toBe(true);
    const eight = spotBall(T, balls, 8);
    expect(isFreeSpot(T, balls, eight.x, eight.y, { ignore: 8 })).toBe(true);
    expect(eight.y).toBe(0);
  });
});
