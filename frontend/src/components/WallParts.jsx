import { PLAYER_COLORS, TEAM_COLORS, TEAM_LABELS, sanitizeAvatar } from '../constants';
import { FAR } from '../../shared/wallRules.js';
import { ClockRing, TalkBubble } from './TableTalk';
import styles from './WallTable.module.css';

export const colorOf = (player) => PLAYER_COLORS[(player?.slotIndex ?? 0) % PLAYER_COLORS.length];

const Svg = ({ children, size = 20 }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
);
export const FenceIcon = ({ size }) => <Svg size={size}><path d="M5 20V6l2-2 2 2v14M10.500 20V6l2-2 2 2v14M16 20V6l2-2 2 2v14M2.500 10h19M2.500 16h19" /></Svg>;
export const HammerIcon = ({ size }) => <Svg size={size}><path d="M13 9 4.500 17.500a2.100 2.100 0 0 0 3 3L16 12M10.500 5.500 14 3l7 7-2.500 3.500z" /></Svg>;
const FlagIcon = ({ size }) => <Svg size={size}><path d="M6 21V4M6 5h12l-3 4 3 4H6" /></Svg>;
export const TurnIcon = ({ size }) => <Svg size={size}><path d="M20 12a8 8 0 1 1-2.600-5.900M20.500 3v4.500H16" /></Svg>;
export const CheckIcon = ({ size }) => <Svg size={size}><path d="m4.500 12.500 5 5 10-11" /></Svg>;
export const CrossIcon = ({ size }) => <Svg size={size}><path d="m6 6 12 12M18 6 6 18" /></Svg>;
const TopIcon = () => <Svg><rect x="4.500" y="4.500" width="15" height="15" rx="1.500" /><path d="M9.500 4.500v15M14.500 4.500v15M4.500 9.500h15M4.500 14.500h15" /></Svg>;
const TiltIcon = () => <Svg><path d="M7.500 6h9l5 12h-19zM5 12h14M12 6v12" /></Svg>;

export const ViewButton = ({ top, onClick }) => (
  <button type="button" className={styles.round} onClick={onClick} aria-label={top ? 'Nhìn nghiêng' : 'Nhìn từ trên xuống'} title={top ? 'Nhìn nghiêng (phím V)' : 'Nhìn từ trên xuống (phím V)'}>
    {top ? <TiltIcon /> : <TopIcon />}
  </button>
);

/** Who sits there, how many fences and steps are left. next: steps after the fence being tried out. */
export function PlayerPanel({ id, view, player, isMe, steps, next, clock, away, said, below, tick, showHammer }) {
  const av = sanitizeAvatar(player?.avatar);
  const on = view.turn === id && view.phase === 'play';
  const gone = view.quit[id];
  const won = view.winners?.includes(id);
  return (
    <div className={styles.panel} data-turn={on || undefined} data-gone={Boolean(gone) || undefined} style={{ '--seat': colorOf(player) }}>
      <TalkBubble said={said} below={below} />
      <span className={styles.ring}>
        {on && clock.deadline > 0 && <ClockRing deadline={clock.deadline} turnMs={clock.turnMs} tick={tick} />}
        <span className={styles.face} style={{ background: av.color }} aria-hidden="true">{av.emoji}</span>
      </span>
      <span className={styles.about}>
        <span className={styles.name} style={view.teams ? { color: TEAM_COLORS[view.teams[id]] } : undefined}>
          {isMe ? 'Bạn' : player?.name || 'Người chơi'}{away ? ' ⏳' : ''}
        </span>
        <span className={`${styles.state} tabular-nums`}>
          {gone ? <em>{view.teams ? `${TEAM_LABELS[view.teams[id]]}, đã rời` : 'Đã rời ván'}</em> : won ? <em>Thắng!</em> : (
            <>
              <span className={styles.stock} title={`Còn ${view.left[id]} hàng rào`} data-none={view.left[id] === 0 || undefined}><FenceIcon size={14} />{view.left[id]}</span>
              {showHammer && view.hammers[id] > 0 && <span className={styles.stock} title="Còn 1 búa"><HammerIcon size={13} /></span>}
              {steps !== null && (
                <span className={styles.steps} data-close={steps <= 2 || undefined} title={`Còn ${steps} bước tới đích`}>
                  <FlagIcon size={13} />{steps}{next !== undefined && next !== steps ? <b data-up={next > steps || undefined}>→{next >= FAR ? '∞' : next}</b> : null}<i> bước</i>
                </span>
              )}
            </>
          )}
        </span>
      </span>
    </div>
  );
}

/** Watching the match again, move by move. */
export function Replay({ at, end, playing, onGo, onPlay }) {
  return (
    <div className={styles.replay} role="group" aria-label="Xem lại ván">
      <button type="button" onClick={() => onGo(at - 1)} disabled={at <= 0} aria-label="Lùi một nước">◀</button>
      <button type="button" className={styles.play} onClick={onPlay} aria-label={playing ? 'Dừng' : 'Chiếu lại'}>{playing ? '❚❚' : '▶'}</button>
      <button type="button" onClick={() => onGo(at + 1)} disabled={at >= end} aria-label="Tới một nước">▶</button>
      <input type="range" min="0" max={end} value={at} onChange={(e) => onGo(Number(e.target.value))} aria-label="Nước đi" />
      <span className="tabular-nums">{at}/{end}</span>
    </div>
  );
}
