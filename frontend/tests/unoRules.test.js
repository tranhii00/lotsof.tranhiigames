import { describe, expect, it } from 'vitest';
import {
  MERCY_LIMIT,
  act,
  activeIds,
  applyTimeout,
  canCallUno,
  canJumpIn,
  canPlay,
  cardOf,
  createUnoMatch,
  deckSize,
  drawValue,
  isWild,
  needsTarget,
  removeUnoPlayer,
  startHand,
  viewEvents,
  viewUno,
} from '../shared/unoRules.js';

const SETTINGS = { mode: 'classic', target: 0, stack: false, jumpIn: false, sevenZero: false, turnMs: 20_000 };

function seeded(seed) {
  let s = seed;
  return () => {
    s = (s * 1_664_525 + 1_013_904_223) % 4_294_967_296;
    return s / 4_294_967_296;
  };
}

/** Sets the table by hand: hands and top card as 'r5', 'gskip', 'ww4'. */
function table(hands, top, settings = {}, options = {}) {
  const m = createUnoMatch(Object.keys(hands), { ...SETTINGS, ...settings }, { rng: seeded(1), ...options });
  const free = Array.from({ length: deckSize(m.mode) }, (_, id) => id);
  const take = (name) => {
    const at = free.findIndex((id) => cardOf(m.mode, id).c === name[0] && cardOf(m.mode, id).v === name.slice(1));
    if (at < 0) throw new Error(`no ${name}`);
    return free.splice(at, 1)[0];
  };
  for (const [id, names] of Object.entries(hands)) m.hands[id] = names.map(take);
  m.discard = [take(top)];
  m.color = top[0];
  const stack = (options.deck || []).map(take);
  m.deck = [...free, ...stack.reverse()];
  const find = (id, name) => m.hands[id].find((c) => cardOf(m.mode, c).c === name[0] && cardOf(m.mode, c).v === name.slice(1));
  const play = (id, name, more) => act(m, id, { t: 'play', card: find(id, name), ...more }, seeded(2));
  return { m, find, play, count: (id) => m.hands[id].length, act: (id, t, more) => act(m, id, { t, ...more }, seeded(3)) };
}

describe('UNO decks', () => {
  it('has the 108 classic cards', () => {
    expect(deckSize('classic')).toBe(108);
    const all = Array.from({ length: 108 }, (_, i) => cardOf('classic', i));
    expect(all.filter((c) => c.v === '0')).toHaveLength(4);
    expect(all.filter((c) => c.c === 'r')).toHaveLength(25);
    expect(all.filter(isWild)).toHaveLength(8);
  });
  it('has the 168 No Mercy cards', () => {
    expect(deckSize('nomercy')).toBe(168);
  });
  it('deals 7 cards each and turns a number card', () => {
    for (let seed = 1; seed < 60; seed++) {
      const m = createUnoMatch(['a', 'b', 'c'], { ...SETTINGS, mode: seed % 2 ? 'classic' : 'nomercy' }, { rng: seeded(seed) });
      expect(activeIds(m).map((id) => m.hands[id].length)).toEqual([7, 7, 7]);
      expect(cardOf(m.mode, m.discard[0]).v).toMatch(/^\d$/);
    }
  });
});

