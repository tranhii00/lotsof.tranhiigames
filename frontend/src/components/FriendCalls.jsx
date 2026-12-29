import { useEffect, useRef } from 'react';
import { GAME_META, sanitizeAvatar } from '../constants';
import { useServerNow } from '../hooks/useServerNow';
import { useRoom } from '../state/RoomContext';
import { useAccount } from '../utils/account';
import { answerFriend, answerPlan, clearGoal, clearNote, dropInvite, meetForPlan, nextCall, putAway, tellPlanRoom, useFriends } from '../utils/friends';
import { planTime, planTitle } from '../utils/plans';
import { sfx } from '../utils/sfx';
import { noteBeside } from '../utils/soloNotes';
import accountStyles from './AccountSheet.module.css';
import Critter from './Critter';
import styles from './RoomCall.module.css';

const NOTE_MS = 5000;
const GOAL_MS = 20_000; // As long as the hub keeps the place of whoever opens the room

/** What to say, and what the button does. */
function wordsOf(call, now) {
  const who = call.from?.name || 'Bạn bè';
  if (call.kind === 'invite') return { who, text: call.plan ? 'đã mở phòng kèo' : `rủ bạn vào chơi${GAME_META[call.game] ? ` ${GAME_META[call.game].title}` : ''}`, yes: 'Vào phòng' };
  if (call.kind === 'friend') return { who, text: 'muốn kết bạn', yes: 'Đồng ý' };
  const { plan } = call;
  if (call.kind === 'plan') return { who: plan.who.find((w) => w.pub === plan.by)?.name || 'Bạn bè', text: `lên kèo ${planTitle(plan)}, ${planTime(plan.at, now)}`, yes: 'Đi' };
  const minutes = Math.ceil((plan.at - now) / 60_000);
  return { who: `Kèo ${planTitle(plan)}`, text: call.kind === 'now' ? 'tới giờ rồi!' : `còn ${minutes} phút nữa`, yes: 'Vào phòng' };
}

/**
 * Friends calling: an invite, a date that is due, somebody who wants to be friends. One small note at the top, never a
 * window, and nothing at all during a match or while a room is opening (`quiet`). Also brings me into the room of a date.
 */
export default function FriendCalls({ quiet, inMatch, solo, onExitSolo, name, avatar }) {
  const playingSolo = Boolean(solo);
  const friends = useFriends();
  const { goal, note } = friends;
  const { user } = useAccount();
  const { roomId, isHost, actions } = useRoom();
  const now = useServerNow();
  const call = quiet ? null : nextCall(friends, { now, room: roomId, me: user?.pub });
  const key = call?.key;

  useEffect(() => {
    if (key) sfx.playChat();
  }, [key]);

  useEffect(() => {
    if (!note) return undefined;
    const timer = setTimeout(clearNote, NOTE_MS);
    return () => clearTimeout(timer);
  }, [note]);

  const goTo = (room) => {
    if (playingSolo) onExitSolo();
    if (room !== roomId) actions.switchRoom(room);
  };

  // To the room of a date. When nobody has opened it yet, the room where I am the host becomes it, or else a new one
  const opening = useRef(null);
  const goToRef = useRef(goTo);
  goToRef.current = goTo;
  const { createRoom, leaveRoom } = actions;
  useEffect(() => {
    if (!goal) return undefined;
    if (inMatch) {
      clearGoal(); // It has begun meanwhile, and leaving would lose it
      return undefined;
    }
    if (goal.room) {
      clearGoal();
      goToRef.current(goal.room);
      return undefined;
    }
    if (roomId && isHost) {
      tellPlanRoom(goal.id, roomId);
      clearGoal();
      if (playingSolo) onExitSolo();
      return undefined;
    }
    if (opening.current !== goal) {
      opening.current = goal;
      if (playingSolo) onExitSolo();
      if (roomId) leaveRoom();
      createRoom(name, avatar);
    }
    const timer = setTimeout(clearGoal, GOAL_MS);
    return () => clearTimeout(timer);
  }, [goal, inMatch, roomId, isHost, playingSolo, onExitSolo, leaveRoom, createRoom, name, avatar]);

  const yes = () => {
    if (call.kind === 'invite') {
      if (call.plan) putAway(`soon:${call.plan}`, `now:${call.plan}`);
      dropInvite(call.room);
      goTo(call.room);
    } else if (call.kind === 'friend') answerFriend(call.from.pub, true);
    else if (call.kind === 'plan') answerPlan(call.plan.id, true);
    else if (meetForPlan(call.plan.id)) putAway(key);
  };
  const later = () => {
    if (call.kind === 'invite') {
      if (call.plan) putAway(`soon:${call.plan}`, `now:${call.plan}`);
      dropInvite(call.room);
    } else putAway(key);
  };

  const words = call && wordsOf(call, now);
  const face = call?.from || call?.plan?.who.find((w) => w.pub === call.plan.by);
  // While I play alone the news about my room has the first place at the top
  const place = playingSolo ? `${styles.solo} ${styles.below} ${noteBeside(solo) ? styles.beside : ''}` : '';

  return (
    <>
      {call && (
        <aside className={`${styles.call} ${place}`} role="status" data-ui data-beside={(playingSolo && noteBeside(solo)) || undefined}>
          <Critter kind={sanitizeAvatar({ id: face?.avatar }).id} color="#6b46c9" size={34} head className={styles.face} />
          <p className={styles.text}>
            <strong>{words.who}</strong> {words.text}
          </p>
          <div className={styles.buttons}>
            <button type="button" className={styles.join} onClick={yes}>
              {words.yes}
            </button>
            <button type="button" className={styles.later} onClick={later}>
              Để sau
            </button>
          </div>
        </aside>
      )}
      {note && !quiet && (
        <p className={accountStyles.toast} role="status">
          {note.text}
        </p>
      )}
    </>
  );
}
