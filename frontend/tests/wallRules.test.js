import { describe, expect, it } from 'vitest';
import { BOT_LEVELS, botMove } from '../shared/wallBot.js';
import {
  FAR, FENCES, MAX_ROUNDS, actWall, alive, createWallMatch, distances, fenceAt, fenceCount, fenceFits, fenceId, fenceProblem, gridOf, isGoal, lazyAction,
  mayCut, pawnMoves, removeWallPlayer, rewind, setFence, startCell, stepsLeft, turned, wallTimeout, wayOf,
} from '../shared/wallRules.js';
import { DEFAULT_SETTINGS } from '../shared/protocol.js';
import { MAZE_LIST } from '../src/utils/wallMazes.js';
import { FOES, MAZES, isOpen, starsFor } from '../src/utils/wallStore.js';
import { buildWallResult } from '../src/utils/wallText.js';

const make = (ids = ['a', 'b'], settings = {}, extra) => createWallMatch(ids, { ...DEFAULT_SETTINGS.wall_chess, ...settings }, extra);
const at = (r, c, size = 9) => r * size + c;
const sorted = (list) => [...list].sort((a, b) => a - b);

describe('Cờ Chặn Tường: board', () => {
  it('starts in the middle of the edges, with the fences of the box', () => {
    const two = make();
    expect(two.pawns).toEqual({ a: at(8, 4), b: at(0, 4) });
    expect(two.left).toEqual({ a: 10, b: 10 });
    const four = make(['a', 'b', 'c', 'd']);
    expect(four.pawns).toEqual({ a: at(8, 4), b: at(4, 0), c: at(0, 4), d: at(4, 8) });
    expect(Object.values(four.left)).toEqual([5, 5, 5, 5]);
    expect(stepsLeft(four)).toEqual({ a: 8, b: 8, c: 8, d: 8 });
    expect(Object.values(stepsLeft(make(['a', 'b', 'c'], { mode: 'crown' })))).toEqual([4, 4, 4]);
    expect(FENCES[7][2]).toBeLessThan(10);
  });

  it('blocks both steps beside a fence, and only those', () => {
    const m = make();
    m.fences = [{ id: fenceId(7, 4, false, 9), by: 'b' }]; // Below row 7, columns 4 and 5
    m.pawns.a = at(8, 4);
    expect(sorted(pawnMoves(m, 'a'))).toEqual([at(8, 3), at(8, 5)]);
    m.pawns.a = at(8, 5);
    expect(sorted(pawnMoves(m, 'a'))).toEqual([at(8, 4), at(8, 6)]);
    m.pawns.a = at(8, 6);
    expect(sorted(pawnMoves(m, 'a'))).toEqual([at(7, 6), at(8, 5), at(8, 7)]);
    const back = fenceAt(fenceId(3, 5, true, 9), 9);
    expect(back).toEqual({ r: 3, c: 5, vertical: true });
  });

  it('refuses fences that overlap or cross, lets them touch', () => {
    const grid = gridOf([fenceId(3, 3, false, 9)], 9);
    expect(fenceFits(grid, fenceId(3, 3, false, 9))).toBe(false);
    expect(fenceFits(grid, fenceId(3, 4, false, 9))).toBe(false);
    expect(fenceFits(grid, fenceId(3, 2, false, 9))).toBe(false);
    expect(fenceFits(grid, fenceId(3, 3, true, 9))).toBe(false);
    expect(fenceFits(grid, fenceId(3, 5, false, 9))).toBe(true);
    expect(fenceFits(grid, fenceId(3, 4, true, 9))).toBe(true);
    expect(fenceFits(grid, fenceId(2, 3, true, 9))).toBe(true);
    expect(turned(turned(17, 9), 9)).toBe(17);
  });

  it('never seals anybody in, and the quick test for that agrees with trying it out', () => {
    let seed = 5;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    let cuts = 0;
    for (let round = 0; round < 60; round++) {
      const size = round % 2 ? 9 : 7;
      const m = make(['a', 'b', 'c', 'd'], { size });
      m.left = { a: 99, b: 99, c: 99, d: 99 };
      const grid = gridOf([], size);
      for (let k = 0; k < 60; k++) {
        const f = Math.floor(rnd() * fenceCount(size));
        if (!fenceFits(grid, f)) continue;
        const shutOff = () => alive(m).map((id) => distances(m, grid, id).filter((d) => d === FAR).length).join();
        const before = shutOff();
        setFence(grid, f, 1);
        const sealed = shutOff() !== before;
        setFence(grid, f, 0);
        if (sealed && !mayCut(grid, f)) throw new Error(`fence ${f} cuts but mayCut says no`);
        const problem = fenceProblem(m, 'a', f, grid);
        if (problem?.shut) cuts += 1;
        if (problem === null) {
          m.fences.push({ id: f, by: 'a' });
          setFence(grid, f, 1);
          for (const n of Object.values(stepsLeft(m, grid))) expect(n).toBeLessThan(FAR);
        }
      }
    }
    expect(cuts).toBeGreaterThan(20);
  });
});

