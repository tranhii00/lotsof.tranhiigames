import { useEffect } from 'react';

function canScroll(target, boundary) {
  for (let cur = target?.nodeType === 1 ? target : target?.parentElement; cur && cur !== boundary; cur = cur.parentElement) {
    const { overflowY, overflowX } = getComputedStyle(cur);
    if ((overflowY === 'auto' || overflowY === 'scroll') && cur.scrollHeight > cur.clientHeight + 1) return true;
    if ((overflowX === 'auto' || overflowX === 'scroll') && cur.scrollWidth > cur.clientWidth + 1) return true;
  }
  return false;
}

/**
 * A finger moving on this element never scrolls or pulls the page. `touch-action: none` alone is not enough: some
 * browsers still take the swipe for a scroll and swallow the next tap. React's own touchmove listener is passive.
 * Without that CSS rule the element gives way when the page is longer than the screen, so nothing gets out of reach.
 */
export function useStillTouch(ref) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const always = getComputedStyle(el).touchAction === 'none';
    const stop = (e) => {
      const { scrollHeight, clientHeight } = document.documentElement;
      if (e.cancelable && (always || scrollHeight <= clientHeight + 1) && !canScroll(e.target, el)) e.preventDefault();
    };
    el.addEventListener('touchmove', stop, { passive: false });
    return () => el.removeEventListener('touchmove', stop);
  }, [ref]);
}
