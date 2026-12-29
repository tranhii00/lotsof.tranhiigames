import { useState } from 'react';
import { useAccount } from '../utils/account';
import { openQuestions, useFriends } from '../utils/friends';
import FriendsSheet from './FriendsSheet';
import styles from './FriendsSheet.module.css';

/** Opens friends and dates. Only for people who are signed in. planning: straight to a new date. */
export default function FriendsButton({ className, planning = false }) {
  const { status, user } = useAccount();
  const friends = useFriends();
  const [open, setOpen] = useState(false);
  if (status !== 'in') return null;
  const waiting = planning ? 0 : openQuestions(friends, user.pub);
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        <span aria-hidden="true">{planning ? '📅' : '👋'}</span> {planning ? 'Hẹn ván sau' : 'Bạn bè'}
        {waiting > 0 && (
          <span className={`${styles.badge} tabular-nums`} aria-label={`${waiting} việc chờ bạn trả lời`}>
            {waiting}
          </span>
        )}
      </button>
      {open && <FriendsSheet planning={planning} onClose={() => setOpen(false)} />}
    </>
  );
}