describe('Cờ Chặn Tường: jumping', () => {
  const face = () => {
    const m = make();
    m.pawns = { a: at(5, 4), b: at(4, 4) };
    return m;
  };

  it('goes straight over a neighbour', () => {
    expect(sorted(pawnMoves(face(), 'a'))).toEqual([at(3, 4), at(5, 3), at(5, 5), at(6, 4)]);
  });

  it('goes past it sideways when a fence or the edge is behind it', () => {
    const m = face();
    m.fences = [{ id: fenceId(3, 4, false, 9), by: 'b' }];
    expect(sorted(pawnMoves(m, 'a'))).toEqual([at(4, 3), at(4, 5), at(5, 3), at(5, 5), at(6, 4)]);
    m.fences.push({ id: fenceId(4, 4, true, 9), by: 'b' }); // To the right of both pawns
    expect(sorted(pawnMoves(m, 'a'))).toEqual([at(4, 3), at(5, 3), at(6, 4)]);
    const edge = make();
    edge.pawns = { a: at(1, 4), b: at(0, 4) };
    expect(sorted(pawnMoves(edge, 'a'))).toEqual([at(0, 3), at(0, 5), at(1, 3), at(1, 5), at(2, 4)]);
  });

  it('does not go over a fence between them, nor over two in a row', () => {
    const m = face();
    m.fences = [{ id: fenceId(4, 4, false, 9), by: 'b' }];
    expect(sorted(pawnMoves(m, 'a'))).toEqual([at(5, 3), at(5, 5), at(6, 4)]);
    const three = make(['a', 'b', 'c']);
    three.pawns = { a: at(5, 4), b: at(4, 4), c: at(3, 4) };
    expect(sorted(pawnMoves(three, 'a'))).toEqual([at(4, 3), at(4, 5), at(5, 3), at(5, 5), at(6, 4)]);
    three.quit = { c: 'left' };
    expect(pawnMoves(three, 'a')).toContain(at(3, 4));
  });
});

