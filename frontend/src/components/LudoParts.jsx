import { memo, useLayoutEffect, useRef } from 'react';
import { PLAYER_COLORS, TEAM_COLORS, TEAM_LABELS, sanitizeAvatar } from '../constants';
import { DOOR, RING, cellOf, homeCell, isGift, isHome, ringCell, stableCentre } from '../../shared/ludoRules.js';
import { SKILL_INFO } from '../utils/ludoPlayback';
import { ClockRing, TalkBubble } from './TableTalk';
import styles from './LudoScreen.module.css';

export const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
const QUARTERS = [0, 1, 2, 3];
const EMPTY_COLOR = '#8b93a7';
const INK = '#3b2a1c';

export const colorOf = (player) => PLAYER_COLORS[(player?.slotIndex ?? 0) % PLAYER_COLORS.length];

/** The wooden board. `colors` by quarter on screen: 0 top right, 1 bottom right, 2 bottom left, 3 top left. */
export const Board = memo(function Board({ c0, c1, c2, c3, slots, gifts }) {
  const colors = [c0, c1, c2, c3];
  return (
    <svg className={styles.board} viewBox="0 0 15 15" aria-hidden="true">
      <defs>
        <linearGradient id="ludo-wood" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fbeecb" />
          <stop offset="1" stopColor="#ecd3a0" />
        </linearGradient>
      </defs>
      <rect width="15" height="15" rx="0.55" fill="#7a4a26" />
      <rect x="0.12" y="0.12" width="14.76" height="14.76" rx="0.45" fill="url(#ludo-wood)" />
      {QUARTERS.map((q) => {
        const [x, y] = stableCentre(q);
        const color = colors[q] || EMPTY_COLOR;
        return (
          <g key={q} opacity={colors[q] ? 1 : 0.4}>
            <rect x={x - 2.35} y={y - 2.35} width="5.7" height="5.7" rx="0.7" fill={color} stroke={INK} strokeWidth="0.06" />
            <rect x={x - 1.95} y={y - 1.95} width="4.9" height="4.9" rx="0.5" fill="#fff8e6" opacity="0.34" />
            <circle cx={x + 0.5} cy={y + 0.5} r="1.45" fill="#fff8e6" stroke={INK} strokeWidth="0.05" />
            {[0, 1, 2, 3].slice(0, slots).map((i) => {
              const [u, v] = cellOf(q, -1, i);
              return <ellipse key={i} cx={u + 0.5} cy={v + 0.66} rx="0.55" ry="0.36" fill={INK} opacity="0.25" />;
            })}
          </g>
        );
      })}
      {Array.from({ length: RING }, (_, n) => {
        const [x, y] = ringCell(n);
        const q = Math.floor(n / 14);
        const start = n % 14 === 0;
        const door = n % 14 === 13;
        const own = start ? colors[q] : door ? colors[(q + 1) % 4] : null;
        return (
          <g key={n}>
            <rect x={x + 0.06} y={y + 0.06} width="0.88" height="0.88" rx="0.24" fill={own || '#fffdf5'} stroke={INK} strokeWidth="0.05" />
            {start && <path d="M0 -0.24V0.24M-0.18 0.06L0 0.24L0.18 0.06" transform={`translate(${x + 0.5} ${y + 0.5}) rotate(${q * 90})`} fill="none" stroke="#fff" strokeWidth="0.13" strokeLinecap="round" strokeLinejoin="round" />}
            {gifts && isGift(n) && <text x={x + 0.5} y={y + 0.72} fontSize="0.6" textAnchor="middle">🎁</text>}
          </g>
        );
      })}
      {QUARTERS.flatMap((q) =>
        [1, 2, 3, 4, 5, 6].map((slot) => {
          const [x, y] = homeCell(q, slot);
          const goal = slot > 6 - slots;
          return (
            <g key={`${q}/${slot}`} opacity={colors[q] ? 1 : 0.45}>
              <rect x={x + 0.06} y={y + 0.06} width="0.88" height="0.88" rx="0.16" fill={colors[q] || EMPTY_COLOR} stroke={INK} strokeWidth="0.05" />
              {goal && <rect x={x + 0.15} y={y + 0.15} width="0.7" height="0.7" rx="0.12" fill="none" stroke="#fff" strokeWidth="0.06" strokeDasharray="0.14 0.08" />}
              <text x={x + 0.5} y={y + 0.72} fontSize="0.6" fontWeight="900" textAnchor="middle" fill="#fff" stroke={INK} strokeWidth="0.09" paintOrder="stroke">{slot}</text>
            </g>
          );
        })
      )}
      <rect x="7.02" y="7.02" width="0.96" height="0.96" rx="0.2" fill="#d9462f" stroke={INK} strokeWidth="0.06" />
      <path d="M7.5 7.14l.11.24.26.03-.19.18.05.26-.23-.13-.23.13.05-.26-.19-.18.26-.03z" fill="#ffd84a" />
    </svg>
  );
});

