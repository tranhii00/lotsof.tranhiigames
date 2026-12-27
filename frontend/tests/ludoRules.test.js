import { describe, expect, it } from 'vitest';
import {
  DOOR,
  RING,
  SKILLS,
  STABLE,
  TOP,
  act,
  applyTimeout,
  bestMove,
  cellOf,
  createLudoMatch,
  homeCell,
  isGift,
  isHome,
  legalMoves,
  removeLudoPlayer,
  ringCell,
  riderOf,
} from '../shared/ludoRules.js';

const FULL = { mode: 'classic', quick: false, turnMs: 15000 };
const QUICK = { ...FULL, quick: true };
const TEAMS = { a: 'A', b: 'B', c: 'A', d: 'B' };
/** A die that shows these numbers in turn. */
const dice = (...faces) => () => (faces.shift() - 1) / 6 + 0.01;
const start = (ids = ['a', 'b'], settings = FULL, extra = {}) => createLudoMatch(ids, settings, { rng: () => 0, ...extra });
const roll = (m, ...faces) => act(m, m.turn, { t: 'roll' }, dice(...faces));
const kinds = (r) => r.events.map((e) => e.t);

describe('The board', () => {
  it('is one closed ring of 56 different squares, each next to the last', () => {
    const cells = Array.from({ length: RING }, (_, n) => ringCell(n));
    expect(new Set(cells.map(String)).size).toBe(RING);
    cells.forEach(([x, y], n) => {
      const [u, v] = cells[(n + 1) % RING];
      expect(Math.abs(x - u) + Math.abs(y - v), `after ${n}`).toBe(1);
    });
  });

  it('puts every home column behind the door of its colour', () => {
    for (let q = 0; q < 4; q++) {
      const [x, y] = cellOf(q, DOOR, 0);
      const [u, v] = homeCell(q, 1);
      expect(Math.abs(x - u) + Math.abs(y - v)).toBe(1);
      expect(cellOf(q, TOP, 0)).toEqual(homeCell(q, 6));
      for (let s = 1; s <= 6; s++) for (let n = 0; n < RING; n++) expect(homeCell(q, s)).not.toEqual(ringCell(n));
    }
    expect([0, 1, 2, 3].map((q) => cellOf(q, 0, 0))).toEqual([[8, 0], [14, 8], [6, 14], [0, 6]]);
  });
});

describe('Coming out and rolling', () => {
  it.each([2, 3, 4, 5])('a %i does not open the stable; three tries, then the next player', (face) => {
    const m = start();
    expect(kinds(roll(m, face))).toEqual(['roll', 'stuck']);
    expect(m.turn).toBe('a');
    roll(m, face);
    roll(m, face);
    expect(m.turn).toBe('b');
  });

  it('gives the extra tries only to somebody with a horse to bring out', () => {
    const m = start();
    m.horses.a = [TOP, TOP - 1, TOP - 2, DOOR + 2]; // Only waits for a 3
    roll(m, 4);
    expect(m).toMatchObject({ turn: 'b', tries: 0 });
    m.turn = 'a';
    m.horses.a[3] = STABLE;
    roll(m, 4);
    expect(m).toMatchObject({ turn: 'a', tries: 1 });
  });

  it('a 6 nobody can use rolls again, and is not one of the three tries', () => {
    const m = start();
    m.horses.a = [TOP, TOP - 1, TOP - 2, DOOR + 2];
    roll(m, 6);
    expect(m).toMatchObject({ turn: 'a', phase: 'roll', tries: 0 });
  });

  it.each([1, 6])('a %i brings a horse out and rolls again', (face) => {
    const m = start();
    expect(kinds(roll(m, face))).toEqual(['roll', 'move', 'again']);
    expect(m.horses.a[0]).toBe(0);
    expect(m).toMatchObject({ turn: 'a', phase: 'roll' });
  });

  it('needs the start square free of the own colour', () => {
    const m = start();
    m.horses.a = [0, STABLE, STABLE, STABLE];
    m.die = 6;
    expect(legalMoves(m).map((x) => [x.from, x.to])).toEqual([[0, 6]]);
  });

  it('lets the player choose when several horses can go', () => {
    const m = start();
    m.horses.a = [3, 20, STABLE, STABLE];
    expect(kinds(roll(m, 4))).toEqual(['roll']);
    expect(m.phase).toBe('move');
    expect(act(m, 'a', { t: 'roll' }).ok).toBe(false);
    expect(act(m, 'b', { t: 'move', i: 1 }).ok).toBe(false);
    expect(act(m, 'a', { t: 'move', i: 2 }).ok).toBe(false);
    expect(act(m, 'a', { t: 'move', i: 1 }).ok).toBe(true);
    expect(m.horses.a[1]).toBe(24);
    expect(m.turn).toBe('b');
  });

  it('any horse in the stable may be tapped to come out', () => {
    const m = start();
    m.horses.a = [10, STABLE, STABLE, STABLE];
    roll(m, 6);
    expect(m.phase).toBe('move');
    expect(act(m, 'a', { t: 'move', i: 3 }).ok).toBe(true);
    expect(m.horses.a.filter((p) => p === 0)).toHaveLength(1);
  });
});

