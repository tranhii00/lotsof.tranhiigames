import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, GAME_META, GAME_TYPES } from '../shared/protocol.js';
import { CAROM_TABLE, POOL_TABLE, packShot } from '../shared/poolPhysics.js';
import {
  POOL_MODES,
  applyShot,
  applyTimeout,
  canPlaceCue,
  createPoolMatch,
  dealHands,
  legalTargets,
  rackBalls,
  removePlayer,
  simulateShot,
  viewMatch,
} from '../shared/poolRules.js';
import { sanitizeSettings, validatePoolAim, validatePoolShot } from '../worker/validators.js';

const T = POOL_TABLE;
const { R } = T;

function seeded(seed) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

// ── Rules, with hand-made shots instead of real ones ────────────

const settings = (more) => ({ ...DEFAULT_SETTINGS.pool, ...more });
const match = (mode, ids = ['a', 'b'], more = {}) => createPoolMatch(ids, settings({ mode, ...more }), { rng: seeded(4) });

/** A finished "simulation" with exactly these events; potted balls leave the table. */
function fake(m, events) {
  const gone = events.filter((e) => e.type === 'pocket').map((e) => e.a);
  return { events, layout: () => m.balls.filter((b) => !gone.includes(b.id)) };
}
const hit = (b, a = 0) => ({ type: 'hit', a, b, v: 1 });
const rail = (a) => ({ type: 'cushion', a, v: 1, nose: true });
const pot = (a) => ({ type: 'pocket', a });
const play = (m, ...events) => applyShot(m, fake(m, events), seeded(8));
const opened = (mode, ids, more) => {
  const m = match(mode, ids, more);
  play(m, hit(1), rail(1), rail(2), rail(3), rail(4)); // Legal break without a pot
  return m;
};
const keep = (m, ...ids) => { m.balls = m.balls.filter((b) => b.id === 0 || ids.includes(b.id)); };

describe('Racks', () => {
  it.each(POOL_MODES)('%s starts without overlapping balls', (mode) => {
    const table = mode === 'carom' ? CAROM_TABLE : T;
    for (let seed = 1; seed < 20; seed++) {
      const balls = rackBalls(mode, seeded(seed));
      expect(new Set(balls.map((b) => b.id)).size).toBe({ eight: 16, nine: 10, cards: 14, carom: 3 }[mode]);
      balls.forEach((b, i) => {
        for (const c of balls.slice(i + 1)) expect(Math.hypot(b.x - c.x, b.y - c.y)).toBeGreaterThan(2 * table.R);
      });
    }
  });

  it('puts the special balls where they belong', () => {
    const nine = rackBalls('nine', seeded(2));
    const front = nine.filter((b) => b.id).sort((p, q) => p.x - q.x)[0];
    expect(front.id).toBe(1);
    expect(Math.abs(nine.find((b) => b.id === 9).x - T.footX - 2 * 2 * R * 0.866)).toBeLessThan(0.002);
    const eight = rackBalls('eight', seeded(2));
    const back = eight.filter((b) => b.id).sort((p, q) => q.x - p.x).slice(0, 5).sort((p, q) => p.y - q.y);
    expect(back[0].id < 8).not.toBe(back[4].id < 8);
    expect(Math.abs(eight.find((b) => b.id === 8).y)).toBeLessThan(0.001);
  });
});

