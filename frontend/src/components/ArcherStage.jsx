import { useCallback, useEffect, useRef, useState } from 'react';
import { ARROWS, STANCES } from '../../shared/archerData.js';
import { KEY_JUMP, KEY_LEFT, KEY_RIGHT } from '../../shared/archerRules.js';
import { ARENA_RATIO, ArcherScene } from '../canvas/archerScene';
import { sfx } from '../utils/sfx';
import { detectHybrid, detectTouch } from '../utils/touch';
import { isUiFocused } from '../utils/uiFocus';
import styles from './ArcherStage.module.css';

const PAGE_GAP = 17;
const DEAD_PX = 9; // A tap is not a shot
const TURN = 1.25; // Radians per second when aiming with the keys

const WALK = { KeyA: KEY_LEFT, ArrowLeft: KEY_LEFT, KeyD: KEY_RIGHT, ArrowRight: KEY_RIGHT, KeyW: KEY_JUMP, Space: KEY_JUMP };
const DRAW = ['KeyF', 'KeyJ', 'Enter'];
const SPECIAL = ['KeyE', 'KeyK'];

const flip = (a) => Math.PI - a;

/**
 * The playing field with all controls. source: LocalSource or RemoteSource. playing: input counts.
 * onEvent hears about everything that happens, once it is visible.
 */