describe('Meeting other horses', () => {
  // b starts half a ring away: their square 0 is a's square 28
  it('kicks the horse it lands on back to its stable', () => {
    const m = start();
    m.horses.a = [25, STABLE, STABLE, STABLE];
    m.horses.b = [0, STABLE, STABLE, STABLE];
    const r = roll(m, 3);
    expect(kinds(r)).toEqual(['roll', 'move', 'kick']);
    expect(r.events[2]).toMatchObject({ by: 'a', id: 'b', i: 0, from: 0 });
    expect(m.horses.b[0]).toBe(STABLE);
    expect(m.kicks.a).toBe(1);
  });

  it('never jumps over a horse, its own included', () => {
    for (const setUp of [(m) => { m.horses.b = [0, STABLE, STABLE, STABLE]; }, (m) => { m.horses.a[1] = 28; }]) {
      const m = start();
      m.horses.a = [25, STABLE, STABLE, STABLE];
      setUp(m);
      m.die = 4;
      expect(legalMoves(m).filter((x) => x.i === 0)).toEqual([]);
    }
  });

  it('cannot land on its own horse, nor on the partner', () => {
    const m = start(['a', 'b', 'c', 'd'], FULL, { teams: TEAMS });
    m.horses.a = [25, STABLE, STABLE, STABLE];
    m.horses.c = [0, STABLE, STABLE, STABLE];
    m.die = 3;
    expect(legalMoves(m)).toEqual([]);
  });

  it('kicks a horse off the start square when coming out', () => {
    const m = start();
    m.horses.b = [28, STABLE, STABLE, STABLE];
    roll(m, 6);
    expect(m.horses.a[0]).toBe(0);
    expect(m.horses.b[0]).toBe(STABLE);
  });

  it('can still kick a horse waiting at its door, but not one in the home column', () => {
    const m = start();
    m.horses.a = [25, STABLE, STABLE, STABLE];
    m.horses.b = [DOOR, DOOR + 3, STABLE, STABLE];
    roll(m, 2); // b's door is a's square 27
    expect(m.horses.b).toEqual([STABLE, DOOR + 3, STABLE, STABLE]);
  });
});

describe('Going home', () => {
  const at = (pos, others = [STABLE, STABLE, STABLE], settings = FULL) => {
    const m = start(['a', 'b'], settings);
    m.horses.a = [pos, ...others];
    return m;
  };
  const targets = (m, die) => legalMoves(m, 'a', die).filter((x) => x.i === 0).map((x) => x.to - DOOR);

  it('traditional: stop at the door, climb with the number rolled, then one slot at a time', () => {
    expect(targets(at(53), 3)).toEqual([]);
    expect(targets(at(53), 2)).toEqual([0]);
    expect(targets(at(DOOR), 4)).toEqual([4]);
    expect(targets(at(DOOR + 4), 4)).toEqual([]);
    expect(targets(at(DOOR + 4), 5)).toEqual([5]);
    expect(targets(at(DOOR + 4), 1)).toEqual([]);
    expect([1, 2, 3, 4, 5, 6].flatMap((d) => targets(at(TOP), d))).toEqual([]);
  });

  it('is stopped by a horse in the way', () => {
    expect(targets(at(DOOR, [DOOR + 3, STABLE, STABLE]), 5)).toEqual([]);
    expect(targets(at(DOOR, [DOOR + 6, STABLE, STABLE]), 5)).toEqual([5]);
    expect(targets(at(DOOR + 5, [DOOR + 6, STABLE, STABLE]), 6)).toEqual([]);
  });

  it('quick: runs straight on, but not past the end or over a horse', () => {
    expect(targets(at(53, [STABLE], QUICK), 5)).toEqual([3]);
    expect(targets(at(DOOR + 4, [STABLE], QUICK), 2)).toEqual([6]);
    expect(targets(at(DOOR + 4, [STABLE], QUICK), 3)).toEqual([]);
    expect(targets(at(53, [DOOR + 2], QUICK), 5)).toEqual([]);
  });

  it('wins with 6-5-4-3, not with four horses anywhere', () => {
    const m = at(DOOR + 4, [TOP, DOOR + 5, DOOR + 2]);
    expect(isHome(m, 'a')).toBe(false);
    const r = roll(m, 3);
    expect(kinds(r)).toEqual(['roll', 'move', 'win']);
    expect(m).toMatchObject({ phase: 'over', winners: ['a'], how: 'win' });
    expect(act(m, 'a', { t: 'roll' }).ok).toBe(false);
  });
});