export function HorseArt({ color, id }) {
  return (
    <svg viewBox="0 0 40 50" aria-hidden="true">
      <defs>
        <linearGradient id={`h-${id}`} x1="0" y1="0" x2="1" y2="0.6">
          <stop offset="0" stopColor="#fff" stopOpacity="0.65" />
          <stop offset="0.45" stopColor="#fff" stopOpacity="0" />
          <stop offset="1" stopColor="#000" stopOpacity="0.34" />
        </linearGradient>
      </defs>
      <g stroke="#1b1320" strokeWidth="2.2" strokeLinejoin="round">
        <path d="M6 43c0-4 6-6 14-6s14 2 14 6-6 5.5-14 5.5S6 47 6 43z" fill={color} />
        <path d="M11 40c0-8 7-11 7.500-17.500C15 25 11.500 27.500 8.500 26.500 5 25.300 5.200 21 8 18.500l6.200-8.300L13 3.500l6.500 4.200C29.500 8.500 34.500 18 33 28c-.7 4.600-1.800 8-1 12-5 2.500-16 2.500-21 0z" fill={color} />
        <path d="M11 40c0-8 7-11 7.500-17.500C15 25 11.500 27.500 8.500 26.500 5 25.300 5.200 21 8 18.500l6.200-8.300L13 3.500l6.500 4.200C29.500 8.500 34.500 18 33 28c-.7 4.600-1.800 8-1 12-5 2.500-16 2.500-21 0z" fill={`url(#h-${id})`} stroke="none" />
      </g>
      <path d="M22 9.500c6 2.500 8.800 9 7.800 17" fill="none" stroke="#fff" strokeWidth="2.600" strokeLinecap="round" opacity="0.85" />
      <circle cx="17" cy="15.500" r="2" fill="#1b1320" />
      <circle cx="16.400" cy="14.900" r="0.700" fill="#fff" />
      <path d="M8.600 22.800l1.800-.6" stroke="#1b1320" strokeWidth="1.600" strokeLinecap="round" />
    </svg>
  );
}

