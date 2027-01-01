import { useMemo, useRef } from 'react';
import { PLAYER_COLORS, TEAM_COLORS, TEAM_LABELS, sanitizeAvatar } from '../constants';
import { GROUP_LABELS, INNINGS_PER_POINT, POOL_MODE_INFO, SUITS, groupOf, legalTargets, rankLabel, teamGroup } from '../../shared/poolRules.js';
import { tellApart } from '../utils/names';
import { CAROM_COLORS, ballColor, isStriped } from '../utils/poolLook';
import styles from './PoolScreen.module.css';

export function BallIcon({ id, off = false, hot = false }) {
  return (
    <span
      className={`${styles.ball} ${isStriped(id) ? styles.ballStripe : ''} ${off ? styles.ballOff : ''} ${hot ? styles.ballHot : ''}`}
      style={{ '--ball': ballColor(id) }}
      aria-label={`Bi ${id}`}
    >
      <span className={styles.ballNum}>{id}</span>
    </span>
  );
}

function Member({ id, player, name, view, me, ringRef, away }) {
  const av = sanitizeAvatar(player?.avatar);
  const on = view.turn === id && !view.winners;
  return (
    <span className={`${styles.member} ${view.quit?.[id] ? styles.memberOut : ''}`} data-turn={on || undefined}>
      <span
        ref={on ? ringRef : undefined}
        className={styles.ring}
        style={{ '--ring': view.teams ? TEAM_COLORS[view.teams[id]] : PLAYER_COLORS[(player?.slotIndex ?? 0) % PLAYER_COLORS.length] }}
      >
        <span className={styles.face} style={{ background: av.color }} aria-hidden="true">
          {av.emoji}
        </span>
      </span>
      <span className={styles.name}>{id === me ? 'Bạn' : name || 'Người chơi'}{away ? ' ⏳' : ''}</span>
    </span>
  );
}

function SideInfo({ view, side }) {
  const { mode, settings } = view;
  if (mode === 'eight') {
    const group = teamGroup(view, side.key);
    if (!group) return <span className={styles.note}>Chưa chia bi</span>;
    const ids = group === 'solid' ? [1, 2, 3, 4, 5, 6, 7] : [9, 10, 11, 12, 13, 14, 15];
    const left = new Set(view.balls.map((b) => b.id));
    const done = ids.every((id) => !left.has(id));
    return (
      <span className={styles.balls} title={`Đánh ${GROUP_LABELS[group]}`}>
        {ids.map((id) => (
          <BallIcon key={id} id={id} off={!left.has(id)} />
        ))}
        <BallIcon id={8} off={!done} hot={done} />
      </span>
    );
  }
  if (mode === 'cards') {
    const n = view.counts?.[side.key] ?? 0;
    return (
      <span className={styles.backs} title={`Còn ${n} lá`}>
        {Array.from({ length: Math.min(n, 9) }, (_, i) => (
          <span key={i} className={styles.back} />
        ))}
        <strong className="tabular-nums">{n} lá</strong>
      </span>
    );
  }
  if (mode === 'carom') {
    const inning = view.innings?.[side.key] || 0;
    return (
      <span className={styles.note}>
        <span className={styles.lead}>Lượt cơ </span>
        {inning}/{settings.points * INNINGS_PER_POINT}
        {view.best?.[side.key] > 1 && <span className={styles.best}> • liền {view.best[side.key]}</span>}
      </span>
    );
  }
  return null;
}

/** Player plates with the turn clock around the avatar. */
export function PoolHud({ view, players, me, ringRef, awayIds }) {
  const sides = view.teams
    ? ['A', 'B'].map((team) => ({ key: team, ids: view.order.filter((id) => view.teams[id] === team) }))
    : view.order.map((id) => ({ key: id, ids: [id] }));
  const target = view.mode === 'carom' ? view.settings.points : view.settings.racks;
  const showScore = target > 1;
  const pair = sides.length === 2;
  const labels = useMemo(
    () => tellApart(view.order.filter((id) => id !== me).map((id) => ({ id, name: players[id]?.name }))),
    [view.order, players, me]
  );

  return (
    <div className={`${styles.hud} ${pair ? styles.hudPair : styles.hudMany}`}>
      {sides.map((side, i) => (
        <div
          key={side.key}
          className={`${styles.plate} ${pair && i === 1 ? styles.plateRight : ''}`}
          data-turn={side.ids.includes(view.turn) || undefined}
          aria-label={view.teams ? TEAM_LABELS[side.key] : undefined}
        >
          <div className={styles.members}>
            {side.ids.map((id) => (
              <Member key={id} id={id} player={players[id]} name={labels[id]} view={view} me={me} ringRef={ringRef} away={awayIds.includes(id)} />
            ))}
          </div>
          <div className={styles.info}>
            <SideInfo view={view} side={side} />
          </div>
          {showScore && (
            <strong key={view.scores[side.key]} className={`${styles.score} tabular-nums`}>
              {view.scores[side.key]}
              {pair && <small className={styles.goalSmall}>/{target}</small>}
            </strong>
          )}
        </div>
      ))}
      {pair && (
        <div className={styles.middle}>
          <span className={styles.modeName}>
            {POOL_MODE_INFO[view.mode].icon} <span className={styles.modeText}>{POOL_MODE_INFO[view.mode].name}</span>
          </span>
          <span className={styles.goal}>
            {view.mode === 'carom' ? `Đích ${target}đ` : target > 1 ? `Thắng ${target} ván` : '1 ván'}
          </span>
        </div>
      )}
    </div>
  );
}