describe('UNO classic', () => {
  it('matches colour, number or symbol, and wilds go on anything', () => {
    const { m, find } = table({ a: ['r3', 'g5', 'g7', 'wwild'], b: ['b1'] }, 'r5');
    expect(canPlay(m, find('a', 'r3'))).toBe(true);
    expect(canPlay(m, find('a', 'g5'))).toBe(true);
    expect(canPlay(m, find('a', 'g7'))).toBe(false);
    expect(canPlay(m, find('a', 'wwild'))).toBe(true);
  });

  it('refuses other people\'s turns, foreign cards and a wild without a colour', () => {
    const t = table({ a: ['r3', 'wwild', 'b1'], b: ['r4', 'b2'] }, 'r5');
    expect(t.play('b', 'r4').ok).toBe(false);
    expect(act(t.m, 'a', { t: 'play', card: t.find('b', 'r4') }).ok).toBe(false);
    expect(t.play('a', 'wwild').ok).toBe(false);
    expect(t.play('a', 'wwild', { color: 'x' }).ok).toBe(false);
    expect(t.play('a', 'wwild', { color: 'b' }).ok).toBe(true);
    expect(t.m).toMatchObject({ color: 'b', turn: 'b' });
  });

  it('draws one card and may play it at once', () => {
    const t = table({ a: ['g1', 'g2'], b: ['b1', 'b2'] }, 'r5', {}, { deck: ['r9'] });
    t.act('a', 'draw');
    expect(t.m).toMatchObject({ phase: 'drawn', turn: 'a' });
    expect(t.play('a', 'g1').ok).toBe(false); // Only the card just drawn
    expect(t.play('a', 'r9').ok).toBe(true);
    expect(t.m.turn).toBe('b');
  });

  it('may keep the drawn card, and loses the turn when it does not fit', () => {
    const t = table({ a: ['g1', 'g2'], b: ['b1', 'b2'] }, 'r5', {}, { deck: ['r9', 'y1'] });
    t.act('a', 'draw');
    expect(t.act('a', 'keep').ok).toBe(true);
    expect(t.m.turn).toBe('b');
    t.act('b', 'draw');
    expect(t.m).toMatchObject({ turn: 'a', phase: 'play' });
  });

  it('skip, reverse and +2 with four players', () => {
    const t = table({ a: ['rskip', 'b1', 'b2'], b: ['b3', 'b4'], c: ['rrev', 'b5', 'b6'], d: ['b7', 'b8', 'b9'] }, 'r5');
    t.play('a', 'rskip');
    expect(t.m.turn).toBe('c');
    t.play('c', 'rrev');
    expect(t.m).toMatchObject({ dir: -1, turn: 'b' });
    const u = table({ a: ['rd2', 'b1', 'b2'], b: ['b3', 'b4'], c: ['r1', 'b5'] }, 'r5');
    u.play('a', 'rd2');
    expect(u.count('b')).toBe(4);
    expect(u.m).toMatchObject({ turn: 'c', pending: 0 });
  });

  it('reverse acts like skip with two players', () => {
    const t = table({ a: ['rrev', 'b1', 'b2'], b: ['b3', 'b4'] }, 'r5');
    t.play('a', 'rrev');
    expect(t.m.turn).toBe('a');
  });

  it('a bluffed +4 costs the bluffer 4 cards and the challenger plays on', () => {
    const t = table({ a: ['ww4', 'r1', 'b2'], b: ['b3', 'b4'] }, 'r5');
    t.play('a', 'ww4', { color: 'b' });
    expect(viewUno(t.m, 'b').mayChallenge).toBe(true);
    expect(viewUno(t.m, 'a').mayChallenge).toBe(false);
    const { events } = t.act('b', 'challenge');
    expect(events[0]).toMatchObject({ t: 'challenge', guilty: true });
    expect([t.count('a'), t.count('b')]).toEqual([6, 2]);
    expect(t.m).toMatchObject({ turn: 'b', color: 'b', pending: 0 });
  });

  it('a wrong challenge costs 6 cards and the turn', () => {
    const t = table({ a: ['ww4', 'g5', 'b2'], b: ['b3', 'b4'], c: ['b6', 'b7'] }, 'r5'); // Same number, other colour: allowed
    t.play('a', 'ww4', { color: 'b' });
    t.act('b', 'challenge');
    expect([t.count('a'), t.count('b')]).toEqual([2, 8]);
    expect(t.m.turn).toBe('c');
  });

  it('shows the challenged hand to nobody else', () => {
    const t = table({ a: ['ww4', 'r1', 'b2'], b: ['b3', 'b4'], c: ['b6'] }, 'r5');
    t.play('a', 'ww4', { color: 'b' });
    const { events } = t.act('b', 'challenge');
    expect(viewEvents(events, 'b')[0].hand).toHaveLength(2);
    expect(viewEvents(events, 'c')[0].hand).toBeNull();
    expect(viewEvents(events, 'watcher')[0].hand).toBeNull();
  });

  it('stacks +2 on +2 only when the house rule is on', () => {
    const off = table({ a: ['rd2', 'b1', 'b2'], b: ['gd2', 'b4'], c: ['b5', 'b6'] }, 'r5');
    off.play('a', 'rd2');
    expect(off.count('b')).toBe(4);
    const on = table({ a: ['rd2', 'b1', 'b2'], b: ['gd2', 'b4', 'b7'], c: ['b5', 'b6'] }, 'r5', { stack: true });
    on.play('a', 'rd2');
    expect(on.m).toMatchObject({ turn: 'b', pending: 2 });
    expect(on.play('b', 'b4').ok).toBe(false);
    on.play('b', 'gd2');
    expect(on.count('c')).toBe(6);
    expect(on.m).toMatchObject({ turn: 'a', pending: 0 });
  });

  it('catches a forgotten UNO until the next player starts', () => {
    const t = table({ a: ['r1', 'b1'], b: ['r2', 'b2', 'b3'], c: ['r3', 'b4', 'b5'] }, 'r5');
    t.play('a', 'r1');
    expect(viewUno(t.m, 'c').risk).toBe('a');
    expect(t.act('a', 'catch').ok).toBe(false);
    expect(t.act('c', 'catch').ok).toBe(true);
    expect(t.count('a')).toBe(3);
    expect(t.m.turn).toBe('b'); // Nobody lost a turn
    const late = table({ a: ['r1', 'b1'], b: ['r2', 'b2', 'b3'] }, 'r5');
    late.play('a', 'r1');
    late.play('b', 'r2');
    expect(late.act('b', 'catch').ok).toBe(false);
  });

  it('saying UNO before or right after the card keeps you safe', () => {
    const t = table({ a: ['r1', 'b1', 'b9'], b: ['r2', 'b2', 'b3'] }, 'r5');
    expect(canCallUno(t.m, 'a', t.m.hands.a)).toBe(false); // Three cards: too early
    const early = table({ a: ['r1', 'b1'], b: ['r2', 'b2', 'b3'] }, 'r5');
    early.act('a', 'uno');
    early.play('a', 'r1');
    expect(early.m.risk).toBeNull();
    const late = table({ a: ['r1', 'b1'], b: ['r2', 'b2', 'b3'] }, 'r5');
    late.play('a', 'r1');
    expect(late.act('a', 'uno').ok).toBe(true);
    expect(late.act('b', 'catch').ok).toBe(false);
  });

  it('going out on +2 makes the next player draw before counting points', () => {
    const t = table({ a: ['rd2'], b: ['b3', 'bskip', 'wwild'] }, 'r5', { target: 500 }, { deck: ['g9', 'g8'] });
    t.play('a', 'rd2');
    expect(t.m).toMatchObject({ phase: 'hand_over', winners: null, scores: { a: 3 + 20 + 50 + 17 } });
    startHand(t.m, seeded(4));
    expect(t.m).toMatchObject({ round: 2, turn: 'b', phase: 'play', scores: { a: 90 } });
  });

  it('jump-in takes the turn with the very same card', () => {
    const t = table({ a: ['r1', 'b1', 'b2'], b: ['g2', 'b3'], c: ['r1', 'g1', 'b4'], d: ['g3', 'g4'] }, 'r5', { jumpIn: true });
    t.play('a', 'r1');
    expect(canJumpIn(t.m, t.find('c', 'g1'))).toBe(false);
    expect(t.play('c', 'r1').ok).toBe(true);
    expect(t.m.turn).toBe('d');
    const off = table({ a: ['r1', 'b1', 'b2'], b: ['g2', 'b3'], c: ['r1', 'b4'] }, 'r5');
    off.play('a', 'r1');
    expect(off.play('c', 'r1').ok).toBe(false);
  });

  it('7 swaps two hands, 0 passes every hand on', () => {
    const t = table({ a: ['r7', 'b1'], b: ['r2', 'b2', 'b3'], c: ['r0', 'g1', 'g2', 'g3'] }, 'r5', { sevenZero: true });
    expect(t.play('a', 'r7').ok).toBe(false); // Nobody chosen
    expect(t.play('a', 'r7', { target: 'c' }).ok).toBe(true);
    expect([t.count('a'), t.count('b'), t.count('c')]).toEqual([4, 3, 1]);
    expect(t.m.risk).toBeNull();
    t.play('b', 'r2');
    t.act('c', 'draw');
    if (t.m.phase === 'drawn') t.act('c', 'keep');
    const before = { a: t.m.hands.a, b: t.m.hands.b, c: t.m.hands.c };
    t.play('a', 'r0');
    expect(t.m.hands.c).toBe(before.b);
    expect(t.m.hands.a).toBe(before.c);
  });

  it('the last card wins even when it is a 7', () => {
    const t = table({ a: ['r7'], b: ['r2', 'b2'], c: ['b3'] }, 'r5', { sevenZero: true });
    expect(needsTarget(t.m, cardOf('classic', t.find('a', 'r7')), 0)).toBe(false);
    t.play('a', 'r7');
    expect(t.m.winners).toEqual(['a']);
  });

  it('shuffles the discard pile when the deck is empty', () => {
    const t = table({ a: ['g1', 'g2'], b: ['b1', 'b2'] }, 'r5');
    t.m.discard = [...t.m.deck, ...t.m.discard];
    t.m.deck = [];
    const { events } = t.act('a', 'draw');
    expect(events[0].t).toBe('shuffle');
    expect(t.m.discard).toHaveLength(1);
  });
});