/** One horse. When its square changes it hops along `motion.current` (set by the event being shown). */
export function Horse({ ident, index, cell, color, number, shield, movable, chosen, motion, cellPx, home, onPick }) {
  const ref = useRef(null);
  const [x, y] = cell;
  useLayoutEffect(() => {
    const m = motion.current[ident];
    delete motion.current[ident];
    if (!m || !ref.current || reducedMotion() || document.hidden) return;
    const to = m.cells.at(-1);
    const px = ([u, v], up = 0) => `translate(${(u - to[0]) * cellPx}px, ${(v - to[1]) * cellPx - up * cellPx}px)`;
    const frames = [];
    m.cells.forEach((c, i) => {
      frames.push({ transform: `${px(c)} rotate(0deg) scale(1, ${i ? 0.9 : 1})`, easing: 'ease-out' });
      const next = m.cells[i + 1];
      if (next) frames.push({ transform: `${px([(c[0] + next[0]) / 2, (c[1] + next[1]) / 2], m.kicked ? 3.2 : 0.55)} rotate(${m.kicked ? 540 : 0}deg) scale(1.06)`, easing: 'ease-in' });
    });
    if (m.kicked) frames[frames.length - 1] = { transform: `${px(to)} rotate(1080deg)` };
    ref.current.animate(frames, { duration: m.ms, delay: m.delay || 0, fill: 'backwards' });
    // Only when the horse has a new square
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [x, y]);
  const style = { left: `${((x + 0.5) / 15) * 100}%`, top: `${((y + 0.9) / 15) * 100}%`, zIndex: 10 + Math.round(y * 2) };
  const body = (
    <span className={styles.horseBody}>
      <HorseArt color={color} id={ident.replace(/\W/g, '')} />
      {shield > 0 && <span className={styles.shield} aria-label="Có khiên" />}
      {movable && <b className="tabular-nums">{number}</b>}
    </span>
  );
  return movable ? (
    <button ref={ref} type="button" className={styles.horse} data-movable data-i={index} data-chosen={chosen || undefined} style={style} aria-label={`Ngựa số ${number}`} onClick={onPick}>
      {body}
    </button>
  ) : (
    <span ref={ref} className={styles.horse} data-home={home || undefined} style={style}>{body}</span>
  );
}

const FACES = { 1: 'rotateY(0deg)', 2: 'rotateX(90deg)', 3: 'rotateY(90deg)', 4: 'rotateY(-90deg)', 5: 'rotateX(-90deg)', 6: 'rotateY(180deg)' };
/** How the cube has to be turned to show each face to the player. */
const SHOW = { 1: [0, 0], 2: [-90, 0], 3: [0, -90], 4: [0, 90], 5: [90, 0], 6: [0, 180] };
const PIPS = { 1: [5], 2: [1, 9], 3: [1, 5, 9], 4: [1, 3, 7, 9], 5: [1, 3, 5, 7, 9], 6: [1, 3, 4, 6, 7, 9] };

/** A 3D die. A new `throwKey` throws it. */
export function Die({ face, throwKey, active, hot, label, onRoll, style }) {
  const cube = useRef(null);
  const box = useRef(null);
  const [rx, ry] = SHOW[face] || SHOW[1];
  useLayoutEffect(() => {
    if (!throwKey || reducedMotion() || document.hidden) return;
    const spin = (k) => `rotateX(${rx - 720 * k}deg) rotateY(${ry + 900 * k}deg) rotateZ(${200 * k}deg)`;
    cube.current?.animate([{ transform: spin(1) }, { transform: spin(0.28), offset: 0.55 }, { transform: spin(0) }], { duration: 760, easing: 'cubic-bezier(0.2, 0.6, 0.3, 1)' });
    box.current?.animate(
      [
        { translate: '0 60%', scale: 0.7 }, { translate: '0 -120%', scale: 1.5, offset: 0.35 }, { translate: '0 0', scale: 1, offset: 0.65 },
        { translate: '0 -26%', scale: 1.08, offset: 0.8 }, { translate: '0 0', scale: 1 },
      ],
      { duration: 760 }
    );
    // One throw per key
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [throwKey]);
  return (
    <button ref={box} type="button" className={styles.die} style={style} data-hot={hot || undefined} disabled={!active} onClick={onRoll} aria-label={label}>
      <span ref={cube} className={styles.cube} style={{ transform: `rotateX(${rx}deg) rotateY(${ry}deg)` }}>
        {[1, 2, 3, 4, 5, 6].map((n) => (
          <span key={n} className={styles.dieFace} style={{ transform: `${FACES[n]} translateZ(calc(var(--die) / 2))` }}>
            {PIPS[n].map((p) => <i key={p} data-red={n === 1 || n === 4 || undefined} style={{ gridArea: `${Math.ceil(p / 3)} / ${((p - 1) % 3) + 1}` }} />)}
          </span>
        ))}
      </span>
    </button>
  );
}

export function PlayerPanel({ id, view, player, me, place, said, clock, away, tick }) {
  const av = sanitizeAvatar(player?.avatar);
  const on = view.turn === id && view.phase !== 'over';
  const horses = view.horses[id];
  const gone = view.quit[id];
  return (
    <div className={`${styles.panel} ${styles[`panel_${place}`]}`} data-turn={on || undefined} data-gone={Boolean(gone) || undefined} style={{ '--seat': colorOf(player) }}>
      <TalkBubble said={said} below={place[0] === 't'} />
      <span className={styles.ring}>
        {on && <ClockRing deadline={clock.deadline} turnMs={clock.turnMs} tick={tick} />}
        <span className={styles.face} style={{ background: av.color }} aria-hidden="true">{av.emoji}</span>
      </span>
      <span className={styles.about}>
        <span className={styles.name} style={view.teams ? { color: TEAM_COLORS[view.teams[id]] } : undefined}>{id === me ? 'Bạn' : player?.name || 'Người chơi'}{away ? ' ⏳' : ''}</span>
        <span className={styles.state}>
          {view.teams && <b style={{ color: TEAM_COLORS[view.teams[id]] }}>{TEAM_LABELS[view.teams[id]]}</b>}
          {gone && <em>{view.teams ? 'Đã rời' : 'Đã rời ván'}</em>}
          {gone && !view.teams ? null : isHome(view, id) ? !gone && <em>Về đích!</em> : (
            <span className={styles.pips} aria-label={`${horses.filter((p) => p > DOOR).length} ngựa trong chuồng đích`}>
              {[...horses].sort((a, b) => b - a).map((p, i) => <i key={i} data-at={p > DOOR ? 'home' : p >= 0 ? 'out' : undefined} />)}
            </span>
          )}
          {!gone && view.skills[id].map((s, i) => <span key={i} className={styles.skillIcon} title={SKILL_INFO[s].name}>{SKILL_INFO[s].icon}</span>)}
        </span>
      </span>
    </div>
  );
}
