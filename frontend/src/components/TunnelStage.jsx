import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ITEMS, KEY_ITEM, KEY_JUMP, KEY_LEFT, KEY_RIGHT, ROW, ranking } from '../../shared/tunnelRules.js';
import { sanitizeAvatar } from '../constants';
import { useStillTouch } from '../hooks/useStillTouch';
import { TunnelScene } from '../three/tunnelScene';
import { pageGap } from '../utils/pageGap';
import { sfx } from '../utils/sfx';
import { detectHybrid, detectTouch } from '../utils/touch';
import { timeText } from '../utils/tunnelStore';
import { isUiFocused, pressesButton } from '../utils/uiFocus';
import { tellApart } from '../utils/names';
import styles from './TunnelStage.module.css';
import { holdStill } from '../utils/lostTouch';

const KEYS = {
  KeyA: KEY_LEFT, ArrowLeft: KEY_LEFT, KeyD: KEY_RIGHT, ArrowRight: KEY_RIGHT,
  KeyW: KEY_JUMP, ArrowUp: KEY_JUMP, Space: KEY_JUMP,
  KeyE: KEY_ITEM, KeyK: KEY_ITEM, KeyS: KEY_ITEM, ArrowDown: KEY_ITEM, Enter: KEY_ITEM,
};

/**
 * The picture of the race with all controls. source: LocalRace or RemoteRace. people: [{ id, name, avatar, color }].
 * playing: my keys count. best: metres to beat in an endless run. onEvent hears about everything that happens.
 */