describe('Two against two', () => {
  it('a player who is done moves the partner, and both win together', () => {
    const m = start(['a', 'b', 'c', 'd'], QUICK, { teams: TEAMS });
    m.horses.a = [TOP, DOOR + 5];
    m.horses.c = [TOP, DOOR + 1];
    expect(riderOf(m, 'a')).toBe('c');
    expect(kinds(roll(m, 4))).toEqual(['roll', 'move', 'win']);
    expect(m.winners).toEqual(['a', 'c']);
  });

  it('goes on when only one of the two is done', () => {
    const m = start(['a', 'b', 'c', 'd'], QUICK, { teams: TEAMS });
    m.horses.a = [TOP, DOOR + 1];
    expect(kinds(roll(m, 4))).toEqual(['roll', 'move', 'home']);
    expect(m).toMatchObject({ phase: 'roll', turn: 'b', winners: null });
  });
});

describe('Skills', () => {
  const SKILL = { ...QUICK, mode: 'skill' };
  const having = (skill, horses) => {
    const m = start(['a', 'b'], SKILL);
    m.skills.a = [skill];
    if (horses) m.horses.a = horses;
    return m;
  };

  it('are given on a gift square, two at most', () => {
    const m = start(['a', 'b'], SKILL);
    const gift = Array.from({ length: 14 }, (_, i) => i).find(isGift);
    m.skills.a = [];
    m.horses.a = [gift - 2, STABLE];
    const r = roll(m, 2, 1);
    expect(r.events.find((e) => e.t === 'gift')).toEqual({ t: 'gift', by: 'a', skill: SKILLS[0] });
    m.turn = 'a';
    m.skills.a = ['leap', 'leap'];
    m.horses.a = [gift - 2, STABLE];
    expect(kinds(roll(m, 2, 1))).not.toContain('gift');
  });

  it('shield: nobody can land there until it wears off', () => {
    const m = having('shield', [28 + 3, STABLE]);
    m.horses.b = [0, STABLE];
    expect(act(m, 'a', { t: 'skill', skill: 'shield', i: 1 }).ok).toBe(false); // Not in the stable
    expect(act(m, 'a', { t: 'skill', skill: 'shield', i: 0 }).ok).toBe(true);
    expect(m.skills.a).toEqual([]);
    expect(legalMoves(m, 'b', 3)).toEqual([]);
    m.shields.a[0] = 0;
    expect(legalMoves(m, 'b', 3)[0].kick).toEqual({ id: 'a', i: 0 });
  });

  it('double, choose and leap', () => {
    let m = having('double', [5, STABLE]);
    act(m, 'a', { t: 'skill', skill: 'double' });
    roll(m, 4);
    expect(m.horses.a[0]).toBe(13);

    m = having('choose', [STABLE, STABLE]);
    expect(act(m, 'a', { t: 'skill', skill: 'choose', die: 7 }).ok).toBe(false);
    expect(m.skills.a).toEqual(['choose']);
    act(m, 'a', { t: 'skill', skill: 'choose', die: 6 });
    expect(m.horses.a).toContain(0);

    m = having('leap', [25, STABLE]);
    m.horses.b = [0, STABLE];
    expect(legalMoves(m, 'a', 5)).toEqual([]);
    act(m, 'a', { t: 'skill', skill: 'leap' });
    expect(act(m, 'a', { t: 'skill', skill: 'leap' }).ok).toBe(false);
    roll(m, 5);
    expect(m.horses.a[0]).toBe(30);
    expect(m.using).toBe(null);
  });
});

