import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../shared/protocol.js';
import { PLACE_UNIT, POOL_TABLE } from '../shared/poolPhysics.js';
import * as rules from '../shared/poolRules.js';
import { eliminatePoolPlayer, handlePoolAlarm, initPool } from '../worker/games/pool.js';

const { halfL, halfW, headX, R } = POOL_TABLE;

/** The room as the engine sees it, with the alarm in plain sight. */
async function room(mode, ids = ['a', 'b', 'c']) {
  const ctx = {
    alarm: null,
    sendTo() {}, broadcast() {}, saveRoom() {}, recordWin() {},
    sysMsg: (text) => text,
    async clearAlarm() { ctx.alarm = null; },
    async scheduleAlarm(ms, meta) { ctx.alarm = meta; },
  };
  const r = {
    status: 'playing',
    settings: { pool: { ...DEFAULT_SETTINGS.pool, mode, racks: 2 } },
    players: Object.fromEntries(ids.map((id, i) => [id, { id, name: id, slotIndex: i }])),
  };
  await initPool(ctx, r);
  const ring = async () => {
    const meta = ctx.alarm;
    ctx.alarm = null; // An alarm rings once; without a new one the room stands still
    await handlePoolAlarm(ctx, r, meta);
  };
  return { ctx, r, ring, match: r.gameState.match };
}

/** "a" wins the rack that is on the table. */
function winRack(match) {
  match.turn = 'a';
  match.breaking = false;
  if (match.mode === 'cards') match.hands.a = [{ n: 1, s: 0 }];
  const ball = match.mode === 'nine' ? 9 : 1;
  const events = [{ type: 'hit', a: 0, b: 1, v: 1 }, { type: 'pocket', a: ball }];
  return rules.applyShot(match, { events, layout: () => match.balls.filter((b) => b.id !== ball) });
}

describe('A new rack after somebody left', () => {
  it.each(['nine', 'cards'])('%s: never gives the break to an empty seat', async (mode) => {
    for (const gone of ['b', 'c']) {
      const { ctx, r, match } = await room(mode);
      await eliminatePoolPlayer(ctx, r, gone, 'forfeit');
      expect(winRack(match).rackEnd).toMatchObject({ winners: ['a'], over: false });
      expect(match.rack).toBe(2);
      expect(match.quit[match.turn]).toBeUndefined();
    }
  });

  it.each(['nine', 'cards'])('%s: the room keeps running after a player was put out for idling', async (mode) => {
    const { ctx, r, ring, match } = await room(mode);
    match.turn = 'b';
    match.timeouts.b = 2;
    await ring(); // Third time in a row: out
    expect(match.quit.b).toBe('idle');
    winRack(match);
    ctx.alarm = { type: 'pool_timeout', shotNo: match.shotNo };
    for (let i = 0; i < 12 && r.status === 'playing'; i++) {
      await ring();
      if (r.status === 'playing') expect(ctx.alarm, `still ticking after ${i + 1} timeouts`).toBeTruthy();
    }
    expect(r.status).toBe('finished');
  });

  it('gets going again even when the turn is somehow with an empty seat', async () => {
    const { ctx, ring, match } = await room('nine');
    match.quit.b = 'idle';
    match.timeouts.b = 3;
    match.turn = 'b';
    await ring();
    expect(ctx.alarm).toBeTruthy();
    expect(match.turn).toBe('c');
  });
});

describe('Cue ball in hand', () => {
  const inHand = (zone, others = []) => ({ mode: 'eight', cueId: 0, ballInHand: zone, balls: [{ id: 0, x: 0, y: 0 }, ...others] });
  /** Exactly what the server checks after the trip as whole numbers. */
  const accepted = (match, p) => rules.canPlaceCue(match, Math.round(p.x * PLACE_UNIT) / PLACE_UNIT, Math.round(p.y * PLACE_UNIT) / PLACE_UNIT);

  it('may lie against every cushion and in every corner', () => {
    for (const zone of ['any', 'kitchen']) {
      const match = inHand(zone);
      for (const x of [-9, -halfL + R, headX, halfL - R, 9]) {
        for (const y of [-9, -halfW + R, 0, halfW - R, 9]) {
          const spot = rules.placeCue(match, x, y);
          expect(accepted(match, spot), `${zone} ${x} ${y}`).toBe(true);
          expect(Math.abs(spot.y - Math.max(-halfW + R, Math.min(halfW - R, y)))).toBeLessThan(0.00002); // Right against it
        }
      }
    }
  });

  it('starts from a spot that is allowed when it lies frozen to a cushion or to a ball', () => {
    const cases = [
      [halfL - R, 0.1, []], [0.3, halfW - R, []], [halfL - R + 1e-7, 0, []],
      [0.3, 0.1, [{ id: 5, x: 0.3 + 2 * R, y: 0.1 }]], [0.3, halfW - R, [{ id: 5, x: 0.3 + 2 * R + 0.0001, y: halfW - R }]],
    ];
    for (const [x, y, others] of cases) {
      const match = inHand('any', others);
      const spot = rules.placeCue(match, x, y, { free: true });
      expect(accepted(match, spot), `${x} ${y}`).toBe(true);
      expect(Math.hypot(spot.x - x, spot.y - y)).toBeLessThan(R * 1.5);
    }
  });
});
