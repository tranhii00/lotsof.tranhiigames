import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AVATARS } from '../constants';
import { MAX_ROUNDS } from '../../shared/alleyMatch.js';
import { COLS, ITEMS, KEY_JUMP, KEY_LEFT, KEY_RIGHT, ROWS, sizeOf } from '../../shared/alleyRules.js';
import { paintCard } from '../canvas/alleyArt';
import { ALLEY_RATIO, AlleyScene } from '../canvas/alleyScene';
import { useStillTouch } from '../hooks/useStillTouch';
import { alleyMusic } from '../utils/alleyAudio';
import { pageGap } from '../utils/pageGap';
import { sfx } from '../utils/sfx';
import { detectHybrid, detectTouch } from '../utils/touch';
import { isUiFocused, pressesButton } from '../utils/uiFocus';
import styles from './AlleyStage.module.css';
import { holdStill } from '../utils/lostTouch';

const HURRY = 10; // Seconds before the van leaves: the clock turns red
const emojiOf = (id) => AVATARS.find((a) => a.id === id)?.emoji || '🙂';

// One person may use either half of the keyboard, two people share it
const LEFT_HALF = { KeyA: KEY_LEFT, KeyD: KEY_RIGHT, KeyW: KEY_JUMP, Space: KEY_JUMP };
const RIGHT_HALF = { ArrowLeft: KEY_LEFT, ArrowRight: KEY_RIGHT, ArrowUp: KEY_JUMP };
const MOVES = { KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0], KeyW: [0, -1], ArrowUp: [0, -1], KeyS: [0, 1], ArrowDown: [0, 1] };

function ItemPicture({ item, className }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    paintCard(ref.current, item);
  }, [item]);
  return <canvas ref={ref} className={className} width={150} height={110} aria-hidden="true" />;
}

const FROZEN = 500; // Milliseconds without a picture: the page was in the background

/** Who picks or places here right now: { id, picks, item, busy }, or null. busy: placed, and the server has not answered yet. */
function actorOf(source, seats) {
  const id = source.current ?? seats[0];
  if (!seats.includes(id)) return null;
  const picks = source.mayPick(id);
  const item = source.holding(id);
  if (picks || item) return { id, picks, item, busy: false };
  const sent = source.pending && source.phase === 'place' && source.hands[id]?.[0];
  return sent ? { id, picks: false, item: sent, busy: true } : null;
}

/** What React shows; everything that moves goes straight to the canvas. */
function readHud(source, seats) {
  const { phase } = source;
  const actor = actorOf(source, seats);
  const stateOf = (id) => source.runners.find((r) => r.id === id);
  const left = phase === 'run' ? source.runSeconds - source.time : phase === 'pick' || phase === 'place' ? source.left : null;
  return {
    phase,
    round: source.round,
    actor,
    second: actor ? (actor.picks ? source.took[actor.id] > 0 : Boolean(source.half[actor.id])) : false,
    waiting: source.waiting,
    pile: source.pile.map((s) => ({ ...s })),
    coins: Object.fromEntries(source.players.map((p) => [p.id, p.coins])),
    out: source.players.filter((p) => p.out).map((p) => p.id),
    states: Object.fromEntries(source.players.map((p) => [p.id, stateOf(p.id)?.state || ''])),
    haunts: seats.some((id) => stateOf(id)?.ghost),
    left: left === null ? null : Math.max(0, Math.ceil(left)),
    fast: source.watching,
    gain: phase === 'score' || phase === 'over' ? source.gain : null,
    winner: source.winner,
  };
}

/**
 * The alley with everything to pick, place and run. source: LocalAlley or RemoteAlley. seats: ids played on this device,
 * none for somebody who only watches. people: [{ id, name, avatar, color }]. fill: takes the rest of the window below it.
 * before, after: what stands left and right in the bar on top. onPause: only where a match can be paused.
 */
