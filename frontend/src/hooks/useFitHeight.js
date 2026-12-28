import { useLayoutEffect, useState } from 'react';
import { flushSync } from 'react-dom';

/** Gives an element whatever height the page has left, so a table game never scrolls. Sets --fit-h on it. */
export function useFitHeight(ref, { min = 280 } = {}) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    let last = 0;
    let frame = 0;
    const fit = () => {
      // What GameShell keeps free below the table: it differs between laptop, phone and phone held sideways
      const workspace = el.closest('main')?.parentElement || document.body;
      const below = parseFloat(getComputedStyle(workspace).paddingBottom) || 0;
      const top = el.getBoundingClientRect().top + window.scrollY;
      const next = Math.max(min, Math.floor(window.innerHeight - top - below));
      if (next === last) return;
      last = next;
      el.style.setProperty('--fit-h', `${next}px`);
    };
    fit();
    // The header above can grow by a line (long names, connection banner). In the next frame, because changing
    // a size inside the observer makes the browser report "ResizeObserver loop".
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(fit);
    });
    observer.observe(document.body);
    if (el.parentElement) observer.observe(el.parentElement);
    window.addEventListener('resize', fit);
    // Frames and observers rest in a hidden tab, so what changed meanwhile is looked up again
    document.addEventListener('visibilitychange', fit);
    const again = setInterval(fit, 1000);
    return () => {
      cancelAnimationFrame(frame);
      clearInterval(again);
      observer.disconnect();
      window.removeEventListener('resize', fit);
      document.removeEventListener('visibilitychange', fit);
    };
  }, [ref, min]);
}

/** Inner size of an element. Rendered before the browser paints, so nothing is drawn with the old size. */
export function useElementSize(ref, initial) {
  const [size, setSize] = useState(initial);
  useLayoutEffect(() => {
    const el = ref.current;
    const measure = () => setSize((s) => (s.w === el.clientWidth && s.h === el.clientHeight ? s : { w: el.clientWidth, h: el.clientHeight }));
    measure();
    const observer = new ResizeObserver(() => flushSync(measure));
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return size;
}
