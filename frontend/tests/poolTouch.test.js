import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { POOL_TABLE } from '../shared/poolPhysics.js';
import { fingerLift, pullTravel, tapAim } from '../src/utils/poolTouch.js';

const { R } = POOL_TABLE;

describe('Billiards by touch', () => {
  // [bar top, bar height, screen height] on real phones: 320x568, 390x844, 844x390, 568x320
  const phones = [[165, 373, 568], [240, 460, 844], [92, 277, 390], [93, 207, 320]];

  it('reaches full power from the lower half of the bar, before the screen ends', () => {
    for (const [top, bar, screen] of phones) {
      for (const at of [0.05, 0.3, 0.5, 0.6]) {
        const y = top + bar * at;
        expect(y + pullTravel(y, bar, screen)).toBeLessThanOrEqual(screen - 5);
      }
      expect(pullTravel(top, bar, screen)).toBeCloseTo(bar * 0.78); // From the top nothing changes
      expect(pullTravel(top + bar, bar, screen)).toBeGreaterThanOrEqual(72); // Never so short that it jumps
    }
  });

  it('carries the ball above the finger, without a jump and down to the last cushion', () => {
    expect(fingerLift(300, 700, 0)).toBe(0);
    expect(fingerLift(300, 700, 100)).toBe(46);
    expect(fingerLift(700, 700, 100)).toBe(0);
    let before = -Infinity;
    for (let y = 300; y <= 720; y += 2) {
      const shown = y - fingerLift(y, 700, 100);
      expect(shown).toBeGreaterThan(before); // The ball always follows the finger down
      before = shown;
    }
  });

  it('keeps a tuned aim when the table is touched by accident', () => {
    const cue = { id: 0, x: 0, y: 0 };
    const balls = [cue, { id: 1, x: 0.5, y: 0 }, { id: 2, x: 0, y: 0.5 }];
    const tap = (x, y, extra) => tapAim({ at: { x, y }, cue, balls, aim: { dx: 0.999, dy: 0.04 }, tuned: true, slack: 0.02, ...extra });
    expect(tap(0.3, 0.3)).toBeNull(); // Cloth
    expect(tap(0.5, 0.01)).toBeNull(); // The ball it is already aimed at
    expect(tap(0.01, 0.5).dy).toBeGreaterThan(0.99); // Another ball
    expect(tap(0.3, 0.3, { tuned: false }).dx).toBeCloseTo(Math.SQRT1_2);
    expect(tap(R, 0, { tuned: false })).toBeNull(); // On the cue ball itself
  });

  it('leaves no place in the arena where a finger can drag the page', () => {
    const read = (f) => readFileSync(new URL(f, import.meta.url), 'utf8');
    expect(read('../src/components/PoolScreen.module.css')).toMatch(/\n\.arena \{[^}]*touch-action: none/);
    expect(read('../src/index.css')).toMatch(/html\.in-game[^}]*overscroll-behavior: none/);
  });
});
