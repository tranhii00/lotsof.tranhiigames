import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { goalTexts } from '../shared/movingGoals.js';
import { HOUSES } from '../shared/movingHouses.js';
import { mergeProgress } from '../shared/saves.js';
import { BossSays, SecretGoals } from '../src/components/MovingBits.jsx';
import SoloMovingScreen from '../src/components/SoloMovingScreen.jsx';
import { bossBrief, bossLine, bossVerdict, createBoss } from '../src/utils/movingBoss.js';
import { goalsOf, loadMoving, saveMoving } from '../src/utils/movingStore.js';

// The bar at the top listens to the sound settings, which only a real page has
vi.mock('../src/components/SoloBar.jsx', () => ({ default: () => null }));

describe('Sếp Tám Thùng', () => {
  it('has something to say about every house and every ending', () => {
    for (const house of HOUSES) expect(bossBrief(house.id).length, house.id).toBeGreaterThan(20);
    for (const end of [{ clear: false }, { clear: true, stars: 3 }, { clear: true, stars: 1, broken: 2 }, { clear: true, stars: 2 }, { clear: true, stars: 1, goals: [1, 1] }]) expect(bossVerdict(end)).not.toBe('');
    expect(bossLine('glass')).not.toBe(bossLine('glass'));
  });

  it('keeps quiet for a while after a remark, unless it is about his statue', () => {
    const boss = createBoss();
    expect(boss.remark('glass', 1000)).not.toBe('');
    expect(boss.remark('hit', 5000)).toBe('');
    expect(boss.remark('statue', 5000)).toContain('TƯỢNG');
    expect(boss.remark('hit', 17_000)).not.toBe('');
  });
});

describe('Secret goals on this device', () => {
  it('are kept next to the stars, and saves from before the goals still count', () => {
    const kept = new Map([['chuyen_nha', JSON.stringify({ stars: [3, 2, 0, 1, 0, 0] })]]);
    vi.stubGlobal('localStorage', { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) });
    const { stars, goals } = loadMoving();
    expect(stars).toEqual([3, 2, 0, 1, 0, 0, 0, 0, 0]);
    expect(goals).toEqual(Array(HOUSES.length * 2).fill(false));
    goals[3] = true;
    saveMoving({ stars, goals });
    expect(goalsOf(loadMoving().goals, 1)).toEqual([false, true]);

    const page = renderToStaticMarkup(createElement(SoloMovingScreen, { myName: 'Bạn', onExit: () => {} }));
    for (const house of HOUSES) expect(page).toContain(house.name);
    expect(page).toContain('Nhiệm vụ mật 1/18');
    for (const text of HOUSES.flatMap((_, i) => goalTexts(i))) expect(page).not.toContain(text); // Still a secret
    vi.unstubAllGlobals();
  });

  it('two devices put theirs together', () => {
    const both = mergeProgress({ moving: { stars: [1], goals: [true, false] } }, { moving: { stars: [3], goals: [false, false, true] } });
    expect(both.moving).toEqual({ stars: [3], goals: [true, false, true] });
  });

  it('shows which are done', () => {
    const list = renderToStaticMarkup(createElement(SecretGoals, { house: 0, done: [0, 1] }));
    expect(list.match(/data-on="true"/g)).toHaveLength(1);
    expect(list).toContain(goalTexts(0)[1]);
    expect(renderToStaticMarkup(createElement(BossSays, { text: 'Dô ta!' }))).toContain('Dô ta!');
    expect(renderToStaticMarkup(createElement(BossSays, { text: '' }))).toBe('');
  });
});
