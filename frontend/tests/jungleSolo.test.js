import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OPPONENTS } from '../shared/jungleAI.js';
import { createMatch, movesFrom, piece, playMove, sideOf } from '../shared/jungleRules.js';
import { FOES, LESSONS, isOpen, loadGame, loadScore, playLesson, saveGame, starsFor } from '../src/utils/jungleSolo.js';
import { jungleShout } from '../src/utils/jungleText.js';
import { EFFECT_NAMES, effectOf, voiceOf } from '../src/utils/jungleVoices.js';

describe('Cờ Thú on one device', () => {
  let store;
  beforeEach(() => {
    store = new Map();
    vi.stubGlobal('localStorage', { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('has an opponent for every strength', () => {
    expect(FOES).toHaveLength(OPPONENTS.length);
  });

  it('every lesson can be done in at most two moves', () => {
    for (const lesson of LESSONS) {
      const search = (match, left) => {
        if (left === 0) return false;
        return match.board.some((p, from) => p && sideOf(p) === 0 && movesFrom(match, from).some((to) => {
          const next = structuredClone(match);
          const { event } = playLesson(next, from, to);
          return lesson.goal(event) || search(next, left - 1);
        }));
      };
      expect(search(createMatch({ board: lesson.board.slice() }), 2), lesson.title).toBe(true);
    }
  });

  it('opens opponents one after the other', () => {
    const none = new Array(8).fill(0);
    expect(none.map((_, i) => isOpen(none, i))).toEqual([true, true, true, false, false, false, false, false]);
    expect(isOpen([0, 0, 1, 0, 0, 0, 0, 0], 3)).toBe(true);
  });

  it('gives stars for winning, without help, with few losses', () => {
    expect(starsFor({ helped: false, lost: 3 })).toBe(3);
    expect(starsFor({ helped: true, lost: 3 })).toBe(2);
    expect(starsFor({ helped: true, lost: 4 })).toBe(1);
  });

  it('goes on with a saved game exactly where it was', () => {
    const match = createMatch();
    playMove(match, 42, 35);
    saveGame({ kind: 'bot', level: 3, mySide: 0, helped: true, match });
    expect(loadGame()).toEqual({ kind: 'bot', level: 3, mySide: 0, helped: true, match });
  });

  it('throws damaged data away', () => {
    const good = { kind: 'bot', level: 0, mySide: 0, match: createMatch() };
    const broken = [
      null, 5, 'x', {}, { ...good, level: 99 }, { ...good, mySide: 7 }, { ...good, match: null },
      { ...good, match: { ...good.match, board: [1, 2] } }, { ...good, match: { ...good.match, board: new Array(63).fill(99) } },
      { ...good, match: { ...good.match, board: new Array(63).fill(0).fill(piece(0, 1), 0, 1) } },
      { ...good, match: { ...good.match, taken: 'x' } }, { ...good, match: { ...good.match, seen: [3] } },
    ];
    for (const value of broken) {
      store.set('cothu_van_do', JSON.stringify(value));
      expect(loadGame()).toBeNull();
    }
    store.set('cothu_van_do', '{nonsense');
    expect(loadGame()).toBeNull();
    store.set('cothu_thanh_tich', JSON.stringify({ stars: [9, -1, 'x'], learned: 'yes' }));
    expect(loadScore()).toEqual({ stars: [3, 0, 0, 0, 0, 0, 0, 0], learned: false });
  });

  it('calls out catches, not steps', () => {
    const nameOf = (side) => ['Bạn', 'Lan'][side];
    expect(jungleShout({ t: 'move', side: 0, piece: piece(0, 4), prey: 0 }, nameOf)).toBeNull();
    expect(jungleShout({ t: 'move', side: 0, piece: piece(0, 1), prey: piece(1, 8) }, nameOf)).toMatchObject({ big: 'CHUỘT HẠ VOI!', text: 'Chuột của bạn ăn Voi' });
    expect(jungleShout({ t: 'move', side: 1, piece: piece(1, 7), prey: piece(0, 3), leap: true }, nameOf)).toMatchObject({ big: 'VỒ MỒI!', text: 'Sư Tử ăn Sói' });
    expect(jungleShout({ t: 'move', side: 1, piece: piece(1, 4), prey: 0, auto: true }, nameOf).text).toContain('Lan');
  });
});

describe('sounds of Cờ Thú', () => {
  it('are loud enough, never too loud, and end softly', { timeout: 20_000 }, () => {
    const all = [...[1, 2, 3, 4, 5, 6, 7, 8].map((rank) => [rank, voiceOf(rank, 16000)]), ...EFFECT_NAMES.map((name) => [name, effectOf(name, 16000)])];
    for (const [name, samples] of all) {
      let top = 0;
      let bad = 0;
      for (const v of samples) {
        if (!Number.isFinite(v)) bad++;
        top = Math.max(top, Math.abs(v));
      }
      expect(bad, `${name}`).toBe(0);
      expect(top, `${name}`).toBeGreaterThan(0.2);
      expect(top, `${name}`).toBeLessThanOrEqual(1);
      expect(Math.abs(samples.at(-1)), `${name}`).toBeLessThan(0.02);
    }
  });
});
