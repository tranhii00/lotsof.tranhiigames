import { useEffect, useRef } from 'react';
import { ANIMAL_NAMES, ELEPHANT, LION, RAT, TIGER } from '../../shared/jungleRules.js';
import { animalIcon } from '../canvas/jungleAnimals';
import styles from './JungleRules.module.css';

const LINES = [
  ['Đi 1 ô', 'Ngang hoặc dọc, không đi chéo. Mỗi lượt đi một con.'],
  ['Ăn quân', 'Ăn con bằng hoặc nhỏ hơn mình. Riêng Chuột ăn được Voi, còn Voi không ăn được Chuột.'],
  ['Sông', 'Chỉ Chuột bơi được. Sư Tử và Hổ nhảy thẳng qua sông, trừ khi có Chuột đang bơi chặn đường. Con dưới nước và con trên bờ không ăn nhau.'],
  ['Bẫy', 'Đứng trong bẫy cạnh hang đối thủ thì mất hết sức, con gì cũng ăn được.'],
  ['Hang', 'Đưa một con vào hang đối thủ là thắng ngay. Không được vào hang của mình.'],
  ['Lặp nước', 'Không được đưa bàn cờ về cùng một thế lần thứ 3. Sau 80 nước không ai ăn ai thì tính điểm thú đã ăn.'],
];

/** The rules on one sheet. role="dialog" also keeps the keys away from the board. */
export default function JungleRules({ look = 0, onClose }) {
  const closeRef = useRef(null);
  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className={styles.back} onClick={onClose}>
      <div className={styles.sheet} role="dialog" aria-modal="true" aria-label="Luật Cờ Thú" onClick={(e) => e.stopPropagation()}>
        <header>
          <h2>Luật Cờ Thú</h2>
          <button ref={closeRef} type="button" onClick={onClose} aria-label="Đóng">×</button>
        </header>
        <ol className={styles.order}>
          {[ELEPHANT, LION, TIGER, 5, 4, 3, 2, RAT].map((rank) => (
            <li key={rank}>
              <img src={animalIcon(rank, look)} alt="" />
              <span>{ANIMAL_NAMES[rank]}</span>
              <b className="tabular-nums">{rank}</b>
            </li>
          ))}
        </ol>
        <dl>
          {LINES.map(([word, text]) => (
            <div key={word}>
              <dt>{word}</dt>
              <dd>{text}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}