describe('8-ball', () => {
  it('needs a real break', () => {
    const m = match('eight');
    expect(play(m, hit(1), rail(1), rail(2)).foul).toBe('weak_break');
    expect(m).toMatchObject({ turn: 'b', ballInHand: 'any' });
  });

  it('leaves the table open after a pot on the break, then the first pot decides', () => {
    const m = match('eight');
    expect(play(m, hit(1), pot(3), pot(10))).toMatchObject({ foul: null, keeps: true });
    expect(m).toMatchObject({ turn: 'a', group: null });
    expect(play(m, hit(11), pot(11)).notes).toContain('groups');
    expect(m).toMatchObject({ turn: 'a', group: 'stripe' });
    expect(legalTargets(m, 'a')).toEqual(expect.arrayContaining([9, 12, 15]));
    expect(legalTargets(m, 'b')).toEqual(expect.arrayContaining([1, 2, 4]));
    expect(legalTargets(m, 'b')).not.toContain(8);
  });

  it('puts the cue ball behind the line after a scratch on the break', () => {
    const m = match('eight');
    expect(play(m, hit(1), pot(5), pot(0)).foul).toBe('scratch');
    expect(m).toMatchObject({ turn: 'b', ballInHand: 'kitchen' });
    expect(m.balls.find((b) => b.id === 0).x).toBeLessThanOrEqual(T.headX);
    expect(canPlaceCue(m, 0.2, 0.2)).toBe(false);
    expect(canPlaceCue(m, -1, 0.2)).toBe(true);
  });

  it.each([
    ['nothing hit', [], 'no_hit'],
    ['8 first on an open table', [hit(8), rail(8)], 'wrong_ball'],
    ['no cushion afterwards', [rail(0), hit(3)], 'no_rail'],
    ['cue ball down', [hit(3), rail(3), pot(0)], 'scratch'],
  ])('calls a foul: %s', (_, events, foul) => {
    const m = opened('eight');
    const by = m.turn;
    expect(play(m, ...events).foul).toBe(foul);
    expect(m.turn).not.toBe(by);
    expect(m.ballInHand).toBe('any');
    expect(m.balls.filter((b) => b.id === 0)).toHaveLength(1);
  });

  it('gives no second turn for the other group, and a foul for touching it first', () => {
    const m = opened('eight');
    m.group = 'solid';
    m.turn = 'a';
    expect(play(m, hit(2), pot(9))).toMatchObject({ foul: null, keeps: false });
    m.turn = 'a';
    expect(play(m, hit(10), rail(10)).foul).toBe('wrong_ball');
  });

  const endgame = (...left) => {
    const m = opened('eight');
    m.group = 'solid';
    m.turn = 'a';
    keep(m, 8, 9, ...left);
    return m;
  };

  it('is won with the 8 after the own group, and only then', () => {
    const won = endgame();
    expect(play(won, hit(8), pot(8)).rackEnd).toMatchObject({ winners: ['a'], how: 'eight', over: true });
    expect(won.winners).toEqual(['a']);
    expect(play(endgame(3), hit(3), pot(8)).rackEnd).toMatchObject({ winners: ['b'], how: 'eight_early' });
    expect(play(endgame(3), hit(3), pot(3), pot(8)).rackEnd).toMatchObject({ winners: ['b'], how: 'eight_early' });
    expect(play(endgame(), hit(8), pot(8), pot(0)).rackEnd).toMatchObject({ winners: ['b'], how: 'eight_foul' });
    expect(play(endgame(), hit(9), pot(8)).rackEnd).toMatchObject({ winners: ['b'], how: 'eight_foul' });
  });

  it('respots the 8 when it falls on the break', () => {
    const m = match('eight');
    expect(play(m, hit(1), pot(8))).toMatchObject({ foul: null, rackEnd: null, notes: ['eight_respot'] });
    expect(m.balls.filter((b) => b.id === 8)).toHaveLength(1);
  });

  it('starts a new rack with the other side breaking until enough racks are won', () => {
    const m = match('eight', ['a', 'b'], { racks: 2 });
    m.breaking = false;
    m.group = 'solid';
    keep(m, 8, 9);
    play(m, hit(8), pot(8));
    expect(m).toMatchObject({ winners: null, rack: 2, turn: 'b', breaking: true, group: null, scores: { A: 1, B: 0 } });
    expect(m.balls).toHaveLength(16);
  });

  it('alternates partners in 2v2 and lets a single player answer every time in 2v1', () => {
    const turns = (ids, n) => {
      const m = opened('eight', ids);
      const seen = [m.turn];
      for (let i = 0; i < n; i++) {
        play(m, hit(1), rail(1));
        seen.push(m.turn);
      }
      return seen.join('');
    };
    expect(turns(['a', 'b', 'c', 'd'], 5)).toBe('bcdabc');
    expect(turns(['a', 'b', 'c'], 5)).toBe('bcbabc');
  });
});

describe('9-ball', () => {
  it('must touch the lowest ball first, but any pot counts', () => {
    const m = opened('nine');
    expect(legalTargets(m)).toEqual([1]);
    expect(play(m, hit(1), hit(5, 1), pot(5))).toMatchObject({ foul: null, keeps: true });
    expect(play(m, hit(4), pot(4)).foul).toBe('wrong_ball');
  });

  it('is won by a combination on the 9, which comes back after a foul', () => {
    const won = opened('nine', ['a', 'b', 'c']);
    expect(play(won, hit(1), hit(9, 1), pot(9)).rackEnd).toMatchObject({ winners: ['b'], how: 'nine' });
    const back = opened('nine');
    expect(play(back, hit(2), pot(9))).toMatchObject({ foul: 'wrong_ball', rackEnd: null });
    expect(back.balls.some((b) => b.id === 9)).toBe(true);
  });
});

