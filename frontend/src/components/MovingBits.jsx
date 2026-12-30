import { goalTexts } from '../../shared/movingGoals.js';
import { BOSS_NAME } from '../utils/movingBoss';
import styles from './MovingBits.module.css';

/** Sếp Tám Thùng: a yellow helmet and a lot of moustache. */
export function BossFace({ size = 32 }) {
  return (
    <svg className={styles.face} viewBox="0 0 40 40" width={size} height={size} aria-hidden="true">
      <circle cx="20" cy="20" r="20" fill="#2fa7a0" />
      <path d="M8 40c1-7 6-9 12-9s11 2 12 9z" fill="#e2574c" />
      <ellipse cx="20" cy="22" rx="11" ry="11.5" fill="#f3c79a" />
      <circle cx="8.8" cy="22" r="2.4" fill="#e8b382" />
      <circle cx="31.2" cy="22" r="2.4" fill="#e8b382" />
      <path d="M8 17a12 11 0 0 1 24 0z" fill="#ffd23f" />
      <path d="M17.6 6.4h4.8V17h-4.8z" fill="#f0b429" />
      <rect x="5.6" y="15.8" width="28.8" height="3" rx="1.5" fill="#f0b429" />
      <path d="M13 20.6l5 .9M27 20.6l-5 .9" stroke="#3a2408" strokeWidth="1.5" strokeLinecap="round" />
      <circle cx="16" cy="23.4" r="1.4" fill="#2b2f3a" />
      <circle cx="24" cy="23.4" r="1.4" fill="#2b2f3a" />
      <ellipse cx="20" cy="25.8" rx="2.4" ry="1.9" fill="#e59d74" />
      <path d="M20 27.2 C16.6 25.6 11.6 26.6 10 30.2 C13.2 31.1 17.6 31.1 20 29.2 C22.4 31.1 26.8 31.1 30 30.2 C28.4 26.6 23.4 25.6 20 27.2 Z" fill="#3a2408" />
    </svg>
  );
}

export function BossSays({ text, className = '' }) {
  if (!text) return null;
  return (
    <span className={`${styles.says} ${className}`}>
      <BossFace size={30} />
      <span>
        <span className={styles.name}>{BOSS_NAME}: </span>
        {text}
      </span>
    </span>
  );
}

/** The two secret goals of a house. done: one truthy value for each that is reached. */
export function SecretGoals({ house, done = [], className = '' }) {
  return (
    <ul className={`${styles.goals} ${className}`} aria-label="Nhiệm vụ mật">
      {goalTexts(house).map((text, i) => (
        <li key={text} data-on={Boolean(done[i])}>
          <span role="img" aria-label={done[i] ? 'Đã đạt' : 'Chưa đạt'}>
            {done[i] ? '✓' : '○'}
          </span>{' '}
          {text}
        </li>
      ))}
    </ul>
  );
}
