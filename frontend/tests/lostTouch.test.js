import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import { watchTouches } from '../src/utils/lostTouch.js';

/** Just enough of a browser: events go to the window first (capture), then to the target. */
class FakePointerEvent extends Event {
  constructor(type, init) {
    super(type, init);
    Object.assign(this, { pointerId: init.pointerId, pointerType: init.pointerType, isPrimary: init.isPrimary });
  }
}
function setUp() {
  const win = Object.assign(new EventTarget(), {
    document: Object.assign(new EventTarget(), { hidden: false }),
    PointerEvent: FakePointerEvent,
    performance: { now: () => Date.now() },
    setTimeout: (fn, ms) => setTimeout(fn, ms),
  });
  const thing = () => Object.assign(new EventTarget(), { cancelled: [] });
  const [stick, button] = [thing(), thing()];
  for (const el of [stick, button]) el.addEventListener('pointercancel', (e) => el.cancelled.push(e.pointerId));
  watchTouches(win);
  const pointer = (type, id, target, isPrimary = false, pointerType = 'touch') => {
    const e = new FakePointerEvent(type, { pointerId: id, pointerType, isPrimary });
    Object.defineProperty(e, 'target', { value: target });
    win.dispatchEvent(e);
  };
  const touches = (type, ...targets) => win.dispatchEvent(Object.assign(new Event(type), { touches: targets.map((target) => ({ target })) }));
  return { win, stick, button, pointer, touches };
}

describe('fingers the phone forgets to report', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('lets go when the finger is off the glass but no pointerup came', () => {
    const { stick, button, pointer, touches } = setUp();
    pointer('pointerdown', 1, stick, true);
    touches('touchstart', stick);
    vi.advanceTimersByTime(20);
    pointer('pointerdown', 2, button);
    touches('touchstart', stick, button);
    vi.advanceTimersByTime(20);
    touches('touchend', button);
    vi.advanceTimersByTime(100);
    expect(stick.cancelled).toEqual([1]);
    expect(button.cancelled).toEqual([]);
  });

  it('leaves fingers alone that are reported the way they should be', () => {
    const { stick, button, pointer, touches } = setUp();
    pointer('pointerdown', 1, stick, true);
    pointer('pointerdown', 2, button);
    touches('touchstart', stick, button);
    vi.advanceTimersByTime(500);
    touches('touchend', stick); // Some browsers report the touch first
    pointer('pointerup', 2, button);
    vi.advanceTimersByTime(100);
    expect([...stick.cancelled, ...button.cancelled]).toEqual([]);
  });

  it('clears what was left over before the next first finger, and when the page goes away', () => {
    const { win, stick, button, pointer } = setUp();
    pointer('pointerdown', 1, stick, true);
    pointer('pointerdown', 7, stick, true);
    expect(stick.cancelled).toEqual([1]);
    pointer('pointerdown', 8, button, false, 'mouse');
    win.document.hidden = true;
    win.document.dispatchEvent(new Event('visibilitychange'));
    expect(stick.cancelled).toEqual([1, 7]);
    expect(button.cancelled).toEqual([]);
  });

  it('is on for the whole app, and every stick keeps the browser off the finger', () => {
    expect(fs.readFileSync('src/start.jsx', 'utf8')).toContain('watchTouches()');
    for (const f of fs.readdirSync('src/components').filter((n) => n.endsWith('.jsx'))) {
      const code = fs.readFileSync(`src/components/${f}`, 'utf8');
      if (/className=\{styles\.(joyBase|pad)\}/.test(code)) expect(code, f).toContain('holdStill');
    }
  });
});
