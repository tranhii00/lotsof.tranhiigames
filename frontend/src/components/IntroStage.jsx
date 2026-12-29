import { useEffect, useRef } from 'react';
import { ARENA, CUES, FILM_END, critterAt, drawIntro, paintBackdrop } from '../canvas/introScene';
import { sfx } from '../utils/sfx';
import styles from './FrontDoor.module.css';

const MAX_PIXELS = 2_600_000; // Enough to be sharp, few enough for an old phone
const STILL = ARENA + 60; // Everybody has arrived
/** Before the first touch a browser lets no sound out. Asked anyway, it would play them all at once later. */
const mayPlay = () => navigator.userActivation?.hasBeenActive !== false;

/**
 * The picture behind the front door. film: plays the opening, then calls onFilmEnd.
 * spaceRef: the element whose place the stage takes once the door is there.
 */
export default function IntroStage({ film, still, chosen, spaceRef, onFilmEnd, onPick }) {
  const canvasRef = useRef(null);
  const live = useRef({});
  live.current.film = film;
  live.current.chosen = chosen;
  live.current.onFilmEnd = onFilmEnd;
  live.current.onPick = onPick;

  useEffect(() => {
    live.current.pickedAt = performance.now();
    live.current.redraw?.();
  }, [chosen]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const g = canvas.getContext('2d');
    const me = live.current;
    let raf = 0;
    let w = 0;
    let h = 0;
    let area = null;
    let backdrop = null;
    let start = performance.now();
    let last = -1;
    let filming = me.film;
    let whole = filming;
    me.pickedAt = -1e9;

    const measure = () => {
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      if (!w || !h) return;
      const ratio = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(MAX_PIXELS / (w * h)));
      canvas.width = Math.round(w * ratio);
      canvas.height = Math.round(h * ratio);
      backdrop = document.createElement('canvas');
      backdrop.width = canvas.width;
      backdrop.height = canvas.height;
      const b = backdrop.getContext('2d');
      b.scale(canvas.width / w, canvas.height / h);
      paintBackdrop(b, w, h);
      const box = spaceRef.current.getBoundingClientRect();
      area = { x: box.left, y: box.top + window.scrollY, w: box.width, h: box.height };
      me.area = area;
      paint();
    };

    const paint = () => {
      if (!area) return;
      const now = performance.now();
      if (!me.film && filming) {
        // Skipped or over: straight on with the title standing
        filming = false;
        const t = (now - start) / 1000;
        if (t < FILM_END) {
          start = now - 700;
          whole = false;
        }
      }
      const seconds = (now - start) / 1000;
      const t = still ? STILL : whole ? seconds : ARENA + seconds;
      g.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0);
      drawIntro(g, w, h, t, { area, chosen: me.chosen, picked: still ? 9 : (now - me.pickedAt) / 1000, backdrop }, whole);
      if (me.film) {
        for (const [at, play] of CUES) if (at > last && at <= t && mayPlay()) play(sfx);
        last = t;
        if (t >= FILM_END) me.onFilmEnd();
      }
    };

    let shown = false;
    const loop = () => {
      if (!shown && whole) start = performance.now(); // Opened in a background tab, the film begins when somebody looks
      shown = true;
      paint();
      raf = requestAnimationFrame(loop);
    };

    let queued = 0;
    const watch = new ResizeObserver(() => {
      cancelAnimationFrame(queued);
      queued = requestAnimationFrame(measure);
    });
    watch.observe(canvas);
    watch.observe(spaceRef.current);
    measure();
    if (still) {
      me.redraw = paint;
      document.fonts?.load("900 40px 'Be Vietnam Pro'", 'ĐẤU TRƯỜNG').then(paint).catch(() => {});
    } else {
      document.fonts?.load("900 40px 'Be Vietnam Pro'", 'ĐẤU TRƯỜNG').catch(() => {});
      raf = requestAnimationFrame(loop);
    }
    return () => {
      cancelAnimationFrame(raf);
      cancelAnimationFrame(queued);
      watch.disconnect();
      me.redraw = null;
    };
  }, [still, spaceRef]);

  const onClick = (e) => {
    const me = live.current;
    const kind = me.area && critterAt(e.clientX, e.clientY, me.area, me.chosen);
    if (kind) me.onPick(kind);
  };

  // The characters can be chosen with real buttons in the door; touching them on the stage is a shortcut
  return <canvas ref={canvasRef} className={styles.stage} onClick={onClick} aria-hidden="true" />;
}