describe('Card pool', () => {
  it('deals different ranks to one hand and hides them from the others', () => {
    for (let seed = 1; seed < 30; seed++) {
      const hands = dealHands(['a', 'b', 'c', 'd'], 5, seeded(seed));
      const all = Object.values(hands).flat();
      expect(new Set(all.map((c) => `${c.n}-${c.s}`)).size).toBe(20);
      for (const h of Object.values(hands)) expect(new Set(h.map((c) => c.n)).size).toBe(5);
    }
    const m = match('cards', ['a', 'b', 'c']);
    const seen = JSON.stringify(viewMatch(m, 'b'));
    expect(viewMatch(m, 'b')).toMatchObject({ hand: m.hands.b, hands: null, counts: { a: 4, b: 4, c: 4 } });
    expect(seen).not.toContain(JSON.stringify(m.hands.a));
  });

  const table = (hands, ids = ['a', 'b', 'c']) => {
    const m = opened('cards', ids);
    m.turn = 'a';
    m.hands = Object.fromEntries(Object.entries(hands).map(([id, list]) => [id, list.map((n) => ({ n, s: 0 }))]));
    return m;
  };

  it('frees the rank from every hand', () => {
    const m = table({ a: [1, 2], b: [2, 3], c: [4, 5] });
    const result = play(m, hit(2), pot(2));
    expect(result).toMatchObject({ keeps: true, shed: { a: [{ n: 2 }], b: [{ n: 2 }] } });
    expect([m.hands.a.length, m.hands.b.length, m.hands.c.length]).toEqual([1, 1, 2]);
  });

  it('lets somebody else win on your shot, and the shooter first on a tie', () => {
    expect(play(table({ a: [1, 2], b: [3], c: [3] }), hit(3), pot(3)).rackEnd.winners).toEqual(['b']);
    expect(play(table({ a: [3], b: [3], c: [4] }), hit(3), pot(3)).rackEnd.winners).toEqual(['a']);
  });

  it('puts the balls back after a foul and costs one card that is still in play', () => {
    const m = table({ a: [1, 2], b: [2, 3], c: [4, 5] });
    const result = play(m, hit(2), pot(2), pot(0));
    expect(result).toMatchObject({ foul: 'scratch', potted: [], back: [2], drew: 'a' });
    expect(m.hands.a).toHaveLength(3);
    expect(m.hands.b).toHaveLength(2);
    expect(m.balls.some((b) => b.id === 2)).toBe(true);
    for (const c of m.hands.a) expect(m.balls.some((b) => b.id === c.n)).toBe(true);
  });
});

describe('Three-cushion', () => {
  const rails = (n) => Array.from({ length: n }, () => rail(0));

  it('scores only with three cushions before the second ball', () => {
    const m = match('carom');
    expect(play(m, hit(2), ...rails(3), hit(1))).toMatchObject({ keeps: true, points: 1 });
    expect(play(m, rail(0), hit(2), ...rails(2), hit(1))).toMatchObject({ keeps: true });
    expect(m).toMatchObject({ turn: 'a', run: 2, scores: { a: 2, b: 0 }, cueId: 0 });
    expect(play(m, hit(2), ...rails(2), hit(1), rail(0))).toMatchObject({ keeps: false, cushions: 2, touched: 2 });
    expect(m).toMatchObject({ turn: 'b', cueId: 1, run: 0 });
    // The second player strikes the yellow ball
    expect(play(m, hit(2, 1), rail(1), rail(1), rail(1), { type: 'hit', a: 0, b: 1 })).toMatchObject({ keeps: true });
  });

  it('follows the easier variants', () => {
    expect(play(match('carom', ['a', 'b'], { cushions: 0 }), hit(2), hit(1)).keeps).toBe(true);
    expect(play(match('carom', ['a', 'b'], { cushions: 1 }), hit(2), hit(1)).keeps).toBe(false);
  });

  it('ends at the target or when the innings are used up', () => {
    const m = match('carom', ['a', 'b'], { points: 3 });
    for (let i = 0; i < 3; i++) play(m, ...rails(3), hit(2), hit(1));
    expect(m).toMatchObject({ winners: ['a'], how: 'points' });

    const slow = match('carom', ['a', 'b'], { points: 3 });
    play(slow, ...rails(3), hit(2), hit(1));
    let shots = 0;
    while (!slow.winners && shots < 100) {
      play(slow, rail(0));
      shots += 1;
    }
    expect(slow).toMatchObject({ winners: ['a'], how: 'innings' });
    expect(shots).toBe(36);
  });
});

