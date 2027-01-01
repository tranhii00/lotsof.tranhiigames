import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { PLAYER_COLORS, TEAM_COLORS, TEAM_ICONS, TEAM_LABELS, sanitizeAvatar } from '../constants';
import { UNO_COLORS, cardOf, cardPoints } from '../../shared/unoRules.js';
import { CARD_COLORS, COLOR_NAMES, sortHand } from '../utils/unoPlayback';
import { ClockRing, TalkBubble } from './TableTalk';
import { UnoBack, UnoFace } from './UnoCard';
import styles from './UnoScreen.module.css';

const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;

/** Lets an element start its life at `from` (a screen rectangle) and glide to where it belongs. */
export function flyIn(el, from, { delay = 0, ms = 380, turn = 0, spin = 0 } = {}) {
  if (!el || !from || reducedMotion()) return;
  const to = el.getBoundingClientRect();
  if (!to.width) return;
  const dx = from.left + from.width / 2 - (to.left + to.width / 2);
  const dy = from.top + from.height / 2 - (to.top + to.height / 2);
  const scale = Math.max(0.25, Math.min(1.6, from.width / to.width));
  const rest = `rotate(${turn}deg)`;
  el.animate(
    [
      { transform: `translate(${dx}px, ${dy}px) rotate(${turn - spin}deg) scale(${scale})`, zIndex: 40 },
      { transform: `translate(${dx * 0.35}px, ${dy * 0.35 - 14}px) rotate(${turn - spin * 0.3}deg) scale(1.14)`, offset: 0.62, zIndex: 40 },
      { transform: rest, zIndex: 40 },
    ],
    { duration: ms, delay, easing: 'cubic-bezier(0.25, 0.7, 0.3, 1)', fill: 'backwards' }
  );
}

export function Seat({ id, view, player, label, me, place, seatRef, said, clock, away, onTarget, risk, score, tick, next, drop = 0 }) {
  const av = sanitizeAvatar(player?.avatar);
  const on = view.turn === id && view.phase !== 'hand_over' && view.phase !== 'over';
  const count = view.counts[id] || 0;
  const gone = view.quit[id] ? 'Đã rời ván' : view.out[id] ? 'Bị loại' : '';
  const color = view.teams ? TEAM_COLORS[view.teams[id]] : PLAYER_COLORS[(player?.slotIndex ?? 0) % PLAYER_COLORS.length];
  const partnerHand = view.partner?.id === id ? view.partner.hand : null;
  const shown = Math.min(count, 8);
  const face = (
    <span className={styles.ring} style={{ '--seat': color }}>
      {on && <ClockRing deadline={clock.deadline} turnMs={clock.turnMs} tick={tick} />}
      <span className={styles.face} style={{ background: av.color }} aria-hidden="true">{av.emoji}</span>
      {count > 0 && <strong key={count} className={`${styles.count} tabular-nums`}>{count}</strong>}
    </span>
  );
  return (
    <div
      ref={seatRef}
      className={`${styles.seat} ${styles[`seat_${place}`] || ''}`}
      data-turn={on || undefined}
      data-gone={Boolean(gone) || undefined}
      data-risk={risk || undefined}
      data-next={next || undefined}
      style={drop ? { '--drop': `${drop}px` } : undefined}
    >
      <TalkBubble said={said} below={place !== 'bottom'} />
      {onTarget ? (
        <button type="button" className={styles.targetBtn} onClick={() => onTarget(id)} aria-label={`Đổi bài với ${player?.name}`}>
          {face}
          <span className={styles.targetText}>Đổi {count} lá</span>
        </button>
      ) : (
        face
      )}
      <span className={styles.who}>
        <span className={styles.name} title={player?.name}>
          {place === 'crowd' && view.teams ? `${TEAM_ICONS[view.teams[id]]} ` : ''}
          {id === me ? 'Bạn' : label || player?.name || 'Người chơi'}
          {away ? ' ⏳' : view.auto?.[id] ? ' 💤' : ''}
        </span>
        {score !== null && <span className={`${styles.points} tabular-nums`}>{score}đ</span>}
      </span>
      {gone ? (
        <span className={styles.goneText}>{gone}</span>
      ) : place === 'bottom' ? null : partnerHand ? (
        <span className={styles.partnerHand} aria-label="Bài đồng đội">
          {sortHand(view.mode, partnerHand).map((c) => (
            <span key={c} className={styles.miniCard}><UnoFace card={cardOf(view.mode, c)} /></span>
          ))}
        </span>
      ) : (
        <span className={styles.fan} aria-hidden="true">
          {Array.from({ length: shown }, (_, i) => (
            <span key={i} className={styles.fanCard} style={{ '--i': i - (shown - 1) / 2 }}><UnoBack /></span>
          ))}
        </span>
      )}
      {view.said[id] && count === 1 && !gone && <span className={styles.unoTag}>UNO!</span>}
    </div>
  );
}