export default function ArcherStage({ source, syncToken = 0, meId, colors, playing = true, bottomGap = PAGE_GAP, onEvent, onSetup, children }) {
  const wrapRef = useRef(null);
  const slotRef = useRef(null);
  const arenaRef = useRef(null);
  const canvasRef = useRef(null);
  const bandRef = useRef(null);
  const sceneRef = useRef(null);
  const latest = useRef({});
  latest.current = { source, colors, playing, onEvent, onSetup };
  // hand: the finger or mouse that draws the bow; keys: what the keyboard holds
  const input = useRef({ hand: null, codes: new Set(), pads: new Map(), aim: null, power: 0, drawing: false, hide: 0, keyPower: 0 });

  const [touchUi, setTouchUi] = useState(detectTouch);
  const [isHybrid] = useState(detectHybrid);
  const [hud, setHud] = useState({ stance: 0, rage: 0, armed: false, state: 'up', special: 0 });

  const cancel = useCallback(() => {
    const inp = input.current;
    inp.hand = null;
    inp.drawing = false;
    inp.power = 0;
    inp.keyPower = 0;
    for (const code of DRAW) inp.codes.delete(code);
  }, []);

  const release = useCallback(() => {
    const inp = input.current;
    if (!inp.drawing) return;
    const ok = inp.power > 0.1 && inp.aim !== null && latest.current.playing;
    if (ok && latest.current.source.shoot(inp.aim, inp.power)) inp.hide = 0.22;
    cancel();
  }, [cancel]);

  const setStance = useCallback((s) => {
    if (latest.current.playing) latest.current.source.input({ s });
  }, []);

  const toggleSpecial = useCallback(() => {
    const me = latest.current.view;
    if (!latest.current.playing || !me || me.rage < 100) return;
    latest.current.source.input({ x: !me.armed });
    sfx.playSoccerSkill('fire');
  }, []);

  // ── Picture ───────────────────────────────────────────────────
  useEffect(() => {
    const scene = new ArcherScene(canvasRef.current, {
      lowPower: detectTouch(),
      reducedMotion: window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches,
    });
    sceneRef.current = scene;
    const wrap = wrapRef.current;
    const slot = slotRef.current;
    const arena = arenaRef.current;
    let height = 0;
    let size = '';
    const fit = () => {
      const top = wrap.getBoundingClientRect().top + window.scrollY;
      const next = Math.max(160, Math.floor(window.innerHeight - top - bottomGap));
      if (Math.abs(next - height) >= 2) {
        height = next;
        wrap.style.height = `${next}px`;
      }
      const w = Math.floor(Math.min(slot.clientWidth, slot.clientHeight * ARENA_RATIO));
      const h = Math.floor(w / ARENA_RATIO);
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

    let raf = 0;
    let prev = performance.now();
    let nextFit = 0;
    let shownSetup = null;
    let shownHud = '';
    let wasDrawing = false;
    const frame = (now) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.1, Math.max(0.001, (now - prev) / 1000));
      prev = now;
      if (now > nextFit) {
        nextFit = now + 400;
        fit();
      }
      const { source: src, playing: live } = latest.current;
      const inp = input.current;
      const events = src.step(dt);
      const view = src.sample();
      if (src.setup && src.setup !== shownSetup) {
        shownSetup = src.setup;
        scene.setSetup(src.setup, latest.current.colors);
        latest.current.onSetup?.(src.setup, view);
      }
      if (!view || !src.setup || view.rev !== src.setup.rev) return;
      const index = src.setup.roster.findIndex((r) => r.id === meId);
      const me = view.puppets[index];
      latest.current.view = me;

      for (const e of events) {
        if (e.k !== 'setup') scene.play(e, view, meId);
        playSound(e, meId);
        latest.current.onEvent?.(e, view);
      }

      if (me && inp.aim === null) inp.aim = me.aim;
      if (me && live) {
        const held = inp.codes;
        const up = held.has('ArrowUp') - held.has('ArrowDown');
        if (up) inp.aim += up * TURN * dt * (Math.cos(inp.aim) >= 0 ? 1 : -1);
        if (DRAW.some((c) => held.has(c))) {
          inp.drawing = true;
          inp.keyPower = Math.min(1, Math.max(0.3, inp.keyPower) + dt * 0.9);
          inp.power = inp.keyPower;
        }
        let k = 0;
        for (const code of held) k |= WALK[code] || 0;
        for (const bit of inp.pads.values()) k |= bit;
        src.input({ k, a: inp.aim, p: inp.power, d: inp.drawing });
        if (inp.drawing && inp.power > 0.1 && !wasDrawing) sfx.playBowDraw();
        wasDrawing = inp.drawing && inp.power > 0.1;
      }
      inp.hide = Math.max(0, inp.hide - dt);
      const local = me ? { aim: live ? inp.aim : null, drawing: inp.drawing && inp.power > 0.1, hide: inp.hide } : null;
      scene.update(dt, view, meId, local);

      if (me) {
        const next = { stance: me.stance, rage: me.rage, armed: me.armed, state: me.state, special: src.setup.roster[index].special };
        const key = JSON.stringify(next);
        if (key !== shownHud) {
          if (next.rage >= 100 && latest.current.rage < 100) sfx.playBombShield();
          latest.current.rage = next.rage;
          shownHud = key;
          setHud(next);
        }
      }
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      cancelAnimationFrame(queued);
      observer.disconnect();
      window.removeEventListener('resize', later);
      sceneRef.current = null;
    };
  }, [meId, bottomGap]);

  // A new match (or a reconnect): forget the old aim
  useEffect(() => {
    input.current.aim = null;
    cancel();
  }, [syncToken, source, cancel]);

  useEffect(() => {
    if (playing) return;
    cancel();
    input.current.codes.clear();
    input.current.pads.clear();
  }, [playing, cancel]);

  // ── Drawing the bow: pull away from the target, let go ─────────
  useEffect(() => {
    if (!meId) return undefined;
    const slot = slotRef.current;
    const inp = input.current;
    const showBand = () => {
      const band = bandRef.current;
      if (!band) return;
      const { hand } = inp;
      if (!hand || !hand.far) {
        band.style.opacity = 0;
        return;
      }
      const r = slot.getBoundingClientRect();
      const dx = hand.x - hand.sx;
      const dy = hand.y - hand.sy;
      band.style.opacity = 1;
      band.style.left = `${hand.sx - r.left}px`;
      band.style.top = `${hand.sy - r.top}px`;
      band.style.width = `${Math.min(hand.max, Math.hypot(dx, dy))}px`;
      band.style.transform = `rotate(${Math.atan2(dy, dx)}rad)`;
      band.style.setProperty('--power', inp.power);
    };
    const down = (e) => {
      if (!latest.current.playing || isUiFocused() || e.target.closest('button, [data-ui]')) return;
      if (e.button === 2 && inp.hand) {
        cancel();
        showBand();
        return;
      }
      if (e.button !== 0 || inp.hand) return;
      e.preventDefault();
      document.activeElement?.blur?.();
      const max = Math.max(70, Math.min(170, arenaRef.current.clientHeight * 0.42));
      inp.hand = { id: e.pointerId, sx: e.clientX, sy: e.clientY, x: e.clientX, y: e.clientY, max, far: false };
      inp.drawing = true;
      inp.power = 0;
    };
    const moved = (e) => {
      const { hand } = inp;
      if (!hand || e.pointerId !== hand.id) return;
      hand.x = e.clientX;
      hand.y = e.clientY;
      const dx = hand.sx - hand.x;
      const dy = hand.y - hand.sy;
      const d = Math.hypot(dx, dy);
      hand.far = d > DEAD_PX;
      if (hand.far) {
        inp.aim = Math.atan2(dy, dx);
        inp.power = Math.max(0.25, Math.min(1, d / hand.max));
      } else inp.power = 0;
      showBand();
    };
    const up = (e) => {
      if (!inp.hand || e.pointerId !== inp.hand.id) return;
      if (e.type === 'pointercancel') cancel();
      else release();
      showBand();
    };
    const noScroll = (e) => e.preventDefault();
    const noMenu = (e) => e.preventDefault();
    slot.addEventListener('pointerdown', down);
    slot.addEventListener('touchmove', noScroll, { passive: false });
    slot.addEventListener('contextmenu', noMenu);
    window.addEventListener('pointermove', moved);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      slot.removeEventListener('pointerdown', down);
      slot.removeEventListener('touchmove', noScroll);
      slot.removeEventListener('contextmenu', noMenu);
      window.removeEventListener('pointermove', moved);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
  }, [meId, cancel, release]);

  // ── Keyboard ──────────────────────────────────────────────────
  useEffect(() => {
    if (!meId) return undefined;
    const inp = input.current;
    const onDown = (e) => {
      if (!latest.current.playing || isUiFocused() || e.ctrlKey || e.metaKey || e.altKey) return;
      const known = WALK[e.code] || DRAW.includes(e.code) || SPECIAL.includes(e.code) || ['ArrowUp', 'ArrowDown', 'KeyQ', 'Escape'].includes(e.code);
      const digit = /^(Digit|Numpad)([1-7])$/.exec(e.code);
      if (!known && !digit) return;
      e.preventDefault();
      if (document.activeElement?.tagName === 'BUTTON') document.activeElement.blur();
      if (e.repeat) return;
      if (digit) setStance(Number(digit[2]) - 1);
      else if (SPECIAL.includes(e.code)) toggleSpecial();
      else if (e.code === 'KeyQ') inp.aim = flip(inp.aim ?? 0);
      else if (e.code === 'Escape') cancel();
      else inp.codes.add(e.code);
    };
    const onUp = (e) => {
      if (!inp.codes.delete(e.code)) return;
      if (DRAW.includes(e.code) && !inp.hand) release();
    };
    const letGo = () => {
      inp.codes.clear();
      inp.pads.clear();
      cancel();
      if (bandRef.current) bandRef.current.style.opacity = 0;
      latest.current.source.input({ k: 0, d: false, p: 0 }); // Frames stop in a background tab
    };
    const outside = (e) => {
      if (!wrapRef.current?.contains(e.target)) letGo();
    };
    const onFocus = () => {
      if (isUiFocused()) letGo();
    };
    const onTouch = () => setTouchUi(true);
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    window.addEventListener('blur', letGo);
    window.addEventListener('pointerdown', outside);
    window.addEventListener('focusin', onFocus);
    window.addEventListener('touchstart', onTouch, { once: true, passive: true });
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', letGo);
      window.removeEventListener('pointerdown', outside);
      window.removeEventListener('focusin', onFocus);
      window.removeEventListener('touchstart', onTouch);
    };
  }, [meId, cancel, release, setStance, toggleSpecial]);

  // ── Touch pads: each finger holds one key ─────────────────────
  const pad = (bitOf) => {
    const press = (e) => input.current.pads.set(e.pointerId, bitOf(e));
    const free = (e) => input.current.pads.delete(e.pointerId);
    return {
      onPointerDown: (e) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        press(e);
      },
      onPointerMove: (e) => input.current.pads.has(e.pointerId) && press(e),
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

  const special = ARROWS[hud.special] || ARROWS[1];
  const ready = hud.rage >= 100;
  const specialButton = (
    <button
      type="button"
      className={`${styles.special} ${hud.armed ? styles.armed : ''}`}
      style={{ '--color': special.color, '--rage': `${Math.min(100, hud.rage)}%` }}
      data-full={ready}
      aria-pressed={hud.armed}
      title={special.hint}
      onClick={toggleSpecial}
    >
      <span aria-hidden="true">{special.icon}</span>
      <span className={styles.specialName}>{hud.armed ? 'Đã lắp!' : special.name}</span>
      {!touchUi && <kbd>E</kbd>}
    </button>
  );
  const stances = (
    <div className={styles.stances} role="radiogroup" aria-label="Thế đứng">
      {STANCES.map((s, i) => (
        <button
          key={s.id}
          type="button"
          role="radio"
          aria-checked={hud.stance === i}
          aria-label={s.name}
          title={`${s.name}: ${s.hint}`}
          className={`${styles.stance} ${hud.stance === i ? styles.stanceOn : ''}`}
          onClick={() => setStance(i)}
        >
          <span aria-hidden="true">{s.icon}</span>
          {!touchUi && <small>{i + 1}</small>}
        </button>
      ))}
      <span className={styles.stanceName}>{STANCES[hud.stance]?.name}</span>
    </div>
  );

  return (
    <div ref={wrapRef} className={`${styles.wrap} ${touchUi && meId ? styles.touch : ''} ${meId ? '' : styles.watching}`}>
      <div ref={slotRef} className={styles.slot}>
        <div ref={arenaRef} className={styles.arena}>
          <canvas ref={canvasRef} className={styles.canvas} role="img" aria-label="Sân bắn cung" />
          {children}
        </div>
        <div ref={bandRef} className={styles.band} aria-hidden="true" />
      </div>

      {meId && touchUi && (
        <>
          <div className={styles.left}>
            <div className={styles.pad} role="application" aria-label="Đi trái phải" {...pad(side)}>
              <span aria-hidden="true">◀</span>
              <span aria-hidden="true">▶</span>
            </div>
            <button type="button" className={styles.jump} {...pad(() => KEY_JUMP)}>
              NHẢY
            </button>
          </div>
          <div className={styles.right}>
            {specialButton}
            {stances}
          </div>
          <p className={styles.rotate}>Kéo tay ngược hướng muốn bắn rồi thả. Xoay ngang điện thoại để sân to hơn.</p>
        </>
      )}
      {meId && !touchUi && (
        <div className={styles.bar}>
          {stances}
          {specialButton}
          <p className={styles.keys}>
            <strong>Kéo chuột</strong> ngược hướng bắn rồi thả · <strong>A D</strong> đi · <strong>W / Space</strong> nhảy · <strong>1–7</strong> đổi thế
          </p>
        </div>
      )}
      {meId && isHybrid && (
        <button type="button" className={styles.toggle} aria-pressed={touchUi} onClick={() => setTouchUi((v) => !v)}>
          {touchUi ? 'Ẩn tay cầm' : 'Tay cầm'}
        </button>
      )}
    </div>
  );
}

function playSound(e, meId) {
  const mine = e.id === meId || e.by === meId;
  if (e.k === 'shot') sfx.playBowShot(e.pull, e.type);
  else if (e.k === 'hit') {
    sfx.playArrowHit(e.zone);
    if (e.type === 3) sfx.playIceCrack();
    if (e.id === meId) navigator.vibrate?.(e.zone === 'head' ? 120 : 60);
  } else if (e.k === 'stick') sfx.playArrowStick();
  else if (e.k === 'blast') sfx.playBombExplode(4);
  else if (e.k === 'splash') sfx.playSplash();
  else if (e.k === 'plop') sfx.playSplash(true);
  else if (e.k === 'clash') sfx.playArrowClash();
  else if (e.k === 'gift') sfx.playBombPickup();
  else if (e.k === 'ward') sfx.playBombShield();
  else if (e.k === 'fall') sfx.playWoodRattle();
  else if (e.k === 'death') sfx.playWoodRattle(true);
  else if (e.k === 'jump' && mine) sfx.playSumoDash();
  else if (e.k === 'go') sfx.playGong();
  else if (e.k === 'flood') sfx.playBombAlarm();
}