describe('Leaving and timing out', () => {
  it('passes the turn with ball in hand, and gives up after three in a row', () => {
    const m = opened('eight');
    const by = m.turn;
    expect(applyTimeout(m)).toEqual({ by, count: 1, out: false });
    expect(m).toMatchObject({ ballInHand: 'any' });
    m.turn = by;
    applyTimeout(m);
    m.turn = by;
    expect(applyTimeout(m).out).toBe(true);
    const active = opened('eight');
    active.timeouts[active.turn] = 2;
    const shooter = active.turn;
    play(active, hit(1), rail(1));
    expect(active.timeouts[shooter]).toBe(0);
  });

  it('keeps going while both sides still have somebody', () => {
    const three = opened('nine', ['a', 'b', 'c']);
    removePlayer(three, three.turn);
    expect(three).toMatchObject({ winners: null, turn: 'c', ballInHand: 'any' });
    removePlayer(three, 'a');
    expect(three.winners).toEqual(['c']);

    const teams = opened('eight', ['a', 'b', 'c', 'd']);
    expect(teams.turn).toBe('b');
    removePlayer(teams, 'b');
    expect(teams).toMatchObject({ winners: null, turn: 'd' });
    removePlayer(teams, 'd');
    expect(teams.winners).toEqual(['a', 'c']);
  });

  it('skips people who left', () => {
    const m = opened('nine', ['a', 'b', 'c']);
    removePlayer(m, 'c');
    play(m, hit(1), rail(1));
    expect(m.turn).toBe('a');
  });
});

describe('Input from the page', () => {
  it('accepts a real shot and refuses made-up ones', () => {
    const shot = { ...packShot({ dx: 0.6, dy: -0.8, power: 0.5, sx: 0.3, sy: -0.2 }), n: 0 };
    expect(validatePoolShot(shot)).toMatchObject({ ok: true, place: null });
    expect(validatePoolShot({ ...shot, x: 100, y: -5 }).place).toEqual({ x: 100, y: -5 });
    for (const bad of [{ a: 5e6 }, { a: 0, b: 0 }, { p: 0 }, { p: 2000 }, { p: 0.5 }, { s: 900, t: 900 }, { a: NaN }, { b: '1' }, { n: null }]) {
      expect(validatePoolShot({ ...shot, ...bad }).ok).toBe(false);
    }
    expect(validatePoolAim(null).ok).toBe(false);
    expect(validatePoolAim({ ...shot, p: 0 }).ok).toBe(true);
  });

  it('cleans the settings', () => {
    expect(sanitizeSettings(GAME_TYPES.POOL, { mode: 'snooker', racks: 99, turnMs: 1, guide: 'x' })).toEqual(DEFAULT_SETTINGS.pool);
    expect(sanitizeSettings(GAME_TYPES.POOL, { mode: 'carom', points: 10, cushions: 0 })).toMatchObject({ mode: 'carom', points: 10, cushions: 0 });
  });

  it.each(POOL_MODES)('explains %s in two lines', (mode) => {
    expect(GAME_META.pool.getRules({ mode })).toHaveLength(2);
  });

  it('plays a whole random match in every mode without getting stuck', () => {
    for (const mode of POOL_MODES) {
      const rng = seeded(77);
      const m = createPoolMatch(['a', 'b', 'c'], settings({ mode, points: 3, cushions: 0 }), { rng });
      let shots = 0;
      while (!m.winners && shots < 400) {
        const cue = m.balls.find((b) => b.id === m.cueId);
        const legal = legalTargets(m);
        const pool = m.balls.filter((b) => b.id !== m.cueId && (legal.length === 0 || legal.includes(b.id)));
        const aim = pool[Math.floor(rng() * pool.length)];
        const len = Math.hypot(aim.x - cue.x, aim.y - cue.y);
        const sim = simulateShot(m, packShot({ dx: (aim.x - cue.x) / len, dy: (aim.y - cue.y) / len, power: 0.4 + rng() * 0.6 }));
        applyShot(m, sim.run(), rng);
        if (!m.winners) expect(m.balls.filter((b) => b.id === 0)).toHaveLength(1); // The last shot of a match may be a scratch
        expect(new Set(m.balls.map((b) => b.id)).size).toBe(m.balls.length);
        shots += 1;
      }
      expect(m.winners, mode).toBeTruthy();
    }
  }, 30_000);
});
