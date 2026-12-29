import { AVATARS } from '../constants';
import Critter from './Critter';

/** The twelve characters. Tab stops once at them, the arrows walk through. */
export default function AvatarPicker({ value, onChange, labelledBy, className, itemClass, enterSubmits }) {
  const walk = (e) => {
    // The character under the finger is chosen already, so Enter saves the form. Not at the front door, where it would open a room
    if (e.key === 'Enter' && enterSubmits) {
      e.preventDefault();
      e.currentTarget.closest('form').requestSubmit();
      return;
    }
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const next = (AVATARS.findIndex((a) => a.id === value.id) + step + AVATARS.length) % AVATARS.length;
    onChange(AVATARS[next]);
    e.currentTarget.children[next].focus();
  };
  return (
    <div className={className} role="radiogroup" aria-labelledby={labelledBy} onKeyDown={walk}>
      {AVATARS.map((av) => (
        <button key={av.id} type="button" role="radio" aria-checked={value.id === av.id} tabIndex={value.id === av.id ? 0 : -1} aria-label={av.name} className={itemClass} onClick={() => onChange(av)}>
          <Critter kind={av.id} color={av.color} size={36} head />
        </button>
      ))}
    </div>
  );
}