describe('UNO 2v2', () => {
  const teams = { a: 'A', b: 'B', c: 'A', d: 'B' };
  it('partners see each other\'s cards, nobody else does', () => {
    const t = table({ a: ['r1'], b: ['r2'], c: ['r3', 'r4'], d: ['r6'] }, 'r5', {}, { teams });
    expect(viewUno(t.m, 'a').partner).toEqual({ id: 'c', hand: t.m.hands.c });
    const seen = JSON.stringify(viewUno(t.m, 'watcher'));
    expect(JSON.parse(seen)).toMatchObject({ hand: [], partner: null, counts: { a: 1, c: 2 } });
  });
  it('one partner going out wins for both and scores only the other side', () => {
    const t = table({ a: ['r1'], b: ['r2'], c: ['r3', 'r4'], d: ['r6'] }, 'r5', {}, { teams });
    t.play('a', 'r1');
    expect(t.m.winners).toEqual(['a', 'c']);
    expect(t.m.scores).toEqual({ A: 8, B: 0 });
  });
});

describe('UNO No Mercy', () => {
  const nomercy = { mode: 'nomercy' };
  it('stacks any draw card of the same or a higher value', () => {
    const t = table({ a: ['rd4', 'b1', 'b2'], b: ['gd2', 'ww6', 'b3'], c: ['gd4', 'b5', 'b6'] }, 'r5', nomercy);
    t.play('a', 'rd4');
    expect(t.play('b', 'gd2').ok).toBe(false);
    t.play('b', 'ww6', { color: 'g' });
    expect(t.count('c')).toBe(13); // +4 is lower than +6: takes all 10
    expect(t.m.turn).toBe('a');
  });
  it('draws until something fits and then has to play it', () => {
    const t = table({ a: ['g1', 'g2'], b: ['b1', 'b2'] }, 'r5', nomercy, { deck: ['y1', 'b9', 'r8'] });
    t.act('a', 'draw');
    expect(t.count('a')).toBe(5);
    expect(t.m.phase).toBe('drawn');
    expect(t.act('a', 'keep').ok).toBe(false);
    expect(t.play('a', 'r8').ok).toBe(true);
  });
  it('knocks out whoever reaches 25 cards', () => {
    const many = Array.from({ length: 16 }, (_, i) => `${'yg'[i % 2]}${1 + (i >> 1)}`);
    const t = table({ a: ['ww10', 'b1', 'b2'], b: many, c: ['b5', 'b6'] }, 'r5', nomercy);
    t.play('a', 'ww10', { color: 'b' });
    expect(t.m.out).toEqual({ b: true });
    expect(t.m.aside).toHaveLength(MERCY_LIMIT);
    expect(t.m.turn).toBe('c');
  });
  it('the last one standing wins', () => {
    const many = Array.from({ length: 16 }, (_, i) => `${'yg'[i % 2]}${1 + (i >> 1)}`);
    const t = table({ a: ['ww10', 'b1', 'b2'], b: many }, 'r5', { ...nomercy, target: 1000 });
    t.play('a', 'ww10', { color: 'b' });
    expect(t.m).toMatchObject({ phase: 'hand_over', scores: { a: 250 }, result: { how: 'mercy' } });
  });
  it('Discard All drops the whole colour, Skip Everyone plays again', () => {
    const t = table({ a: ['rall', 'r1', 'r2', 'b1', 'b2'], b: ['b3', 'b4'], c: ['rskipall', 'b5', 'b6'] }, 'r5', nomercy);
    t.play('a', 'rall');
    expect(t.count('a')).toBe(2);
    expect(cardOf('nomercy', t.m.discard.at(-1)).v).toBe('all');
    t.m.turn = 'c';
    t.play('c', 'rskipall');
    expect(t.m.turn).toBe('c');
  });
  it('Reverse Draw 4 hits the one behind, or yourself with two players', () => {
    const t = table({ a: ['wwr4', 'b1', 'b2'], b: ['b3', 'b4'], c: ['b5', 'b6'] }, 'r5', nomercy);
    t.play('a', 'wwr4', { color: 'b' });
    expect(t.count('c')).toBe(6);
    expect(t.m).toMatchObject({ dir: -1, turn: 'b' });
    const two = table({ a: ['wwr4', 'b1', 'b2'], b: ['b3', 'b4'] }, 'r5', nomercy);
    two.play('a', 'wwr4', { color: 'b' });
    expect([two.count('a'), two.count('b')]).toEqual([6, 2]);
    expect(two.m.turn).toBe('b');
  });
  it('Colour Roulette: the next player picks a colour and keeps every card turned', () => {
    const t = table({ a: ['wroulette', 'b1', 'b2'], b: ['b3', 'b4'], c: ['b5', 'b6'] }, 'r5', nomercy, { deck: ['r1', 'ww6', 'g2'] });
    t.play('a', 'wroulette');
    expect(t.m).toMatchObject({ phase: 'roulette', turn: 'b' });
    expect(t.act('b', 'draw').ok).toBe(false);
    t.act('b', 'color', { color: 'g' });
    expect(t.count('b')).toBe(5);
    expect(t.m).toMatchObject({ color: 'g', turn: 'c', phase: 'play' });
  });
});