/** One card in my hand. It mounts where it comes from (deck, another player) and slides into place. */
export function HandCard({ id, card, spot, size, playable, jump, chosen, tight, dim, enterFrom, onPlay }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const e = enterFrom.current;
    if (!e?.rect) return;
    flyIn(ref.current, e.rect, { delay: e.n * 70, spin: 30, turn: 0 });
    e.n += 1;
    // Only when the card appears
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <button
      type="button"
      ref={ref}
      tabIndex={-1}
      data-card={id}
      className={styles.handCard}
      data-playable={playable || undefined}
      data-jump={jump || undefined}
      data-chosen={chosen || undefined}
      data-tight={tight || undefined}
      data-dim={dim || undefined}
      disabled={!playable && !jump}
      style={{ left: spot.x, top: spot.y, width: size.w, height: size.h, '--turn': `${spot.turn}deg` }}
      onClick={(e) => {
        e.currentTarget.blur();
        onPlay(id, e.currentTarget.getBoundingClientRect());
      }}
    >
      <span className={styles.handInner}><UnoFace card={card} /></span>
    </button>
  );
}

const tilt = (id) => ((id * 47) % 29) - 14;

export function DiscardPile({ view, comesFrom, pileRef, children }) {
  return (
    <div className={styles.pile} ref={pileRef} aria-label="Lá vừa đánh">
      {view.discard.map((id, i) => (
        <DiscardCard key={id} id={id} view={view} top={i === view.discard.length - 1} comesFrom={comesFrom} />
      ))}
      {children}
    </div>
  );
}

function DiscardCard({ id, view, top, comesFrom }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const from = comesFrom.current;
    if (from?.id === id) flyIn(ref.current, from.rect, { turn: tilt(id), spin: 160, ms: 360 });
    // Only when the card lands
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <span ref={ref} className={styles.pileCard} style={{ transform: `rotate(${tilt(id)}deg)` }}>
      <UnoFace card={cardOf(view.mode, id)} color={top ? view.color : null} />
    </span>
  );
}

/** Four big quarters: easy to hit with a thumb. */
export function ColorPicker({ title, note, hand, mode, onPick, onCancel }) {
  return (
    <div className={styles.picker} role="group" aria-label={title}>
      <strong className={styles.pickerTitle}>{title}</strong>
      <div className={styles.wheel}>
        {UNO_COLORS.map((c) => {
          const n = hand.filter((id) => cardOf(mode, id).c === c).length;
          return (
            <button key={c} type="button" style={{ background: CARD_COLORS[c] }} onClick={() => onPick(c)}>
              {COLOR_NAMES[c]}
              <small>{n > 0 ? `có ${n} lá` : 'không có'}</small>
            </button>
          );
        })}
      </div>
      {note && <span className={styles.pickerNote}>{note}</span>}
      {onCancel && <button type="button" className={styles.cancel} onClick={onCancel}>Đánh lá khác</button>}
    </div>
  );
}

