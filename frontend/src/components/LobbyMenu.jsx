import { useState } from 'react';
import { sanitizeAvatar } from '../constants';
import { useAccount } from '../utils/account';
import { openQuestions, useFriends } from '../utils/friends';
import AccountSheet from './AccountSheet';
import Critter from './Critter';
import FriendsSheet from './FriendsSheet';
import styles from './LobbyMenu.module.css';

function friendsLine({ on, friends }) {
  const online = friends.filter((f) => f.on).length;
  if (online > 0) return `${online} đang online`;
  return on && friends.length > 0 ? 'Chưa ai online' : 'Hẹn kèo';
}

/** The top of the game menu for people who are signed in: my own page, and my friends with the dates to play. */
export default function LobbyMenu() {
  const { status, user } = useAccount();
  const friends = useFriends();
  const [open, setOpen] = useState('');
  if (status !== 'in') return null;
  const me = sanitizeAvatar({ id: user.avatar });
  const waiting = openQuestions(friends, user.pub);
  const close = () => setOpen('');

  return (
    <nav className={styles.menu} aria-label="Hồ sơ và bạn bè">
      <button type="button" className={styles.item} aria-haspopup="dialog" onClick={() => setOpen('me')}>
        <span className={styles.picture}>
          <Critter kind={me.id} color={me.color} size={34} head />
        </span>
        <span className={styles.text}>
          <strong>Hồ sơ</strong>
          <span>{user.name || me.name}</span>
        </span>
      </button>
      <button type="button" className={styles.item} aria-haspopup="dialog" onClick={() => setOpen('friends')}>
        <span className={styles.picture} aria-hidden="true">
          👋
        </span>
        <span className={styles.text}>
          <strong>Bạn bè</strong>
          <span>{friendsLine(friends)}</span>
        </span>
        {waiting > 0 && (
          <span className={`${styles.badge} tabular-nums`} aria-label={`${waiting} việc chờ bạn trả lời`}>
            {waiting}
          </span>
        )}
      </button>
      {open === 'me' && <AccountSheet onClose={close} />}
      {open === 'friends' && <FriendsSheet onClose={close} />}
    </nav>
  );
}