describe('UNO without a player', () => {
  it('times out three times, then has to go', () => {
    const t = table({ a: ['g1', 'g2'], b: ['b1', 'b2'] }, 'r5', {}, { deck: ['y1', 'y2', 'y3', 'y4', 'y6', 'y7'] });
    expect(applyTimeout(t.m)).toMatchObject({ by: 'a', count: 1, out: false });
    expect(t.m.turn).toBe('b');
    applyTimeout(t.m);
    applyTimeout(t.m);
    applyTimeout(t.m);
    expect(applyTimeout(t.m)).toMatchObject({ by: 'a', count: 3, out: true });
  });
  it('goes on without somebody who left, and ends when one side is left', () => {
    const t = table({ a: ['rd2', 'b1', 'b2'], b: ['gd2', 'b4', 'b7'], c: ['b5', 'b6'] }, 'r5', { stack: true });
    t.play('a', 'rd2');
    removeUnoPlayer(t.m, 'b', 'left');
    expect(t.m).toMatchObject({ turn: 'c', pending: 0, phase: 'play' });
    removeUnoPlayer(t.m, 'c', 'forfeit');
    expect(t.m).toMatchObject({ winners: ['a'], phase: 'over', how: 'forfeit' });
  });
});

describe('UNO played to the end by random hands', () => {
  const variants = [
    ['classic', 2, {}],
    ['classic', 4, { stack: true, jumpIn: true, sevenZero: true, target: 200 }],
    ['classic', 4, { stack: true, teams: true }],
    ['nomercy', 2, { jumpIn: true }],
    ['nomercy', 3, { target: 500 }],
    ['nomercy', 4, { teams: true, jumpIn: true }],
  ];
  it.each(variants)('%s with %i players %o keeps every card and always ends', (mode, size, { teams, ...rest }) => {
    const ids = ['a', 'b', 'c', 'd'].slice(0, size);
    for (let seed = 1; seed <= 60; seed++) {
      const rng = seeded(seed * 7919);
      const m = createUnoMatch(ids, { ...SETTINGS, ...rest, mode }, { rng, teams: teams ? { a: 'A', b: 'B', c: 'A', d: 'B' } : null });
      let steps = 0;
      while (m.phase !== 'over' && steps++ < 6000) {
        if (m.phase === 'hand_over') {
          startHand(m, rng);
          continue;
        }
        const id = m.turn;
        const hand = m.hands[id];
        const color = 'rygb'[Math.floor(rng() * 4)];
        const others = activeIds(m).filter((p) => p !== id);
        const target = others[Math.floor(rng() * others.length)];
        const jumper = m.rules.jumpIn && others.find((p) => m.hands[p].some((c) => canJumpIn(m, c)));
        let done;
        if (rng() < 0.1 && seed % 5 === 0) done = { ok: true, events: applyTimeout(m, rng).events };
        else if (m.risk && rng() < 0.5) done = act(m, ids.find((p) => p !== m.risk.id && activeIds(m).includes(p)), { t: 'catch' }, rng);
        else if (jumper && rng() < 0.5) {
          const victim = activeIds(m).filter((p) => p !== jumper)[0];
          done = act(m, jumper, { t: 'play', card: m.hands[jumper].find((c) => canJumpIn(m, c)), target: victim }, rng);
        } else if (m.phase === 'roulette') done = act(m, id, { t: 'color', color }, rng);
        else if (m.challenge && rng() < 0.4) done = act(m, id, { t: 'challenge' }, rng);
        else {
          const card = hand.find((c) => canPlay(m, c));
          if (card !== undefined) done = act(m, id, { t: 'play', card, color, target }, rng);
          else done = act(m, id, { t: m.phase === 'drawn' ? 'keep' : 'draw' }, rng);
        }
        expect(done.error ?? null).toBeNull();
        const all = [...Object.values(m.hands).flat(), ...m.deck, ...m.discard, ...m.aside];
        if (all.length !== deckSize(mode) || new Set(all).size !== all.length) throw new Error(`cards lost at step ${steps}`);
        if (m.phase === 'play' && !activeIds(m).includes(m.turn)) throw new Error('turn of somebody who is out');
        if (m.pending > 0 && !m.challenge && !hand) throw new Error('penalty nobody can answer');
      }
      expect(m.phase).toBe('over');
      expect(m.winners.length).toBe(teams ? 2 : 1);
    }
  });
  it('knows how many cards each draw card is worth', () => {
    expect(['d2', 'd4', 'wr4', 'w6', 'w10', 'skip'].map((v) => drawValue({ v }))).toEqual([2, 4, 4, 6, 10, 0]);
  });
});
