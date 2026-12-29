import { useCallback, useEffect, useRef, useState } from 'react';
import { AVATARS, sanitizeAvatar } from '../constants';
import { extractRoomCode } from '../utils/invite';
import { bgm } from '../utils/bgm';
import { logout, needsName, useAccount, wasSignedIn } from '../utils/account';
import { doorUsed, introSeen, markDoorUsed, markIntroSeen, wantsLessMotion } from '../utils/introSeen';
import { loadProfile, saveProfile } from '../utils/profile';
import Critter from './Critter';
import DoorAccount from './DoorAccount';
import IntroStage from './IntroStage';
import RecentRooms from './RecentRooms';
import styles from './FrontDoor.module.css';

const ACCOUNT_WAIT_MS = 4000; // Longer than this nobody stands before a closed door

/**
 * The way in: who am I, then straight into a room of my own or a friend's. With an account the door opens by itself, except
 * for a new one: that is asked for a name and a character first, and for nothing else.
 */
export default function FrontDoor({ myName, myAvatar, inviteRoomId, justSignedIn, pendingAction, joinError, onCreateRoom, onJoinRoom, onClearError, onDismissInvite }) {
  const [name, setName] = useState(() => myName || '');
  const [avatar, setAvatar] = useState(() => sanitizeAvatar(myAvatar));
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState('');
  const [nameError, setNameError] = useState('');
  const [still] = useState(wantsLessMotion);
  // Somebody with an invite wants to get to their friends, not to watch a film. The others see it on their first visit, and
  // with an account on the way into the lobby. The address #intro shows it once more.
  const [film, setFilm] = useState(() => {
    if (still || inviteRoomId) return false;
    if (window.location.hash === '#intro') return true;
    return !justSignedIn && (!introSeen() || (wasSignedIn() && !doorUsed()));
  });
  const spaceRef = useRef(null);

  const busy = Boolean(pendingAction);
  const errorText = nameError || codeError || joinError;
  const endFilm = useCallback(() => {
    markIntroSeen(); // Only now: whoever lost the page halfway gets to see it again
    if (window.location.hash === '#intro') window.history.replaceState({}, '', window.location.pathname + window.location.search);
    setFilm(null);
  }, []);

  // Signed in: on into the lobby, or to the friend who sent the link
  const account = useAccount();
  const signedIn = account.status === 'in';
  const naming = needsName(account);
  const [expecting] = useState(() => justSignedIn || wasSignedIn());
  const [goingIn, setGoingIn] = useState(() => !doorUsed() && (film || expecting));
  const [wentIn, setWentIn] = useState(false);
  useEffect(() => {
    markDoorUsed();
  }, []);
  useEffect(() => {
    if (film || !goingIn) return undefined;
    if (!account.known && expecting) {
      const timer = setTimeout(() => setGoingIn(false), ACCOUNT_WAIT_MS);
      return () => clearTimeout(timer);
    }
    setGoingIn(false);
    if (signedIn && !naming) {
      setWentIn(true);
      const me = loadProfile(); // As the account knows me
      if (inviteRoomId) onJoinRoom(me.name, inviteRoomId, me.avatar);
      else onCreateRoom(me.name, me.avatar);
    }
    return undefined;
  }, [film, goingIn, expecting, account.known, signedIn, naming, inviteRoomId, onCreateRoom, onJoinRoom]);
  const passing = !film && (goingIn || (wentIn && busy));
  const closed = film || passing;

  /** Tab stops once at the characters, the arrows walk through them. */
  const walkAvatars = (e) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const next = (AVATARS.findIndex((a) => a.id === avatar.id) + step + AVATARS.length) % AVATARS.length;
    setAvatar(AVATARS[next]);
    e.currentTarget.children[next].focus();
  };
  // My account may bring a newer name a moment later. Whatever was typed or picked meanwhile stays.
  const given = useRef({ name, avatar: avatar.id });
  useEffect(() => {
    const old = given.current;
    const next = { name: myName || '', avatar: sanitizeAvatar(myAvatar) };
    given.current = { name: next.name, avatar: next.avatar.id };
    setName((now) => (now === old.name ? next.name : now));
    setAvatar((now) => (now.id === old.avatar ? next.avatar : now));
  }, [myName, myAvatar]);
  const nameRef = useRef(null);
  const pick = useCallback((id) => setAvatar(AVATARS.find((a) => a.id === id)), []);

  useEffect(() => {
    if (!film) return undefined;
    const onKey = (e) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || ['Shift', 'Control', 'Alt', 'Meta', 'Tab', 'Escape'].includes(e.key)) return;
      if (e.target.closest?.('button, input') && !e.target.closest('[data-film]')) return; // The sound switches
      e.preventDefault(); // Enter would also press the button
      endFilm();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [film, endFilm]);

  useEffect(() => {
    if (!film) return undefined;
    bgm.startFilm();
    return () => bgm.endFilm();
  }, [film]);

  // Enter goes in even before anything was touched, above all with an invite
  const formRef = useRef(null);
  useEffect(() => {
    if (closed) return undefined;
    const onKey = (e) => {
      if (e.key === 'Enter' && !e.repeat && document.activeElement === document.body) formRef.current?.requestSubmit();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [closed]);

  const forgetError = () => {
    setNameError('');
    setCodeError('');
    if (joinError) onClearError();
  };

  /** Friends know an account by its name, so it always has one. Guests may stay without. */
  const mayGoIn = () => {
    if (!signedIn || name.trim()) return true;
    setNameError('Bạn nhập tên đã nha.');
    nameRef.current?.focus();
    return false;
  };

  const join = (raw) => {
    if (!mayGoIn()) return;
    const rid = extractRoomCode(raw);
    if (rid.length !== 6) {
      setCodeError('Mã phòng gồm đúng 6 ký tự, ví dụ AB12CD.');
      return;
    }
    forgetError();
    setWentIn(naming); // The door stays shut behind somebody who has just got a name
    onJoinRoom(name, rid, avatar);
  };

  const [leaving, setLeaving] = useState(false);
  const otherAccount = async () => {
    setLeaving(true);
    try {
      await logout(); // Loads the page again
    } catch {
      setLeaving(false);
      setNameError('Chưa đăng xuất được, bạn thử lại nha.');
    }
  };

  const submit = (e) => {
    e.preventDefault();
    if (busy || leaving) return;
    if (inviteRoomId) join(inviteRoomId);
    else if (mayGoIn()) {
      setWentIn(naming);
      onCreateRoom(name, avatar);
    }
  };

  return (
    <div className={styles.screen}>
      <IntroStage film={film} still={still} chosen={avatar.id} spaceRef={spaceRef} onFilmEnd={endFilm} onPick={pick} />
      <h1 className={styles.srOnly}>Đấu Trường Mini</h1>
      <div ref={spaceRef} className={styles.space} aria-hidden="true" />

      {film && (
        <button type="button" data-film className={styles.skip} onClick={endFilm}>
          <span>Bỏ qua</span>
        </button>
      )}
      {passing && (expecting || signedIn) && (
        <p className={styles.passing} role="status">
          <span>{inviteRoomId ? 'Đang vào phòng...' : 'Đang vào sảnh...'}</span>
        </p>
      )}

      <div className={`${styles.door} ${closed ? styles.closed : ''}`} inert={closed ? '' : undefined}>
        <form ref={formRef} className={styles.form} onSubmit={submit} noValidate>
          {inviteRoomId && (
            <p className={styles.invite} role="status">
              Bạn được mời vào phòng <strong className="tabular-nums">{inviteRoomId}</strong>
            </p>
          )}

          {naming && (
            <div className={styles.welcome}>
              <h2>Tạo nhân vật của bạn</h2>
              <p>Bạn bè sẽ thấy tên và nhân vật này.</p>
            </div>
          )}

          <div className={styles.field}>
            <label htmlFor="player-name-input">Tên của bạn</label>
            <div className={styles.nameBox}>
            <input
              ref={nameRef}
              id="player-name-input"
              type="text"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                forgetError();
              }}
              placeholder={signedIn ? 'Nhập tên' : avatar.name}
              aria-invalid={Boolean(nameError) || undefined}
              maxLength={20}
              autoComplete="off"
              data-form-type="other"
            />
            {name && (
              <button
                type="button"
                className={styles.clear}
                aria-label="Xóa tên"
                onClick={() => {
                  setName('');
                  forgetError();
                  nameRef.current?.focus();
                }}
              >
                ×
              </button>
            )}
            </div>
          </div>

          <div className={styles.field}>
            <span id="avatar-label" className={naming ? styles.label : styles.srOnly}>
              {naming ? 'Chọn nhân vật' : 'Nhân vật'}
            </span>
            <div className={styles.avatars} role="radiogroup" aria-labelledby="avatar-label" onKeyDown={walkAvatars}>
              {AVATARS.map((av) => (
                <button
                  key={av.id}
                  type="button"
                  role="radio"
                  aria-checked={avatar.id === av.id}
                  tabIndex={avatar.id === av.id ? 0 : -1}
                  aria-label={av.name}
                  className={styles.avatar}
                  onClick={() => setAvatar(av)}
                >
                  <Critter kind={av.id} color={av.color} size={36} head />
                </button>
              ))}
            </div>
          </div>

          <button type="submit" className={styles.go} disabled={busy}>
            {pendingAction === 'create'
              ? 'Đang mở phòng...'
              : pendingAction === 'join'
                ? 'Đang vào phòng...'
                : inviteRoomId
                  ? 'Vào phòng'
                  : naming
                    ? 'Vào sảnh'
                    : 'Mở phòng'}
          </button>

          {errorText && (
            <p className={styles.error} role="alert">
              {errorText}
            </p>
          )}

          {naming ? (
            <button type="button" className={styles.other} disabled={busy || leaving} onClick={otherAccount}>
              Dùng tài khoản khác
            </button>
          ) : inviteRoomId ? (
            <button
              type="button"
              className={styles.other}
              disabled={busy}
              onClick={() => {
                onDismissInvite();
                onClearError();
              }}
            >
              Không vào, mở phòng của tui
            </button>
          ) : (
            <div className={styles.join}>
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
                onKeyDown={(e) => {
                  if (e.key !== 'Enter') return;
                  e.preventDefault();
                  if (!busy) join(code);
                }}
                placeholder="Mã phòng bạn bè"
                autoCapitalize="characters"
                autoComplete="off"
                spellCheck={false}
              />
              <button type="button" disabled={busy} onClick={() => join(code)}>
                Vào phòng
              </button>
            </div>
          )}

          {!naming && <DoorAccount onLeave={() => saveProfile(name.trim(), avatar)} />}
        </form>

        {!naming && <RecentRooms busy={busy} onJoin={join} />}
      </div>
    </div>
  );
}
