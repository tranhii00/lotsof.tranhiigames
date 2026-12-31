import { useEffect, useState } from 'react';
import { GAME_CATEGORIES, GAME_META, sanitizeAvatar } from '../constants';
import { useAccount } from '../utils/account';
import { extractRoomCode, isAdminCode } from '../utils/invite';
import AccountSheet from './AccountSheet';
import AdminSheet from './AdminSheet';
import AudioControl from './AudioControl';
import Critter from './Critter';
import { GameCard, SoloSection, summarizeSettings } from './GameLibrary';
import OnlineFriends from './OnlineFriends';
import RecentRooms from './RecentRooms';
import games from './RoomScreen.module.css';
import styles from './HomeScreen.module.css';

/**
 * The lobby of everybody with an account: my page, a room of my own, friends who are online, and all the games. No room is
 * opened before I ask for one.
 */
export default function HomeScreen({ myName, myAvatar, settings, pendingAction, joinError, offline, inviteRoomId, soloProblem, onCreateRoom, onJoinRoom, onClearError, onDismissInvite, onSelectGame, onPlaySolo }) {
  const { status, user } = useAccount();
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState(() => inviteRoomId || ''); // The room of a link that did not let me in: ready to try again
  const [codeError, setCodeError] = useState('');
  const [admin, setAdmin] = useState(false);
  const busy = Boolean(pendingAction);
  const me = sanitizeAvatar(myAvatar);
  const name = myName || user?.name || me.name;
  const errorText = codeError || joinError;

  useEffect(() => {
    if (inviteRoomId) onDismissInvite();
  }, [inviteRoomId, onDismissInvite]);

  const forgetError = () => {
    setCodeError('');
    if (joinError) onClearError();
  };
  const join = (raw) => {
    if (busy) return;
    const rid = extractRoomCode(raw);
    if (isAdminCode(rid)) {
      forgetError();
      setCode('');
      setAdmin(true);
      return;
    }
    if (rid.length !== 6) {
      setCodeError('Mã phòng gồm đúng 6 ký tự, ví dụ AB12CD.');
      return;
    }
    forgetError();
    onJoinRoom(rid);
  };

  const face = (
    <>
      <span className={styles.face}>
        <Critter kind={me.id} color={me.color} size={44} head />
      </span>
      <span className={styles.who}>
        <strong>{name}</strong>
        <span>{status === 'in' ? 'Hồ sơ, đổi tên và nhân vật' : 'Chưa nối được tài khoản'}</span>
      </span>
    </>
  );

  return (
    <div className={styles.screen}>
      <header className={styles.bar}>
        {status === 'in' ? (
          <button type="button" className={styles.me} aria-haspopup="dialog" onClick={() => setOpen(true)}>
            {face}
          </button>
        ) : (
          <div className={styles.me}>{face}</div>
        )}
        <AudioControl compact />
      </header>

      <main className={styles.lobby}>
        <h1 className={styles.srOnly}>Sảnh Đấu Trường Mini</h1>

        <section className={styles.start} aria-label="Vào phòng">
          <button type="button" className={styles.create} disabled={busy} onClick={onCreateRoom}>
            {pendingAction === 'create' ? 'Đang mở phòng...' : 'Tạo phòng'}
          </button>
          <form
            className={styles.join}
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              join(code);
            }}
          >
            <input
              id="room-code-input"
              type="text"
              aria-label="Mã phòng của bạn bè"
              className="tabular-nums"
              value={code}
              onChange={(e) => {
                setCode(extractRoomCode(e.target.value));
                forgetError();
              }}
              onPaste={(e) => {
                e.preventDefault();
                setCode(extractRoomCode(e.clipboardData.getData('text')));
                forgetError();
              }}
              placeholder="Mã phòng"
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
            />
            <button type="submit" disabled={busy}>
              {pendingAction === 'join' ? 'Đang vào...' : 'Vào phòng'}
            </button>
          </form>
          {errorText && (
            <p className={styles.error} role="alert">
              {errorText}
            </p>
          )}
        </section>

        <div className={styles.side}>
          <OnlineFriends busy={busy} />
          <RecentRooms busy={busy} onJoin={join} />
        </div>

        <div className={styles.games}>
          <SoloSection text="Vào chơi liền, không cần mở phòng." problem={soloProblem} onPlay={onPlaySolo} />

          <section className={games.section} aria-labelledby="games-heading">
            <div className={games.sectionHead}>
              <h2 id="games-heading">Chơi với bạn bè</h2>
              <p>{offline ? 'Có mạng lại là chọn được.' : 'Chọn game là phòng mở ra với game đó, gửi link cho bạn là vào chơi chung.'}</p>
            </div>
            <div className={games.categories}>
              {GAME_CATEGORIES.map((cat) => (
                <div key={cat.id} className={`${games.category} ${games[`accent_${cat.accent}`]}`} style={{ '--n': Math.min(4, cat.games.length) }}>
                  <h3>{cat.title}</h3>
                  <div className={games.grid}>
                    {cat.games.map((gt) => {
                      const meta = GAME_META[gt];
                      return (
                        <GameCard
                          key={gt}
                          cover={gt}
                          accent={meta.accent}
                          title={meta.title}
                          text={meta.tagline}
                          chip={summarizeSettings(gt, settings?.[gt])}
                          people={meta.maxPlayers > 2 ? `2–${meta.maxPlayers} người` : '2 người'}
                          locked={offline ? 'Cần có mạng' : ''}
                          onClick={() => !busy && onSelectGame(gt)}
                        />
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      </main>

      {admin && <AdminSheet onClose={() => setAdmin(false)} />}
      {open && status === 'in' && <AccountSheet onClose={() => setOpen(false)} />}
    </div>
  );
}