/** My cards (card pool) or the order of the balls (9-ball). */
export function PoolTray({ view, me, results }) {
  if (view.mode === 'nine') {
    const left = new Set(view.balls.map((b) => b.id));
    const next = legalTargets(view, me)[0];
    return (
      <div className={styles.tray} aria-label="Thứ tự bi">
        {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((id) => (
          <BallIcon key={id} id={id} off={!left.has(id)} hot={id === next} />
        ))}
      </div>
    );
  }
  if (view.mode !== 'cards' || !me) return null;
  if (view.quit?.[me]) return <div className={styles.tray}><span className={styles.note}>Bạn đã rút khỏi trận — đang xem</span></div>;
  const hand = view.hand || [];
  return (
    <div className={styles.tray} aria-label="Bài của bạn">
      {hand.length === 0 && <span className={styles.note}>{results ? 'Bạn đã hết bài!' : 'Hết bài'}</span>}
      {hand.map((c) => (
        <span key={`${c.n}-${c.s}`} className={`${styles.card} ${c.s === 1 || c.s === 2 ? styles.cardRed : ''}`}>
          <strong>
            {rankLabel(c.n)}
            <small>{SUITS[c.s]}</small>
          </strong>
          <BallIcon id={c.n} />
        </span>
      ))}
    </div>
  );
}

/** Live cushion counter of the three-cushion game. */
export function CushionCount({ need, countRef, cueId }) {
  return (
    <div className={styles.cushions} style={{ '--ball': CAROM_COLORS[cueId] }} aria-hidden="true">
      <span className={styles.cushionBall} />
      <span ref={countRef} className="tabular-nums">0</span>
      <small>/ {need} băng</small>
    </div>
  );
}

const SPIN_VIEW = 0.74; // Drawn further out than it is, so a thumb can aim it

export function SpinPicker({ spin, color, onChange, onClose }) {
  const dragging = useRef(null); // The finger on the ball
  const drop = (e) => {
    if (dragging.current === e.pointerId) dragging.current = null;
  };
  const set = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    let s = ((e.clientX - rect.left) / rect.width - 0.5) * 2 / SPIN_VIEW;
    let t = (0.5 - (e.clientY - rect.top) / rect.height) * 2 / SPIN_VIEW;
    const len = Math.hypot(s, t);
    if (len > 1) {
      s /= len;
      t /= len;
    }
    if (len < 0.07) s = t = 0;
    onChange([s, t]);
  };
  const words = [];
  if (Math.abs(spin[1]) > 0.08) words.push(spin[1] > 0 ? 'Đẩy theo' : 'Kéo về');
  if (Math.abs(spin[0]) > 0.08) words.push(spin[0] > 0 ? 'xoáy phải' : 'xoáy trái');
  return (
    <div className={styles.spinPanel} onPointerDown={(e) => e.stopPropagation()}>
      <div
        className={styles.spinBall}
        style={{ '--ball': color }}
        role="slider"
        tabIndex={-1}
        aria-label="Điểm chạm trên bi cái"
        aria-valuetext={words.join(', ') || 'Giữa bi'}
        aria-valuenow={Math.round(spin[1] * 100)}
        onPointerDown={(e) => {
          if (dragging.current !== null) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          dragging.current = e.pointerId;
          set(e);
        }}
        onPointerMove={(e) => dragging.current === e.pointerId && set(e)}
        onPointerUp={drop}
        onPointerCancel={drop}
        onLostPointerCapture={drop}
      >
        <span className={styles.spinLimit} style={{ inset: `${(1 - SPIN_VIEW) * 50}%` }} />
        <span
          className={styles.spinDot}
          style={{ left: `${50 + spin[0] * SPIN_VIEW * 50}%`, top: `${50 - spin[1] * SPIN_VIEW * 50}%` }}
        />
      </div>
      <span className={styles.spinWords}>{words.join(' + ') || 'Đánh giữa bi'}</span>
      <div className={styles.spinBtns}>
        <button type="button" onClick={() => onChange([0, 0])}>Về giữa</button>
        <button type="button" className={styles.spinOk} onClick={onClose}>Xong</button>
      </div>
    </div>
  );
}
