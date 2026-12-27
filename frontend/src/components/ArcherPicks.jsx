import { useEffect, useRef } from 'react';
import { ARROWS, STANCES, arrowIndex } from '../../shared/archerData.js';
import { BONES, poseOf } from '../../shared/archerRules.js';
import { U, drawPerch, drawPuppet, px, py } from '../canvas/archerArt';
import styles from './ArcherPicks.module.css';

const W = 230;
const H = 176;

/** A puppet that holds the chosen stance and draws its bow now and then. */
function Preview({ avatar, color, stance, special }) {
  const ref = useRef(null);
  const latest = useRef({});
  latest.current = { avatar, color, stance, special };
  useEffect(() => {
    const canvas = ref.current;
    const g = canvas.getContext('2d');
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    let points = null;
    let raf = 0;
    const frame = (now) => {
      raf = requestAnimationFrame(frame);
      const time = now / 1000;
      const o = latest.current;
      const beat = still ? 0.5 : (time % 2.4) / 2.4;
      const pull = beat < 0.15 ? 0 : beat < 0.55 ? (beat - 0.15) / 0.4 : beat < 0.85 ? 1 : 0;
      const aim = 0.32 + Math.sin(time * 0.9) * (still ? 0 : 0.16);
      const goal = poseOf({ stance: o.stance, aim, pull, time }, 0, 0);
      // Slides from one stance into the next
      points = points ? points.map((v, i) => v + (goal[i] - v) * 0.22) : goal;
      g.setTransform(dpr * 1.5, 0, 0, dpr * 1.5, 0, 0);
      g.clearRect(0, 0, W, H);
      g.save();
      g.translate(W / 3 - px(0) + (o.stance === 5 ? 18 : -4), H / 1.5 - 14 - py(0));
      drawPerch(g, { kind: 'plank' }, { x: 0, y: 0, a: 0 }, 1.25, 0.24, time);
      const view = { p: points, aim, pull, stance: o.stance, state: 'up', frozen: 0, armed: true };
      drawPuppet(g, view, { id: 'me', avatar: o.avatar, size: 1, special: arrowIndex(o.special) }, o.color, { time, blink: time % 3.6 < 0.12, bones: BONES });
      g.restore();
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);
  return <canvas ref={ref} className={styles.preview} style={{ width: W, height: H }} aria-hidden="true" data-unit={U} />;
}

/** Stance to start with and the special arrow, for my own puppet. */
export default function ArcherPicks({ avatar, color, stance = 0, special = 'phao', onPick }) {
  const pose = STANCES[stance] || STANCES[0];
  const arrow = ARROWS[arrowIndex(special)];
  return (
    <div className={styles.box}>
      <Preview avatar={avatar} color={color} stance={stance} special={special} />
      <div className={styles.lists}>
        <div className={styles.group}>
          <h3>Thế đứng lúc vào trận</h3>
          <div className={styles.options} role="radiogroup" aria-label="Thế đứng">
            {STANCES.map((s, i) => (
              <button key={s.id} type="button" role="radio" aria-checked={i === stance} aria-label={s.name} title={s.name} className={`${styles.option} ${i === stance ? styles.on : ''}`} onClick={() => onPick({ stance: i })}>
                {s.icon}
              </button>
            ))}
          </div>
          <p>
            <strong>{pose.name}.</strong> {pose.hint}
          </p>
        </div>
        <div className={styles.group}>
          <h3>Tên đặc biệt khi đầy nộ</h3>
          <div className={styles.options} role="radiogroup" aria-label="Tên đặc biệt">
            {ARROWS.slice(1).map((a) => (
              <button key={a.id} type="button" role="radio" aria-checked={a.id === special} aria-label={a.name} title={a.name} className={`${styles.option} ${a.id === special ? styles.on : ''}`} onClick={() => onPick({ special: a.id })}>
                {a.icon}
              </button>
            ))}
          </div>
          <p>
            <strong>{arrow.name}.</strong> {arrow.hint}
          </p>
        </div>
      </div>
    </div>
  );
}
