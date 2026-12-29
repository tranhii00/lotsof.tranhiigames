import { useAccount } from '../utils/account';
import { answerFriend, askFriend, takeBackAsk, useFriends } from '../utils/friends';

/** What is between me and somebody in this room: me | guest | theyGuest | off | friends | asksMe | sent | none */
export function useBond() {
  const { status, user } = useAccount();
  const { on, friends, asks, sent } = useFriends();
  return (acc) => {
    if (status !== 'in') return status === 'guest' ? 'guest' : 'off';
    if (!acc) return 'theyGuest';
    if (acc === user.pub) return 'me';
    if (!on) return 'off';
    if (friends.some((f) => f.pub === acc)) return 'friends';
    if (asks.some((p) => p.pub === acc)) return 'asksMe';
    return sent.includes(acc) ? 'sent' : 'none';
  };
}

const WHY_NOT = {
  guest: 'Đăng nhập Google ở trang đầu là kết bạn được.',
  theyGuest: 'Người này chưa đăng nhập nên chưa kết bạn được.',
  off: 'Đang nối tới danh sách bạn bè...',
  friends: 'Hai bạn là bạn bè ✓',
};

/** Everybody may befriend everybody, host or not. explain: with a line where there is nothing to press. */
export default function FriendButton({ acc, explain = false, className, yesClass, noteClass }) {
  const bond = useBond()(acc);
  if (WHY_NOT[bond]) return explain ? <p className={noteClass}>{WHY_NOT[bond]}</p> : null;
  if (bond === 'me') return null;
  if (bond === 'asksMe') {
    return (
      <>
        <button type="button" className={`${className} ${yesClass}`} onClick={() => answerFriend(acc, true)}>
          Đồng ý kết bạn
        </button>
        {explain && (
          <button type="button" className={className} onClick={() => answerFriend(acc, false)}>
            Không
          </button>
        )}
      </>
    );
  }
  if (bond === 'sent') {
    return (
      <button type="button" className={className} onClick={() => takeBackAsk(acc)}>
        Đã gửi, bấm để rút lại
      </button>
    );
  }
  return (
    <button type="button" className={`${className} ${explain ? yesClass : ''}`} onClick={() => askFriend(acc)}>
      Kết bạn
    </button>
  );
}
