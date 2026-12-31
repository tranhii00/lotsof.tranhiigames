import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { frameBox, frameInsets, wantsFrame } from '../src/utils/sideways.js';

const phone = { maxTouchPoints: 5, webdriver: false };
const fake = ({ screen = { width: 390, height: 844 }, navigator = phone, framed = false, store = {} } = {}) => {
  const win = { screen };
  win.self = win;
  win.top = framed ? {} : win;
  vi.stubGlobal('window', win);
  vi.stubGlobal('navigator', navigator);
  vi.stubGlobal('localStorage', { getItem: (key) => store[key] ?? null });
};

afterEach(() => vi.unstubAllGlobals());

describe('the frame that keeps a phone sideways', () => {
  it('is as wide as an upright phone is high, and fills a phone lying on its side', () => {
    expect(frameBox(390, 664, true)).toEqual({ width: 664, height: 390, turned: true });
    expect(frameBox(844, 340, false)).toEqual({ width: 844, height: 340, turned: false });
  });

  it('knows on which side the notch lies after turning', () => {
    const upright = { top: 47, right: 0, bottom: 34, left: 0 };
    expect(frameInsets(upright, true)).toEqual({ top: 0, right: 34, bottom: 0, left: 47 });
    const lying = { top: 0, right: 47, bottom: 21, left: 47 };
    expect(frameInsets(lying, false)).toEqual(lying);
  });

  it('is for phones only, and never inside itself', () => {
    fake();
    expect(wantsFrame()).toBe(true);
    fake({ framed: true });
    expect(wantsFrame()).toBe(false);
    fake({ screen: { width: 820, height: 1180 } });
    expect(wantsFrame()).toBe(false);
    fake({ screen: { width: 1366, height: 768 }, navigator: { maxTouchPoints: 0 } });
    expect(wantsFrame()).toBe(false);
  });

  it('stays away from the test scripts unless they ask', () => {
    const navigator = { ...phone, webdriver: true };
    fake({ navigator });
    expect(wantsFrame()).toBe(false);
    fake({ navigator, store: { dtmFrame: '1' } });
    expect(wantsFrame()).toBe(true);
  });

  it('is the only one to ask for the notch: inside the frame env() knows nothing of it', () => {
    const dir = join(import.meta.dirname, '../src/components');
    const asking = readdirSync(dir).filter((name) => name.endsWith('.css') && readFileSync(join(dir, name), 'utf8').includes('env(safe-area'));
    expect(asking).toEqual([]);
  });
});

describe('sound on an iPhone', () => {
  const start = async (state) => {
    vi.resetModules();
    const made = [];
    class Ctx {
      constructor() {
        this.state = state;
        this.resume = vi.fn(async () => {});
        this.start = vi.fn();
        made.push(this);
      }
      createBuffer() {
        return {};
      }
      createBufferSource() {
        return { connect() {}, start: this.start };
      }
    }
    vi.stubGlobal('window', { AudioContext: Ctx });
    vi.stubGlobal('localStorage', { getItem: () => null, setItem() {} });
    const { sfx } = await import('../src/utils/sfx.js');
    return { sfx, made };
  };

  it.each(['suspended', 'interrupted'])('a touch wakes the effects when they are %s', async (state) => {
    const { sfx, made } = await start(state);
    sfx.unlock();
    expect(made[0].resume).toHaveBeenCalled();
    expect(made[0].start).toHaveBeenCalledTimes(1);
    made[0].state = 'running';
    sfx.unlock();
    expect(made[0].start).toHaveBeenCalledTimes(1);
  });
});