describe('Cờ Chặn Tường: a match', () => {
  it('takes turns, counts fences and tells what they cost', () => {
    const m = make();
    expect(actWall(m, 'b', { t: 'move', to: at(1, 4) }).error).toBeTruthy();
    const { events } = actWall(m, 'a', { t: 'fence', id: fenceId(0, 4, false, 9) });
    expect(events).toEqual([{ t: 'fence', by: 'a', id: fenceId(0, 4, false, 9), more: { a: 1, b: 1 } }]); // It is in my own way too
    expect(m).toMatchObject({ turn: 'b', left: { a: 9, b: 10 }, built: { a: 1 }, n: 1 });
    expect(actWall(m, 'b', { t: 'fence', id: fenceId(0, 4, false, 9) }).error).toMatch(/vướng/);
    expect(actWall(m, 'b', { t: 'move', to: at(1, 4) }).error).toBeTruthy();
    expect(actWall(m, 'b', { t: 'smash', id: fenceId(0, 4, false, 9) }).error).toMatch(/búa/);
    expect(m.n).toBe(1);
    m.left.b = 0;
    expect(actWall(m, 'b', { t: 'fence', id: 5 }).error).toMatch(/hết rào/);
  });

  it('ends when somebody arrives; a whole team wins together', () => {
    const m = make();
    m.pawns = { a: at(1, 0), b: at(4, 4) };
    expect(actWall(m, 'a', { t: 'move', to: at(0, 0) }).events.at(-1)).toEqual({ t: 'win', winners: ['a'], how: 'win' });
    expect(actWall(m, 'b', { t: 'move', to: at(5, 4) }).error).toBeTruthy();
    const team = make(['a', 'b', 'c', 'd'], { teamMode: '2v2' }, { teams: { a: 'A', b: 'B', c: 'A', d: 'B' } });
    team.pawns.a = at(1, 0);
    actWall(team, 'a', { t: 'move', to: at(0, 0) });
    expect(team.winners).toEqual(['a', 'c']);
    const crown = make(['a', 'b'], { mode: 'crown' });
    crown.pawns.a = at(5, 4);
    actWall(crown, 'a', { t: 'move', to: at(4, 4) });
    expect(crown.winners).toEqual(['a']);
  });

  it('a hammer breaks any fence once and costs the turn', () => {
    const m = make(['a', 'b'], { hammer: true });
    actWall(m, 'a', { t: 'fence', id: 20 });
    expect(actWall(m, 'b', { t: 'smash', id: 21 }).error).toBeTruthy();
    expect(actWall(m, 'b', { t: 'smash', id: 20 }).events[0]).toEqual({ t: 'smash', by: 'b', id: 20, owner: 'a' });
    expect(m).toMatchObject({ fences: [], turn: 'a', hammers: { a: 1, b: 0 }, left: { a: 9 } });
  });

  it('walks for somebody who sleeps, then puts them out', () => {
    const m = make(['a', 'b', 'c']);
    expect(wallTimeout(m)).toMatchObject({ by: 'a', out: false, events: [{ t: 'timeout', count: 1 }, { t: 'move', to: at(7, 4) }] });
    expect(m.turn).toBe('b');
    m.turn = 'a';
    wallTimeout(m);
    m.turn = 'a';
    expect(wallTimeout(m)).toMatchObject({ by: 'a', out: true });
    m.turn = 'b';
    actWall(m, 'b', lazyAction(m));
    expect(m.late.b).toBe(0);
  });

  it('goes on without somebody who leaves, wherever the turn is', () => {
    const m = make(['a', 'b', 'c']);
    expect(removeWallPlayer(m, 'a', 'left')).toEqual([{ t: 'quit', who: 'a' }]);
    expect(m.turn).toBe('b');
    expect(removeWallPlayer(m, 'a', 'left')).toBe(null);
    expect(removeWallPlayer(m, 'c', 'forfeit').at(-1)).toMatchObject({ winners: ['b'], how: 'forfeit' });
    const team = make(['a', 'b', 'c', 'd'], { teamMode: '2v2' }, { teams: { a: 'A', b: 'B', c: 'A', d: 'B' } });
    removeWallPlayer(team, 'a', 'left');
    expect(team).toMatchObject({ phase: 'play', turn: 'b' });
    team.turn = 'c';
    team.pawns.c = at(7, 0);
    actWall(team, 'c', { t: 'move', to: at(8, 0) });
    expect(team.winners).toEqual(['c']);
  });

  it('cannot last forever', () => {
    const m = make();
    for (let i = 0; m.phase !== 'over' && i < 999; i++) actWall(m, m.turn, { t: 'move', to: m.pawns[m.turn] % 9 === 4 ? m.pawns[m.turn] + 1 : m.pawns[m.turn] - 1 });
    expect(m).toMatchObject({ phase: 'over', how: 'limit', winners: [] });
    expect(m.log).toHaveLength(MAX_ROUNDS * 2);
  });

  it('skips somebody who is boxed in by pawns with nothing left to do', () => {
    const m = make(['a', 'b', 'c']);
    m.pawns = { a: at(8, 8), b: at(8, 0), c: at(7, 0) };
    m.fences = [{ id: fenceId(7, 0, true, 9), by: 'a' }, { id: fenceId(6, 0, false, 9), by: 'a' }];
    m.left = { a: 0, b: 0, c: 0 };
    m.turn = 'a';
    expect(pawnMoves(m, 'b')).toEqual([]);
    expect(actWall(m, 'a', { t: 'move', to: at(8, 7) }).events.at(-1)).toMatchObject({ t: 'skip' });
    expect(m.turn).toBe('a'); // c cannot move either
  });

  it('can be watched again from its log', () => {
    const m = make(['a', 'b', 'c'], { hammer: true }, { starter: 1 });
    let after = null;
    for (let i = 0; i < 40 && m.phase !== 'over'; i++) {
      if (i === 12) actWall(m, m.turn, { t: 'smash', id: m.fences[0]?.id ?? -1 });
      else actWall(m, m.turn, botMove(m, 2));
      if (m.log.length === 20) after = structuredClone(m);
    }
    const back = rewind(m, 20);
    expect(back.pawns).toEqual(after.pawns);
    expect(back.fences).toEqual(after.fences);
    expect(back.left).toEqual(after.left);
    expect(rewind(m, m.log.length).pawns).toEqual(m.pawns);
    expect(rewind(m, 0).pawns).toEqual(Object.fromEntries(m.order.map((id) => [id, startCell(m.sides[id], 9)])));
  });

  it('shows a way that can really be walked', () => {
    const m = make();
    for (const f of [fenceId(6, 4, false, 9), fenceId(6, 2, false, 9), fenceId(5, 5, true, 9)]) m.fences.push({ id: f, by: 'b' });
    const grid = gridOf(m.fences, 9);
    const way = wayOf(m, grid, 'a');
    expect(way).toHaveLength(stepsLeft(m).a + 1);
    expect(isGoal(m, 'a', way.at(-1))).toBe(true);
    for (let i = 1; i < way.length; i++) expect([1, 9]).toContain(Math.abs(way[i] - way[i - 1]));
  });
});