/** Cards turned over one by one (Colour Roulette) or a hand shown in a challenge. */
export function ShowCards({ title, mode, cards, stepMs = 0 }) {
  const [n, setN] = useState(stepMs ? 1 : cards.length);
  useEffect(() => {
    if (!stepMs) return undefined;
    const id = setInterval(() => setN((v) => Math.min(cards.length, v + 1)), stepMs);
    return () => clearInterval(id);
  }, [cards.length, stepMs]);
  const from = Math.max(0, n - 14);
  return (
    <div className={styles.reveal} role="status">
      <strong>{title}</strong>
      <span className={styles.revealCards}>
        {cards.slice(from, n).map((c) => (
          <span key={c} className={styles.revealCard}><UnoFace card={cardOf(mode, c)} /></span>
        ))}
      </span>
    </div>
  );
}

function Countdown({ until }) {
  const [s, setS] = useState(() => Math.max(0, Math.ceil((until - Date.now()) / 1000)));
  useEffect(() => {
    const id = setInterval(() => setS(Math.max(0, Math.ceil((until - Date.now()) / 1000))), 200);
    return () => clearInterval(id);
  }, [until]);
  return <span className="tabular-nums">{s}</span>;
}

/** End of a hand: what everybody still held and what it was worth. */
export function HandResult({ view, players, me, until }) {
  const { result, teams, scores, settings } = view;
  const crowd = view.order.length > 4;
  const worth = (id) => (result.hands[id] || []).reduce((sum, c) => sum + cardPoints(cardOf(view.mode, c)), 0);
  const people = view.order.filter((id) => !view.quit[id]);
  if (crowd) people.sort((a, b) => Number(result.winners.includes(b)) - Number(result.winners.includes(a)) || (view.out[a] ? 1 : 0) - (view.out[b] ? 1 : 0) || worth(a) - worth(b));
  const sides = teams ? Object.keys(scores).sort((a, b) => scores[b] - scores[a]) : [];
  const winnerName = teams && result.winners.length > 2 ? TEAM_LABELS[result.side] : result.winners.map((id) => (id === me ? 'Bạn' : players[id]?.name || 'Người chơi')).join(' & ');
  return (
    <div className={styles.handResult} data-crowd={crowd || undefined} role="status">
      <strong className={styles.resultTitle}>
        {winnerName} {result.how === 'mercy' ? 'trụ lại cuối cùng!' : 'hết bài!'}
        {settings.target > 0 && <em className="tabular-nums"> +{result.points}đ</em>}
      </strong>
      <ul>
        {people.map((id) => {
          const cards = result.hands[id] || [];
          const points = worth(id);
          return (
            <li key={id} data-win={result.winners.includes(id) || undefined}>
              <span className={styles.resultName}>{teams && crowd ? `${TEAM_ICONS[teams[id]]} ` : ''}{id === me ? 'Bạn' : players[id]?.name || 'Người chơi'}</span>
              <span className={styles.resultCards}>
                {view.out[id] ? <small>Bị loại vì {view.limit || 25} lá</small> : cards.length === 0 ? <small>Hết bài 🎉</small> : crowd ? <small>còn {cards.length} lá</small> : cards.slice(0, 16).map((c) => (
                  <span key={c} className={styles.miniCard}><UnoFace card={cardOf(view.mode, c)} /></span>
                ))}
              </span>
              <span className={`${styles.resultPoints} tabular-nums`}>{settings.target > 0 && !teams ? `${scores[id]}đ` : points > 0 ? `${points}` : ''}</span>
            </li>
          );
        })}
      </ul>
      {settings.target > 0 && teams && (
        <span className={styles.resultNote}>
          {sides.length > 2 ? sides.map((t) => `${TEAM_LABELS[t]} ${scores[t]}đ`).join(' • ') : `${TEAM_LABELS.A} ${scores.A}đ – ${scores.B}đ ${TEAM_LABELS.B}`}
        </span>
      )}
      {view.phase === 'hand_over' && (
        <span className={styles.resultNote}>Đích {settings.target}đ • Ván sau trong <Countdown until={until} /> giây</span>
      )}
    </div>
  );
}
