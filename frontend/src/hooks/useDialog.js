import { useEffect, useRef } from 'react';
import { usesKeyboard } from '../utils/uiFocus';

const FOCUSABLE = 'button:not(:disabled), input:not(:disabled), select, textarea, a[href], [tabindex]:not([tabindex="-1"])';
const open = []; // The last one is on top: only it answers Escape and Tab

/**
 * What every window over the page needs: Escape closes it, Tab stays inside, the page behind does not scroll, and the
 * keyboard returns to where it was. The window itself takes the focus, never a field in it: on a phone that would
 * bring up the keyboard.
 */
export function useDialog(ref, onClose) {
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const node = ref.current;
    const before = document.activeElement;
    const me = {};
    open.push(me);
    document.documentElement.style.overflow = 'hidden';
    if (!node.contains(document.activeElement)) node.focus({ preventScroll: true });

    const onKey = (e) => {
      if (open.at(-1) !== me || e.isComposing) return;
      if (e.key === 'Escape' && close.current) {
        e.preventDefault();
        e.stopPropagation(); // The game behind must not take it as well
        close.current();
      }
      if (e.key !== 'Tab') return;
      const all = [...node.querySelectorAll(FOCUSABLE)].filter((el) => el.offsetParent !== null);
      const at = all.indexOf(document.activeElement);
      const leaves = e.shiftKey ? at <= 0 : at === -1 || at === all.length - 1;
      if (!leaves) return;
      e.preventDefault();
      (e.shiftKey ? all.at(-1) : all[0])?.focus();
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      open.splice(open.indexOf(me), 1);
      if (open.length === 0) document.documentElement.style.overflow = '';
      // Only for people who walk with Tab: in a game the next Space would press a button that got the focus back
      if (usesKeyboard() && before?.isConnected) before.focus({ preventScroll: true });
    };
  }, [ref]);
}