describe('Clock and leaving', () => {
  it('plays for somebody who is late, and puts them out the third time in a row', () => {
    const m = start();
    for (let i = 0; i < 2; i++) {
      m.turn = 'a';
      expect(applyTimeout(m, dice(3)).out).toBe(false);
    }
    m.turn = 'a';
    expect(applyTimeout(m, dice(3))).toMatchObject({ by: 'a', out: true });
  });

  it('takes the horses of a player who left off the ring and goes on', () => {
    const m = start(['a', 'b', 'c']);
    m.horses.a = [10, DOOR + 2, STABLE, STABLE];
    removeLudoPlayer(m, 'a', 'forfeit');
    expect(m.horses.a).toEqual([STABLE, DOOR + 2, STABLE, STABLE]);
    expect(m.turn).toBe('b');
    expect(removeLudoPlayer(m, 'a')).toBe(null);
    removeLudoPlayer(m, 'c');
    expect(m).toMatchObject({ phase: 'over', winners: ['b'], how: 'forfeit' });
  });

  describe('2v2: giving up is never a short cut', () => {
    const without = (id, horses) => {
      const m = start(['a', 'b', 'c', 'd'], QUICK, { teams: TEAMS });
      Object.assign(m.horses, horses);
      removeLudoPlayer(m, id);
      return m;
    };

    it('a partner who had finished still has to bring the other horses home, and wins alone', () => {
      const m = without('c', { a: [TOP, DOOR + 5], c: [TOP, DOOR + 1] });
      expect(m).toMatchObject({ phase: 'roll', turn: 'a', winners: null });
      expect(m.horses.c).toEqual([TOP, DOOR + 1]);
      expect(riderOf(m, 'a')).toBe('c');
      expect(kinds(roll(m, 4))).toEqual(['roll', 'move', 'win']);
      expect(m).toMatchObject({ winners: ['a'], how: 'win' });
    });

    it('bringing only the own horses home is not enough', () => {
      const m = without('c', { a: [TOP, DOOR + 1], c: [20, STABLE] });
      expect(kinds(roll(m, 4))).toEqual(['roll', 'move', 'home']);
      expect(m).toMatchObject({ phase: 'roll', turn: 'b', winners: null });
    });

    it('a player who had finished and leaves does not win', () => {
      const m = without('a', { a: [TOP, DOOR + 5], c: [TOP, DOOR + 1] });
      expect(m.turn).toBe('b');
      m.turn = 'c';
      roll(m, 4);
      expect(m.winners).toEqual(['c']);
    });

    it('a shield on their horse still wears off', () => {
      const m = start(['a', 'b', 'c', 'd'], { ...QUICK, mode: 'skill' }, { teams: TEAMS });
      m.horses.c = [20, STABLE];
      m.shields.c = [3, 0];
      removeLudoPlayer(m, 'c');
      for (let i = 0; i < 30 && m.shields.c[0]; i++) applyTimeout(Object.assign(m, { timeouts: { a: 0, b: 0, d: 0 } }), dice(2, 1));
      expect(m.shields.c[0]).toBe(0);
    });

    it('the others win when both are gone', () => {
      const m = without('c', {});
      removeLudoPlayer(m, 'a');
      expect(m).toMatchObject({ phase: 'over', winners: ['b', 'd'], how: 'forfeit' });
    });
  });
});

describe('Whole matches played by themselves', () => {
  const settings = ['classic', 'skill'].flatMap((mode) => [true, false].map((quick) => ({ ...FULL, mode, quick })));
  it.each(settings)('$mode, quick $quick: always ends, never two horses on one square', (set) => {
    for (const [n, teams] of [[2], [3], [4], [4, TEAMS]]) {
      for (let run = 0; run < (set.quick ? 12 : 4); run++) {
        const ids = ['a', 'b', 'c', 'd'].slice(0, n);
        const m = createLudoMatch(ids, set, { teams: teams || null, starter: run });
        let steps = 0;
        while (m.phase !== 'over' && steps++ < 20_000) {
          const by = m.turn;
          const skill = m.phase === 'roll' && !m.using && Math.random() < 0.5 && m.skills[by][0];
          const i = m.horses[riderOf(m, by)].findIndex((p, k) => p >= 0 && p <= DOOR && !m.shields[riderOf(m, by)][k]);
          const a = m.phase === 'move' ? { t: 'move', i: bestMove(m).i }
            : skill && (skill !== 'shield' || i >= 0) ? { t: 'skill', skill, i, die: 6 } : { t: 'roll' };
          const r = act(m, by, a);
          if (teams && run % 2 && steps === 40) removeLudoPlayer(m, 'c');
          if (r.error) throw new Error(r.error);
          const cells = ids.flatMap((id) => m.horses[id].filter((p) => p !== STABLE).map((p) => String(cellOf(m.quarters[id], p, 0))));
          if (new Set(cells).size !== cells.length) throw new Error(`Two horses on one square after ${JSON.stringify(r.events)}`);
        }
        expect(m.phase).toBe('over');
        const side = teams && ids.filter((id) => teams[id] === teams[m.winners[0]] && !m.quit[id]);
        expect(m.winners).toEqual(side || [m.winners[0]]);
      }
    }
  }, 20_000);
});