describe('Cờ Chặn Tường: computer players', () => {
  it('always make a legal move, in every kind of match', () => {
    const kinds = [
      [['a', 'b'], {}], [['a', 'b', 'c'], { mode: 'crown' }], [['a', 'b', 'c', 'd'], { hammer: true, size: 7 }],
      [['a', 'b', 'c', 'd'], { teamMode: '2v2' }, { teams: { a: 'A', b: 'B', c: 'A', d: 'B' } }],
    ];
    for (const [ids, settings, extra] of kinds) {
      const m = make(ids, settings, extra);
      const levels = [0, 2, 3, { ...BOT_LEVELS[4], ms: 20 }];
      while (m.phase !== 'over') expect(actWall(m, m.turn, botMove(m, levels[m.order.indexOf(m.turn)])).ok).toBe(true);
      expect(m.how).toBe('win');
    }
  });

  it('take the winning step, and stop somebody about to win', () => {
    const m = make();
    m.pawns = { a: at(1, 4), b: at(7, 7) };
    expect(botMove(m, 0)).toEqual({ t: 'move', to: at(0, 4) });
    m.turn = 'b';
    m.pawns = { a: at(1, 4), b: at(3, 1) };
    for (const level of [3, 4, 5, 6]) expect(botMove(m, level).t).toBe('fence');
  });

  it('do not touch the match they think about', () => {
    const m = make(['a', 'b'], { hammer: true });
    for (let i = 0; i < 9; i++) actWall(m, m.turn, botMove(m, 3));
    const before = JSON.stringify(m);
    botMove(m, { ...BOT_LEVELS[7], ms: 60 });
    expect(JSON.stringify(m)).toBe(before);
  });
});

describe('Cờ Chặn Tường: mazes and stars', () => {
  it('every maze can be solved with its answer, and not without fences', () => {
    expect(MAZE_LIST).toHaveLength(MAZES);
    for (const z of MAZE_LIST) {
      const view = { settings: { size: z.size, mode: 'race' }, order: ['x'], sides: { x: 0 }, pawns: { x: z.pawn }, left: { x: z.k }, quit: {}, fences: z.fences.map((id) => ({ id })) };
      expect(stepsLeft(view).x).toBeLessThan(z.goal);
      for (const id of z.answer) {
        expect(fenceProblem(view, 'x', id)).toBe(null);
        view.fences.push({ id });
      }
      expect(stepsLeft(view).x).toBeGreaterThanOrEqual(z.goal);
    }
  });

  it('opens opponents one after the other', () => {
    expect(FOES).toHaveLength(BOT_LEVELS.length);
    expect(FOES.map((_, i) => isOpen([1, 0, 0, 0, 0, 0, 0, 0], i))).toEqual([true, true, true, false, false, false, false, false]);
    expect([starsFor({ helped: true, foeSteps: 1 }), starsFor({ helped: false, foeSteps: 3 })]).toEqual([1, 3]);
  });

  it('says the right thing to everybody', () => {
    const stats = { winners: ['a', 'c'], how: 'win', quit: { d: 'forfeit' }, built: { b: 7 }, steps: { b: 3 }, mode: 'race' };
    expect(buildWallResult({ stats, myId: 'a' })).toMatchObject({ type: 'win', title: 'Đội bạn thắng!' });
    expect(buildWallResult({ stats, myId: 'b', winnerName: 'A & C' })).toMatchObject({ type: 'lose', detail: expect.stringMatching(/7 bước.*3 bước/) });
    expect(buildWallResult({ stats, myId: 'd' }).title).toBe('Đã đầu hàng');
    expect(buildWallResult({ stats: { winners: [], how: 'limit' }, myId: 'a' }).type).toBe('draw');
  });
});