export default function TunnelStage({ source, meId, people, look = 0, playing = true, best = null, bottomGap = 17, onEvent, children }) {
  const wrapRef = useRef(null);
  const slotRef = useRef(null);
  const canvasRef = useRef(null);
  const trackRef = useRef(null);
  const clockRef = useRef(null);
  const tagRefs = useRef(new Map());
  const labels = useMemo(() => (people.length > 4 ? tellApart(people) : {}), [people]);
  const dotRefs = useRef(new Map());
  const input = useRef({ codes: new Set(), pads: new Map() });
  const latest = useRef({});
  latest.current = { source, meId, people, look, playing, best, onEvent };
  useStillTouch(wrapRef);

  const [touchUi, setTouchUi] = useState(detectTouch);
  const [isHybrid] = useState(detectHybrid);
  latest.current.touchUi = touchUi;
  const [failed, setFailed] = useState(false);
  const [hud, setHud] = useState({ place: 0, of: 0, item: 0, watch: null, last: false });
  const [cue, setCue] = useState(null); // { id, text, big }
  const cueTimer = useRef(0);

  const flash = useCallback((text, big, ms) => {
    clearTimeout(cueTimer.current);
    setCue({ id: Math.random(), text, big });
    cueTimer.current = setTimeout(() => setCue(null), ms);
  }, []);

  const sync = useCallback(() => {
    const inp = input.current;
    let k = 0;
    if (latest.current.playing) {
      for (const code of inp.codes) k |= KEYS[code];
      for (const bit of inp.pads.values()) k |= bit;
    }
    latest.current.source.setKeys(k);
  }, []);

  useEffect(() => {
    let scene;
    try {
      scene = new TunnelScene(canvasRef.current, {
        lowPower: detectTouch(),
        reducedMotion: window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches,
      });
    } catch {
      setFailed(true); // No 3D graphics on this device
      return undefined;
    }
    const wrap = wrapRef.current;
    const slot = slotRef.current;
    let height = 0;
    let size = '';
    const fit = () => {
      const top = wrap.getBoundingClientRect().top + window.scrollY;
      // The page around it may leave more room for the bar at the bottom of a phone
      const gap = pageGap(wrap, Math.max(bottomGap, parseFloat(getComputedStyle(wrap.parentElement).paddingBottom) || 0));
      const next = Math.max(170, Math.floor(window.innerHeight - top - gap));
      if (Math.abs(next - height) >= 2) {
        height = next;
        wrap.style.height = `${next}px`;
      }
      const now = `${slot.clientWidth}x${slot.clientHeight}`;
      if (slot.clientWidth < 10 || slot.clientHeight < 10 || now === size) return;
      size = now;
      scene.resize(slot.clientWidth, slot.clientHeight);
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
    let version = -1;
    let shownRace = null;
    let shownHud = '';
    let shownClock = '';
    let count = 9;
    let outAt = 0;
    let drawnAt = 0;
    let drawnSize = '';
    const frame = (now) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.1, Math.max(0.001, (now - prev) / 1000));
      prev = now;
      if (now > nextFit) {
        nextFit = now + 400;
        fit();
      }
      const { source: src, meId, people: who, look: theme } = latest.current;
      if (!src.race) return;
      // Nothing moves behind a pause or a score board: a picture now and then is enough
      const same = src.version === version && src.race === shownRace && size === drawnSize;
      if ((src.paused || src.resting) && same && now - drawnAt < 250) return;
      drawnAt = now;
      drawnSize = size;
      if (src.version !== version || src.race !== shownRace) {
        version = src.version;
        shownRace = src.race;
        scene.setRace(src, who, theme);
        scene.warm();
        count = 9;
        outAt = 0;
      }
      sync();
      const events = src.step(dt);

      const me = src.runner(meId);
      const order = ranking(src.race);
      // Out of the race: watch whoever leads
      if (me?.state === 'out' || (me && src.race.gone[me.id])) outAt ||= now;
      const watching = !me || (outAt && now - outAt > 900);
      const focus = watching ? order.find((r) => r.state === 'run' || r.state === 'lost') || order[0] : me;
      scene.update(dt, focus?.id);

      for (const e of events) {
        scene.play(e);
        playSound(e, meId);
        if (e.k === 'fx' && e.id === meId && e.by) {
          const item = ITEMS.find((i) => i?.id === e.fx);
          flash(`${item.icon} ${item.name} từ ${who.find((p) => p.id === e.by)?.name || 'phía sau'}!`, false, 900);
        }
        if (e.k === 'back' && e.id === meId && e.carried) flash('Rơi 3 lần, được đưa qua đoạn này', false, 1500);
        latest.current.onEvent?.(e, src);
      }

      const left = Math.ceil(-src.clock / 60);
      if (left !== count) {
        if (left > 0 && left <= 3) {
          flash(`${left}`, true, 950);
          sfx.playCountdownBeep(false);
        } else if (left === 0 && count > 0 && count < 9) {
          flash('CHẠY!', true, 800);
          sfx.playCountdownBeep(true);
        }
        count = left;
      }

      // Names, my own one lowest
      const w = slot.clientWidth;
      const placed = [];
      // In a crowd only the three closest runners have names
      const named =
        who.length > 4
          ? new Set(
              src.race.runners
                .filter((r) => r.id !== focus?.id && scene.tagOf(r.id))
                .sort((a, b) => Math.abs(a.s - focus.s) - Math.abs(b.s - focus.s))
                .slice(0, 3)
                .map((r) => r.id)
            )
          : null;
      for (const [id, el] of tagRefs.current) {
        let pos = id === focus?.id || (named && !named.has(id)) ? null : scene.tagOf(id);
        // Somebody outside the picture needs no name at its edge, where it would lie below the buttons
        if (pos && (pos.x < 0 || pos.x > w || pos.y > slot.clientHeight)) pos = null;
        if (pos && latest.current.touchUi && pos.y > slot.clientHeight - 118 && (pos.x < w * 0.33 || pos.x > w * 0.6)) pos = null;
        el.style.opacity = pos ? Math.min(1, 1.5 - pos.far / 55) : 0;
        if (!pos) continue;
        const half = el.offsetWidth / 2 + 3;
        const h = el.offsetHeight + 1;
        const x = Math.max(half, Math.min(w - half, pos.x));
        let y = Math.max(h + 44, Math.min(slot.clientHeight - 4, pos.y));
        for (let i = 0; i < placed.length; i++) {
          const t = placed[i];
          if (Math.abs(t.x - x) < t.half + half - 4 && Math.abs(t.y - y) < h) {
            y = t.y - h;
            i = -1;
          }
        }
        placed.push({ x, y, half });
        el.style.transform = `translate(-50%, -100%) translate(${x}px, ${y}px)`;
      }

      const goal = src.course.end * ROW;
      const top = order[0]?.s || 1;
      // Alone in an endless run: the way to the record, after that to the next 250 m
      const { best: record } = latest.current;
      const mark = record === null ? 0 : top < record ? record : (Math.floor(top / 250) + 1) * 250;
      if (trackRef.current) trackRef.current.dataset.goal = !mark ? '' : mark === record ? 'record' : 'mark';
      for (const [id, el] of dotRefs.current) {
        const r = src.runner(id);
        const gone = !r || src.race.gone[id] || r.state === 'out';
        el.style.opacity = gone ? 0.25 : 1;
        if (r) el.style.left = `${Math.max(0, Math.min(1, mark ? r.s / mark : Number.isFinite(goal) ? r.s / goal : 1 - (top - r.s) / 60)) * 100}%`;
      }
      const shown = focus || order[0];
      const ticks = shown ? shown.finish || Math.max(0, shown.tick) : 0;
      const text = src.world.last ? `${Math.max(0, Math.floor(shown?.s || 0))} m` : timeText(shown?.finish ? ticks : ticks - (ticks % 6));
      if (text !== shownClock && clockRef.current) {
        shownClock = text;
        clockRef.current.textContent = text;
      }
      const next = { place: me && !watching ? order.indexOf(me) + 1 : 0, of: order.length, item: me?.item || 0, watch: watching && focus ? focus.id : null, last: src.world.last };
      const key = JSON.stringify(next);
      if (key !== shownHud) {
        shownHud = key;
        setHud(next);
      }
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      cancelAnimationFrame(queued);
      clearTimeout(cueTimer.current);
      observer.disconnect();
      window.removeEventListener('resize', later);
      scene.dispose();
    };
  }, [bottomGap, flash, sync]);

  useEffect(() => {
    if (playing) return;
    input.current.codes.clear();
    input.current.pads.clear();
  }, [playing]);

  useEffect(() => {
    if (!meId) return undefined;
    const inp = input.current;
    const onDown = (e) => {
      if (!KEYS[e.code] || !latest.current.playing || isUiFocused() || pressesButton(e) || e.ctrlKey || e.metaKey || e.altKey) return;
      e.preventDefault();
      if (document.activeElement?.tagName === 'BUTTON') document.activeElement.blur();
      if (e.repeat) return;
      inp.codes.add(e.code);
      sync();
    };
    const onUp = (e) => {
      if (inp.codes.delete(e.code)) sync();
    };
    const letGo = () => {
      inp.codes.clear();
      inp.pads.clear();
      sync();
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
  }, [meId, sync]);

  // Every finger holds one key; the run pad follows a sliding thumb
  const pad = (bitOf) => {
    const press = (e) => {
      if (latest.current.playing) input.current.pads.set(e.pointerId, bitOf(e));
      sync();
    };
    const free = (e) => {
      input.current.pads.delete(e.pointerId);
      sync();
    };
    return {
      ref: holdStill,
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

  const item = ITEMS[hud.item];
  const itemButton = meId && (
    <button type="button" className={styles.item} data-full={Boolean(item)} title={item?.hint} aria-label={item ? `Dùng ${item.name}` : 'Chưa có đồ'} {...pad(() => KEY_ITEM)}>
      <span aria-hidden="true">{item ? item.icon : '🏮'}</span>
      <small>{item ? item.name : 'Chưa có đồ'}</small>
      {!touchUi && item && <kbd>E</kbd>}
    </button>
  );
  const watched = hud.watch && people.find((p) => p.id === hud.watch);

  return (
    <div ref={wrapRef} className={`${styles.wrap} ${touchUi && meId ? styles.touch : ''}`}>
      <div ref={slotRef} className={styles.slot}>
        <div ref={canvasRef} className={styles.canvas} role="img" aria-label="Đường đua trong lồng đèn" />
        <div className={styles.tags} aria-hidden="true">
          {people.map((p) => (
            <span
              key={p.id}
              ref={(el) => {
                if (el) tagRefs.current.set(p.id, el);
                else tagRefs.current.delete(p.id);
              }}
              className={styles.tag}
              style={{ '--color': p.color }}
            >
              {p.mark ? `${p.mark} ` : ''}
              {labels[p.id] || p.name}
            </span>
          ))}
        </div>
        <div className={styles.top}>
          {hud.place > 0 && hud.of > 1 && (
            <span className={styles.place} aria-label={`Hạng ${hud.place} trên ${hud.of}`}>
              <b key={hud.place}>{hud.place}</b>/{hud.of}
            </span>
          )}
          <div ref={trackRef} className={`${styles.track} ${hud.last ? styles.endless : ''} ${people.length > 4 ? styles.crowd : ''}`} aria-hidden="true">
            {people.map((p) => (
              <span
                key={p.id}
                ref={(el) => {
                  if (el) dotRefs.current.set(p.id, el);
                  else dotRefs.current.delete(p.id);
                }}
                className={p.id === meId ? styles.meDot : ''}
                style={{ '--color': p.color }}
              >
                {sanitizeAvatar({ id: p.avatar }).emoji}
              </span>
            ))}
          </div>
          <span ref={clockRef} className={`${styles.clock} tabular-nums`} />
        </div>
        {failed && <p className={styles.failed}>Máy này chưa bật đồ họa 3D nên không vẽ được đường đua.</p>}
        {cue && playing && (
          <div key={cue.id} className={`${styles.cue} ${cue.big ? styles.big : ''}`} role="status">
            {cue.text}
          </div>
        )}
        {watched && hud.of > 1 && <div className={styles.watch}>Đang xem {watched.name}</div>}
        {!touchUi && playing && itemButton}
        {children}
      </div>

      {meId && touchUi && (
        <>
          <div className={styles.pad} role="application" aria-label="Rẽ trái phải" {...pad(side)}>
            <span aria-hidden="true">◀</span>
            <span aria-hidden="true">▶</span>
          </div>
          <div className={styles.right}>
            {itemButton}
            <button type="button" className={styles.jump} {...pad(() => KEY_JUMP)}>
              NHẢY
            </button>
          </div>
        </>
      )}
      {meId && !touchUi && (
        <p className={styles.keys}>
          <span><strong>A D / ← →</strong> rẽ, chạy lên vách</span> · <span><strong>W / ↑ / Space</strong> nhảy, giữ lâu để nhảy xa</span> · <span><strong>E / ↓</strong> dùng đồ</span>
        </p>
      )}
      {meId && isHybrid && (
        <button type="button" className={styles.toggle} aria-pressed={touchUi} onClick={() => setTouchUi((v) => !v)}>
          {touchUi ? 'Ẩn tay cầm' : 'Tay cầm'}
        </button>
      )}
    </div>
  );
}

// Chrome complains when a page that nobody has touched yet wants to vibrate
const buzz = (ms) => navigator.userActivation?.hasBeenActive && navigator.vibrate?.(ms);

function playSound(e, meId) {
  const mine = e.id === meId;
  if (e.k === 'fx') {
    if (mine && e.by) sfx.playTankLaser();
    else if (mine) sfx.playMagic();
  } else if (e.k === 'use' && !mine) sfx.playSkip();
  else if (!mine) return;
  else if (e.k === 'jump' || e.k === 'flap') sfx.playHop(2);
  else if (e.k === 'boost') sfx.playSumoDash();
  else if (e.k === 'spring' || e.k === 'flip') sfx.playReverse();
  else if (e.k === 'gift') sfx.playBombPickup();
  else if (e.k === 'use') sfx.playSoccerSkill('fire');
  else if (e.k === 'saved') sfx.playBombShield();
  else if (e.k === 'crack') sfx.playIceCrack();
  else if (e.k === 'crate') {
    sfx.playWoodRattle();
    buzz(60);
  } else if (e.k === 'zap') {
    sfx.playTankBounce();
    buzz(90);
  } else if (e.k === 'fall') {
    sfx.playSumoFall();
    buzz(120);
  } else if (e.k === 'done') sfx.playCrowd();
}