export default function AlleyStage({ source, seats, people, paused = false, onPause = null, fill = false, before = null, after = null, children }) {
  const rootRef = useRef(null);
  const wrapRef = useRef(null);
  const slotRef = useRef(null);
  const arenaRef = useRef(null);
  const canvasRef = useRef(null);
  const codes = useRef(new Set());
  const pads = useRef(new Map());
  const tapped = useRef({}); // Pressed since the last picture, perhaps already let go again
  const ghost = useRef(null); // { key, id, item, x, y, rot, fx, fy, ok }, x and y in whole tiles
  const hand = useRef(null); // The finger that pushes the ghost around
  const [hud, setHud] = useState(() => readHud(source, seats));
  const [say, setSay] = useState(null); // { text, big, long, keep, key }
  const [problem, setProblem] = useState('');
  const [touchUi, setTouchUi] = useState(detectTouch);
  const [isHybrid] = useState(detectHybrid);
  const latest = useRef({});
  latest.current = { paused, seats, onPause };
  useStillTouch(wrapRef);

  const colors = useMemo(() => Object.fromEntries(people.map((p) => [p.id, p.color])), [people]);
  const nameOf = (id) => people.find((p) => p.id === id)?.name || '';
  const local = Boolean(onPause);
  const shared = seats.length > 1; // Two people in front of one screen
  const { actor } = hud;

  const letGo = useCallback(() => {
    codes.current.clear();
    pads.current.clear();
    tapped.current = {};
    hand.current = null;
  }, []);

  // ── Placing ───────────────────────────────────────────────────
  const settle = useCallback(() => {
    const gh = ghost.current;
    if (!gh) return;
    const { w, h } = sizeOf(gh.item, gh.rot);
    gh.fx = Math.max(0, Math.min(COLS - w, gh.fx));
    gh.fy = Math.max(1, Math.min(ROWS - h, gh.fy));
    gh.x = Math.round(gh.fx);
    gh.y = Math.round(gh.fy);
    const why = source.holding(gh.id) ? source.problem(gh.id, gh.x, gh.y, gh.rot) : '';
    gh.ok = !why;
    setProblem(why);
  }, [source]);

  const turn = useCallback(() => {
    const gh = ghost.current;
    if (!gh || latest.current.paused || ITEMS[gh.item].turns < 2) return;
    gh.rot = (gh.rot + 1) % ITEMS[gh.item].turns;
    settle();
    sfx.playPoolTurn();
  }, [settle]);

  const put = useCallback(() => {
    const gh = ghost.current;
    if (!gh || latest.current.paused) return;
    if (!source.place(gh.id, gh.x, gh.y, gh.rot)) sfx.playSkip();
  }, [source]);

  const pick = useCallback(
    (slot) => {
      const who = actorOf(source, latest.current.seats);
      if (who?.picks && !latest.current.paused) source.pick(who.id, slot);
    },
    [source]
  );

  // ── The clock and the picture ─────────────────────────────────
  useLayoutEffect(() => {
    const scene = new AlleyScene(canvasRef.current, {
      lowPower: detectTouch(),
      reducedMotion: window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches,
      onSmash: () => seldom('smash', 0.12, () => sfx.playWoodRattle()),
    });
    const root = rootRef.current;
    const slot = slotRef.current;
    const arena = arenaRef.current;
    let height = 0;
    let size = '';
    const fit = () => {
      if (fill) {
        const top = root.getBoundingClientRect().top + window.scrollY;
        // The page around it may leave more room for the bar at the bottom of a phone
        const gap = pageGap(root, Math.max(17, parseFloat(getComputedStyle(root.parentElement).paddingBottom) || 0));
        const next = Math.max(190, Math.floor(window.innerHeight - top - gap));
        if (Math.abs(next - height) >= 2) {
          height = next;
          root.style.height = `${next}px`;
        }
      }
      const w = Math.floor(Math.min(slot.clientWidth, slot.clientHeight * ALLEY_RATIO));
      const h = Math.floor(w / ALLEY_RATIO);
      const now = `${w}x${h}@${window.devicePixelRatio}`;
      if (w < 10 || now === size) return;
      size = now;
      arena.style.width = `${w}px`;
      arena.style.height = `${h}px`;
      scene.resize(w, h);
    };
    fit();
    let queued = 0;
    const later = () => {
      cancelAnimationFrame(queued);
      queued = requestAnimationFrame(fit);
    };
    const observer = new ResizeObserver(later);
    observer.observe(slot);
    window.addEventListener('resize', later);

    const keysOf = () => {
      const [first, second] = latest.current.seats;
      const keys = { [first]: tapped.current[first] || 0 };
      if (second) keys[second] = tapped.current[second] || 0;
      for (const code of codes.current) {
        keys[first] |= LEFT_HALF[code] || 0;
        keys[second || first] |= RIGHT_HALF[code] || 0;
      }
      for (const bit of pads.current.values()) keys[first] |= bit;
      return keys;
    };

    const heardAt = {}; // What lasts several steps, or many do at once, sounds once
    const seldom = (k, seconds, play) => {
      const now = performance.now();
      if (now - (heardAt[k] || -1e9) < seconds * 1000) return;
      heardAt[k] = now;
      play();
    };
    const hear = (e) => {
      const mine = latest.current.seats.includes(e.id);
      const { round } = source;
      switch (e.k) {
        case 'phase':
          // Not at 'ready': whoever already holds a key or a button then wants to start running
          if (e.phase === 'pick' || e.phase === 'place') letGo();
          if (e.phase === 'pick') sfx.playShuffle();
          else if (e.phase === 'ready') {
            // Why something is gone matters more than "get ready"
            setSay((old) => (old?.long || old?.keep ? old : { text: 'Chuẩn bị...', key: `ready${round}` }));
            sfx.playCountdownBeep();
          } else if (e.phase === 'score') sfx.playStageEnd(source.runners.some((r) => r.state === 'home'));
          else if (e.phase === 'over' && latest.current.onPause) {
            // In a room the end of the match has its own sound
            if (latest.current.seats.includes(source.winner)) sfx.playWin();
            else sfx.playLose();
          }
          break;
        case 'go':
          setSay({ text: 'CHẠY!', big: true, key: `go${round}` });
          sfx.playCountdownBeep(true);
          break;
        case 'cleared':
          setSay({ text: `Đường bịt kín, đội dọn hẻm bỏ bớt ${ITEMS[e.piece.item].name.toLowerCase()}`, key: `cleared${e.piece.id}`, long: true });
          break;
        case 'gift':
          setSay({ text: `Hẻm còn trống, tặng thêm ${ITEMS[e.piece.item].name.toLowerCase()}`, key: `gift${e.piece.id}`, long: true });
          break;
        case 'slow':
          if (mine) setSay({ text: 'Hết giờ rồi, máy làm giúp bạn', key: `slow${round}${source.phase}`, keep: true });
          break;
        case 'refused':
          setSay({ text: e.text, key: `no${Math.random()}` });
          sfx.playSkip();
          break;
        case 'left':
          seldom('left', 3, () => setSay({ text: 'Xe bánh mì đi mất rồi!', key: `left${round}` }));
          break;
        case 'pick':
          sfx.playCard();
          break;
        case 'place':
          sfx.playBombPlace();
          break;
        case 'remove':
          sfx.playWoodRattle();
          break;
        case 'shake':
          seldom('shake', 0.1, () => sfx.playTick());
          break;
        case 'dead':
          seldom(mine ? 'dead' : 'theirs', 0.15, () => {
            if (e.item === 'slipper') sfx.playArrowHit('body');
            else if (e.item === 'grill') sfx.playIceBreak(2);
            else sfx.playBombDeath();
          });
          if (mine && navigator.userActivation?.hasBeenActive) navigator.vibrate?.(80);
          break;
        case 'home':
          seldom(e.place === 1 ? 'first' : 'home', 0.15, () => sfx.playFruit(e.place === 1));
          break;
        case 'boo':
          seldom('boo', 0.25, () => sfx.playHop(3));
          break;
        case 'spring':
        case 'bounce':
          seldom('bounce', 0.08, () => sfx.playBallBounce(9));
          break;
        case 'hole':
          seldom('hole', 0.12, () => sfx.playWhoosh(0.8));
          break;
        case 'splash':
          seldom('splash', 0.5, () => sfx.playSplash(true));
          break;
        default:
          if (!mine) break;
          if (e.k === 'jump' || e.k === 'wall') sfx.playHop(e.k === 'wall' ? 2 : 0);
          else if (e.k === 'land') sfx.playStep();
          else if (e.k === 'zip') sfx.playWhoosh(0.6);
          else if (e.k === 'push') seldom('push', 0.5, () => sfx.playWhoosh(1.4));
      }
    };

    let raf = 0;
    let prev = performance.now();
    let nextFit = 0;
    let shown = '';
    let quietUntil = 0;
    const frame = (at) => {
      raf = requestAnimationFrame(frame);
      if (at - prev > FROZEN) {
        quietUntil = at + 300; // Catching up takes a few pictures
        setSay(null);
      }
      const dt = Math.min(0.1, Math.max(0, (at - prev) / 1000));
      prev = at;
      if (fill && at > nextFit) {
        nextFit = at + 400;
        fit(); // A bar above may come and go
      }
      const stopped = latest.current.paused;
      if (!stopped && source.advance(dt, keysOf())) tapped.current = {};
      let news = source.drain();
      // Everything that happened behind my back would sound at once: only where the match is now still matters
      if (at < quietUntil) news = news.filter((e) => e.k === 'phase').slice(-1);
      for (const e of news) {
        scene.play(e, source);
        hear(e);
      }

      // Somebody here has something in hand
      const who = actorOf(source, latest.current.seats);
      if (who?.item && !who.busy) {
        const half = source.half[who.id];
        const key = `${source.round}:${who.id}:${source.hands[who.id].length}:${who.item}:${Boolean(half)}`;
        if (ghost.current?.key !== key) {
          const first = typeof half === 'object' ? half : source.pieces.find((p) => p.id === half);
          ghost.current = { key, id: who.id, item: who.item, rot: 0, x: 0, y: 0, fx: first ? Math.min(COLS - 1, first.x + 4) : 11, fy: first ? first.y : 6, ok: false };
          settle();
        } else if (ghost.current.seen !== source.pieces) settle(); // Somebody else put something there
        ghost.current.seen = source.pieces;
      } else if (source.phase !== 'place') ghost.current = null;

      scene.draw(source, stopped ? 0 : dt, { colors, seats: latest.current.seats, ghost: who?.item ? ghost.current : null, blend: Math.min(1, source.blend) });
      const next = readHud(source, latest.current.seats);
      const key = JSON.stringify(next);
      if (key !== shown) {
        shown = key;
        setHud(next);
      }
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      cancelAnimationFrame(queued);
      observer.disconnect();
      window.removeEventListener('resize', later);
    };
  }, [source, fill, colors, letGo, settle]);

  useEffect(() => {
    if (!say) return undefined;
    const timer = setTimeout(() => setSay(null), say.long ? 3600 : say.big ? 800 : 1800);
    return () => clearTimeout(timer);
  }, [say]);

  useEffect(() => {
    alleyMusic.setTension(hud.phase === 'run' ? 1 : 0);
  }, [hud.phase]);
  useEffect(() => () => alleyMusic.setTension(0), []);

  const lastSeconds = !paused && hud.left !== null && hud.left > 0 && hud.left <= 3 && (hud.phase === 'run' || Boolean(actor)) ? hud.left : 0;
  useEffect(() => {
    if (lastSeconds) sfx.playTick();
  }, [lastSeconds]);

  // ── Mouse and finger on the alley ─────────────────────────────
  useEffect(() => {
    const slot = slotRef.current;
    const at = (e) => {
      const r = arenaRef.current.getBoundingClientRect();
      return [((e.clientX - r.left) / r.width) * COLS, ((e.clientY - r.top) / r.height) * ROWS];
    };
    const center = ([x, y]) => {
      const gh = ghost.current;
      const { w, h } = sizeOf(gh.item, gh.rot);
      gh.fx = x - w / 2;
      gh.fy = y - h / 2;
      settle();
    };
    const idle = () => latest.current.paused || !ghost.current || !source.holding(ghost.current.id);
    const onButton = (e) => e.target.closest?.('button, [data-ui]');
    const down = (e) => {
      if (idle() || onButton(e) || e.button !== 0) return;
      e.preventDefault();
      document.activeElement?.blur?.();
      if (e.pointerType === 'mouse') {
        center(at(e));
        put();
      } else if (!hand.current) {
        const [x, y] = at(e);
        hand.current = { id: e.pointerId, x, y, fx: ghost.current.fx, fy: ghost.current.fy, sx: e.clientX, sy: e.clientY, far: false };
      }
    };
    const moved = (e) => {
      if (idle()) return;
      if (e.pointerType === 'mouse') {
        if (slot.contains(e.target) && !onButton(e)) center(at(e));
        return;
      }
      const h = hand.current;
      if (!h || h.id !== e.pointerId) return;
      if (Math.hypot(e.clientX - h.sx, e.clientY - h.sy) > 8) h.far = true;
      if (!h.far) return;
      // Pushed from wherever the finger is, so the finger never covers it
      const [x, y] = at(e);
      ghost.current.fx = h.fx + (x - h.x) * 1.25;
      ghost.current.fy = h.fy + (y - h.y) * 1.25;
      settle();
    };
    const up = (e) => {
      const h = hand.current;
      if (!h || h.id !== e.pointerId) return;
      hand.current = null;
      if (!idle() && !h.far && e.type === 'pointerup') center([h.x, h.y]); // A tap: go there
    };
    const still = (e) => e.preventDefault();
    slot.addEventListener('pointerdown', down);
    slot.addEventListener('contextmenu', still);
    window.addEventListener('pointermove', moved);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      slot.removeEventListener('pointerdown', down);
      slot.removeEventListener('contextmenu', still);
      window.removeEventListener('pointermove', moved);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
  }, [source, put, settle]);

  // ── Keyboard ──────────────────────────────────────────────────
  useEffect(() => {
    const onDown = (e) => {
      if (isUiFocused() || pressesButton(e) || e.ctrlKey || e.metaKey || e.altKey) return;
      const { paused: stopped, onPause: toggle, seats: here } = latest.current;
      const { phase } = source;
      if (toggle && (e.code === 'KeyP' || e.code === 'Escape') && !e.repeat && phase !== 'over') {
        toggle(!stopped);
        return;
      }
      if (stopped || phase === 'over' || !here.length) return;
      if (phase === 'pick') {
        const n = /^(?:Digit|Numpad)([1-9])$/.exec(e.code);
        if (n && !e.repeat) pick(Number(n[1]) - 1);
        return;
      }
      if (phase === 'place') {
        const gh = ghost.current;
        const step = MOVES[e.code];
        if (!gh || !source.holding(gh.id) || !(step || ['KeyR', 'Enter', 'NumpadEnter', 'Space'].includes(e.code))) return;
        e.preventDefault();
        if (step) {
          gh.fx = gh.x + step[0];
          gh.fy = gh.y + step[1];
          settle();
        } else if (!e.repeat) {
          if (e.code === 'KeyR') turn();
          else put();
        }
        return;
      }
      if (phase === 'score' && toggle && (e.code === 'Enter' || e.code === 'Space')) {
        e.preventDefault();
        if (!e.repeat) source.next();
        return;
      }
      const bit = LEFT_HALF[e.code] || RIGHT_HALF[e.code];
      if (!bit) return;
      e.preventDefault();
      if (document.activeElement?.tagName === 'BUTTON') document.activeElement.blur();
      codes.current.add(e.code); // Repeats too: a key held since before the run counts
      if (!e.repeat) {
        const id = (RIGHT_HALF[e.code] && here[1]) || here[0];
        tapped.current[id] = (tapped.current[id] || 0) | bit;
      }
    };
    const onUp = (e) => codes.current.delete(e.code);
    const hide = () => {
      if (!document.hidden) return;
      letGo();
      if (source.phase !== 'over') latest.current.onPause?.(true);
    };
    const onFocus = () => {
      if (isUiFocused()) letGo();
    };
    const onTouch = () => setTouchUi(true);
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    window.addEventListener('blur', letGo);
    window.addEventListener('focusin', onFocus);
    window.addEventListener('touchstart', onTouch, { once: true, passive: true });
    document.addEventListener('visibilitychange', hide);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', letGo);
      window.removeEventListener('focusin', onFocus);
      window.removeEventListener('touchstart', onTouch);
      document.removeEventListener('visibilitychange', hide);
    };
  }, [source, letGo, pick, put, settle, turn]);

  useEffect(() => {
    if (paused) letGo();
  }, [paused, letGo]);

  const pad = (bitOf) => {
    const press = (e) => {
      const bit = bitOf(e);
      const first = latest.current.seats[0];
      if (pads.current.get(e.pointerId) !== bit) tapped.current[first] = (tapped.current[first] || 0) | bit;
      pads.current.set(e.pointerId, bit);
    };
    const free = (e) => pads.current.delete(e.pointerId);
    return {
      ref: holdStill,
      onPointerDown: (e) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        press(e);
      },
      onPointerMove: (e) => pads.current.has(e.pointerId) && press(e),
      onPointerUp: free,
      onPointerCancel: free,
      onLostPointerCapture: free,
      onContextMenu: (e) => e.preventDefault(),
    };
  };
  const side = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    return e.clientX < r.left + r.width / 2 ? KEY_LEFT : KEY_RIGHT;
  };

  const placing = Boolean(actor?.item);
  const item = placing ? ITEMS[actor.item] : null;
  const building = hud.phase === 'pick' || hud.phase === 'place';
  const others = hud.waiting.filter((id) => id !== actor?.id).map(nameOf);
  const whom = others.length > 2 ? `${others.length} người` : others.join(' và ');
  const line = !building
    ? ''
    : placing
      ? `${shared ? `${nameOf(actor.id)} đặt` : 'Đặt'} ${item.name.toLowerCase()}${actor.item === 'hole' ? (hud.second ? ' (nắp 2)' : ' (nắp 1)') : ''}`
      : !actor && others.length
        ? `Chờ ${whom} ${hud.phase === 'pick' ? 'chọn đồ' : 'đặt đồ'}...`
        : '';
  // The runners' own words come last: what was said before them stays until it has been read
  const word = say || (hud.phase === 'check' ? { text: 'Đội dọn hẻm đi thử đường...', key: 'check' } : null);
  const talks = hud.phase !== 'score' && hud.phase !== 'over';
  const covered = Boolean(actor?.picks) || paused || !talks; // Something lies on top of the alley
  const playsHere = seats.length > 0 && !seats.every((id) => hud.out.includes(id));

  const placeButtons = (
    <>
      {item?.turns > 1 && (
        <button type="button" className={styles.tool} disabled={actor.busy} onClick={turn}>
          Xoay {!touchUi && <kbd>R</kbd>}
        </button>
      )}
      <button type="button" className={`${styles.tool} ${styles.put}`} disabled={Boolean(problem) || Boolean(actor?.busy)} onClick={put}>
        {actor?.item === 'hammer' ? 'Tháo' : 'Đặt'} {!touchUi && <kbd>Enter</kbd>}
      </button>
      <button type="button" className={styles.tool} disabled={Boolean(actor?.busy)} onClick={() => source.skip(actor.id)}>
        Bỏ món này
      </button>
    </>
  );

  return (
    <div ref={rootRef} className={`${styles.match} ${fill ? styles.inRoom : ''}`}>
      <header className={styles.head}>
        {before}
        <strong className={styles.round}>
          Vòng {hud.round}/{MAX_ROUNDS}
        </strong>
        <ul className={styles.people}>
          {people.map((p) => (
            <li
              key={p.id}
              style={{ '--color': p.color }}
              data-out={hud.out.includes(p.id) || hud.states[p.id] === 'dead' || hud.states[p.id] === 'late'}
              data-turn={building && hud.waiting.includes(p.id)}
              data-mine={!shared && seats.includes(p.id)}
              title={p.name}
            >
              <span aria-hidden="true">{emojiOf(p.avatar)}</span>
              <span className={styles.who}>{!shared && seats.includes(p.id) ? 'Bạn' : p.name}</span>
              <b className="tabular-nums" aria-label={`${hud.coins[p.id] || 0} xu`}>
                {hud.coins[p.id] || 0}
              </b>
            </li>
          ))}
        </ul>
        {hud.left !== null && (
          <span className={`${styles.clock} tabular-nums`} data-soon={hud.left <= (hud.phase === 'run' ? HURRY : 5)}>
            {hud.left}
          </span>
        )}
        {after}
      </header>

      <div ref={wrapRef} className={`${styles.wrap} ${touchUi && playsHere ? styles.touch : ''}`} data-covered={covered}>
        <div ref={slotRef} className={styles.slot}>
          <div ref={arenaRef} className={styles.arena}>
            <canvas ref={canvasRef} className={styles.canvas} role="img" aria-label="Con hẻm" data-glow />
            <div className={styles.notes}>
              {line && <p className={styles.turn}>{line}</p>}
              {hud.phase === 'run' && !say && (hud.fast || hud.haunts) && <p className={styles.turn}>{hud.fast ? 'Tua nhanh, chờ máy chạy xong' : 'Bạn thành hồn ma: bay chơi, bấm nhảy để hù'}</p>}
              {word && !word.big && talks && (
                <p key={word.key} className={word.long ? styles.turn : styles.say} role="status">
                  {word.text}
                </p>
              )}
            </div>
            {placing && problem && <p className={styles.problem}>{problem}</p>}
            {word?.big && talks && (
              <p key={word.key} className={styles.go} role="status">
                {word.text}
              </p>
            )}
          </div>
        </div>

        {playsHere && touchUi && (
          <>
            <div className={styles.left}>
              {placing ? (
                <p className={styles.hint}>Vuốt để dời món đồ, chạm để đưa nó tới đó</p>
              ) : building ? null : ( // Nothing to steer while the others choose: buttons without an answer look broken
                <div className={styles.pad} role="application" aria-label="Chạy trái phải" {...pad(side)}>
                  <span aria-hidden="true">◀</span>
                  <span aria-hidden="true">▶</span>
                </div>
              )}
            </div>
            <div className={styles.right}>
              {placing ? (
                placeButtons
              ) : building ? null : (
                <button type="button" className={styles.jump} {...pad(() => KEY_JUMP)}>
                  NHẢY
                </button>
              )}
            </div>
          </>
        )}
        {playsHere && !touchUi && (
          <div className={styles.bar}>
            {placing ? (
              placeButtons
            ) : (
              <p className={styles.keys}>
                {shared ? (
                  <>
                    <strong>{nameOf(seats[0])}</strong>: A D chạy, W nhảy · <strong>{nameOf(seats[1])}</strong>: ← → chạy, ↑ nhảy
                  </>
                ) : (
                  <>
                    <strong>A D / ← →</strong> chạy · <strong>W / ↑ / Space</strong> nhảy, giữ lâu nhảy cao{local && <> · <strong>P</strong> tạm dừng</>}
                  </>
                )}
              </p>
            )}
          </div>
        )}
        {isHybrid && playsHere && (
          <button type="button" className={styles.toggle} aria-pressed={touchUi} onClick={() => setTouchUi((v) => !v)}>
            {touchUi ? 'Ẩn tay cầm' : 'Tay cầm'}
          </button>
        )}

        {actor?.picks && !paused && (
          <div className={styles.overlay} data-ui role="group" aria-label="Chọn một món">
            <p className={styles.overlayTitle}>{shared ? `${nameOf(actor.id)} chọn ${hud.second ? 'món thứ hai' : 'một món'}` : hud.second ? 'Chọn món thứ hai' : 'Chọn một món'}</p>
            <div className={styles.pile}>
              {hud.pile.map((slot, i) => {
                const it = ITEMS[slot.item];
                return (
                  <button key={i} type="button" className={styles.card} data-kind={it.kind} disabled={Boolean(slot.taken)} onClick={() => pick(i)}>
                    {!touchUi && <kbd aria-hidden="true">{i + 1}</kbd>}
                    <ItemPicture item={slot.item} className={styles.cardPicture} />
                    <strong>{it.name}</strong>
                    <small>{slot.taken ? `${nameOf(slot.taken)} lấy rồi` : it.hint}</small>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {hud.phase === 'score' && !paused && (
          <div className={styles.overlay} data-ui role="group" aria-label="Kết quả vòng này">
            <p className={styles.overlayTitle}>Hết vòng {hud.round}</p>
            <Ranking source={source} hud={hud} people={people} />
            {local && (
              <button type="button" className={styles.primary} onClick={() => source.next()}>
                Tiếp
              </button>
            )}
          </div>
        )}

        {hud.phase === 'over' && (
          <div className={styles.overlay} data-ui role="group" aria-label="Kết quả trận">
            <p className={styles.overlayTitle}>{!hud.winner ? (local ? 'Hòa nhau rồi!' : 'Hết trận') : !shared && seats.includes(hud.winner) ? 'Bạn thắng rồi!' : `${nameOf(hud.winner)} thắng!`}</p>
            <Ranking source={source} hud={hud} people={people} final />
            {children}
          </div>
        )}

        {paused && hud.phase !== 'over' && (
          <div className={styles.overlay} data-ui role="group" aria-label="Tạm dừng">
            <p className={styles.overlayTitle}>Tạm dừng</p>
            {children}
          </div>
        )}
      </div>
    </div>
  );
}

const PLACE_WORDS = ['', 'Tới đầu tiên', 'Tới thứ hai', 'Tới thứ ba', 'Tới cuối'];

function Ranking({ source, hud, people, final = false }) {
  const rows = people.map((p) => ({ p, coins: hud.coins[p.id] || 0, gain: hud.gain?.[p.id], runner: source.runners.find((r) => r.id === p.id) }));
  // As many coins: the winner, then whoever got to the van earlier
  const rank = ({ p, runner }) => (p.id === hud.winner ? 0 : runner?.place || 9);
  rows.sort((a, b) => b.coins - a.coins || rank(a) - rank(b));
  const why = ({ p, gain, runner }) => {
    if (hud.out.includes(p.id)) return 'Đã bỏ cuộc';
    if (!runner) return '';
    const trap = source.world.pieces[runner.hit];
    const parts = [
      gain?.place
        ? PLACE_WORDS[gain.place]
        : runner.state === 'late'
          ? 'Trễ xe'
          : trap
            ? `Dính ${ITEMS[trap.item].name.toLowerCase()}${trap.by === p.id ? ' của chính mình' : ''}`
            : 'Rớt xuống hẻm',
    ];
    if (gain?.back) parts.push(`gỡ thêm ${gain.back}`);
    if (gain?.traps) parts.push(`bẫy trúng ${gain.traps}`);
    return parts.join(', ');
  };
  return (
    <ul className={styles.ranking}>
      {rows.map((row) => (
        <li key={row.p.id} style={{ '--color': row.p.color, '--part': Math.min(1, row.coins / source.goal) }}>
          <span aria-hidden="true">{emojiOf(row.p.avatar)}</span>
          <div>
            <strong>{row.p.name}</strong>
            {!final && <small>{why(row)}</small>}
            <i aria-hidden="true" />
          </div>
          {!final && <em className="tabular-nums">+{row.gain?.sum || 0}</em>}
          <b className="tabular-nums">{row.coins} xu</b>
        </li>
      ))}
    </ul>
  );
}
