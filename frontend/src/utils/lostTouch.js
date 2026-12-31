/**
 * Phones do not always report that a finger was lifted: iPhones forget it when a system gesture, a notification or a
 * screenshot comes in between. A game that waits for "pointerup" then keeps its stick pushed over for good. So this
 * compares the fingers that went down with those the browser says are really on the glass, and sends the missing
 * "pointercancel" itself. Every game already lets go on that event, so none of them needs to know about this.
 */
const SETTLE_MS = 50; // The events of one lift arrive one after another

export function watchTouches(win = window) {
  const down = new Map(); // pointerId -> { target, at }
  let glass = []; // What each finger on the glass went down on
  let seenAt = 0;
  let timer = 0;

  const cancel = (id) => {
    const { target } = down.get(id);
    down.delete(id);
    target.dispatchEvent(new win.PointerEvent('pointercancel', { pointerId: id, pointerType: 'touch', bubbles: true }));
  };
  const cancelAll = () => [...down.keys()].forEach(cancel);

  const check = () => {
    timer = 0;
    const left = [...glass];
    // Two fingers on one thing and one of them is gone: the newer one is the one that counts
    for (const [id, { target, at }] of [...down].reverse()) {
      if (at > seenAt) continue; // Came after the last report
      const i = left.indexOf(target);
      if (i >= 0) left.splice(i, 1);
      else cancel(id);
    }
  };
  const onTouch = (e) => {
    glass = Array.from(e.touches, (t) => t.target);
    seenAt = win.performance.now();
    if (!timer && down.size > glass.length) timer = win.setTimeout(check, SETTLE_MS);
  };
  const onDown = (e) => {
    if (e.pointerType !== 'touch') return;
    if (e.isPrimary) cancelAll(); // The first finger on the glass: whatever was still held is not
    down.set(e.pointerId, { target: e.target, at: win.performance.now() });
  };
  const onUp = (e) => down.delete(e.pointerId);
  const onHide = () => win.document.hidden && cancelAll();

  // On the way down to the target, so a game cannot keep an event from us
  const on = (el, type, fn) => el.addEventListener(type, fn, { capture: true, passive: true });
  on(win, 'pointerdown', onDown);
  on(win, 'pointerup', onUp);
  on(win, 'pointercancel', onUp);
  for (const type of ['touchstart', 'touchend', 'touchcancel']) on(win, type, onTouch);
  on(win, 'pagehide', cancelAll);
  on(win.document, 'visibilitychange', onHide);
}

const still = (e) => {
  if (!e.cancelable) return;
  e.preventDefault();
  // Prevented touches no longer take the focus out of the chat, and its keyboard would stay
  const { activeElement } = document;
  if (/^(INPUT|TEXTAREA)$/.test(activeElement?.tagName)) activeElement.blur();
};
/**
 * ref={holdStill} for sticks and buttons that are held or hit fast: no magnifying glass, text selection or zoom of the
 * browser may take the finger away. Only for things that work on pointerdown, a click never comes. React's own
 * touchstart listener is passive.
 */
export const holdStill = (el) => el?.addEventListener('touchstart', still, { passive: false });
