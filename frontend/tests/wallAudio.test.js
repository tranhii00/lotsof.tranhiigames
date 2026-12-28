import { describe, expect, it } from 'vitest';
import { WALL_SOUNDS, wallSound } from '../src/utils/wallAudio.js';

describe('Cờ Chặn Tường: sounds', () => {
  it.each(WALL_SOUNDS)('%s can be heard, never clips and ends in silence', (name) => {
    const data = wallSound(name, 24000);
    let top = 0;
    let sum = 0;
    for (const v of data) {
      top = Math.max(top, Math.abs(v));
      sum += v * v;
    }
    expect(Number.isFinite(sum)).toBe(true);
    expect(top).toBeLessThanOrEqual(0.901);
    expect(top).toBeGreaterThan(0.08);
    expect(Math.abs(data[0])).toBeLessThan(0.05);
    expect(Math.abs(data.at(-1))).toBeLessThan(0.02);
  });
});
