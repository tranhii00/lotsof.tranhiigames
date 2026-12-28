import { useCallback, useEffect, useRef, useState } from 'react';
import { AVATARS, sanitizeAvatar } from '../constants';
import { extractRoomCode } from '../utils/invite';
import { bgm } from '../utils/bgm';
import { introSeen, markIntroSeen, wantsLessMotion } from '../utils/introSeen';
import Critter from './Critter';
import IntroStage from './IntroStage';
import RecentRooms from './RecentRooms';
import styles from './FrontDoor.module.css';

/** The way in: who am I, then straight into a room of my own or a friend's. */
export default function FrontDoor({ myName, myAvatar, inviteRoomId, pendingAction, joinError, onCreateRoom, onJoinRoom, onClearError, onDismissInvite }) {
  const [name, setName] = useState(() => myName || '');
  const [avatar, setAvatar] = useState(() => sanitizeAvatar(myAvatar));
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState('');
  const [still] = useState(wantsLessMotion);
  // Somebody with an invite wants to get to their friends, not to watch a film. Before the first touch a browser lets no
  // sound out, so the film waits for one ('wait'), and only then runs ('run'). The address #intro shows it once more.
  const [film, setFilm] = useState(() => {
    if (still || inviteRoomId || (introSeen() && window.location.hash !== '#intro')) return null;
    return navigator.userActivation?.hasBeenActive ? 'run' : 'wait';
  });
  const startedAt = useRef(0);
  const spaceRef = useRef(null);

  const busy = Boolean(pendingAction);
  const errorText = codeError || joinError;
  const endFilm = useCallback(() => {
    markIntroSeen(); // Only now: whoever lost the page halfway gets to see it again
    if (window.location.hash === '#intro') window.history.replaceState({}, '', window.location.pathname + window.location.search);
    setFilm(null);
  }, []);
  const touchFilm = useCallback(() => {
    if (film === 'wait') {
      startedAt.current = performance.now();
      setFilm('run');
    } else if (performance.now() - startedAt.current > 500) endFilm(); // Not the second half of a double click
  }, [film, endFilm]);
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
      touchFilm();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [film, touchFilm]);

  useEffect(() => {
    if (!film) return undefined;
    if (film === 'wait') bgm.waitForFilm();
    else bgm.startFilm();
    // Also when the door goes away before the first touch, or the music would wait forever
    return () => bgm.endFilm();
  }, [film]);

  // Enter goes in even before anything was touched, above all with an invite
  const formRef = useRef(null);
  useEffect(() => {
    if (film) return undefined;
    const onKey = (e) => {
      if (e.key === 'Enter' && !e.repeat && document.activeElement === document.body) formRef.current?.requestSubmit();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [film]);

  const forgetError = () => {
    setCodeError('');
    if (joinError) onClearError();
  };

  const join = (raw) => {
    const rid = extractRoomCode(raw);
    if (rid.length !== 6) {
      setCodeError('Mã phòng gồm đúng 6 ký tự, ví dụ AB12CD.');
      return;
    }
    forgetError();
    onJoinRoom(name, rid, avatar);
  };

  const submit = (e) => {
    e.preventDefault();
    if (busy) return;
    if (inviteRoomId) join(inviteRoomId);
    else onCreateRoom(name, avatar);
  };

  return (
    <div className={styles.screen}>
      <IntroStage film={film} still={still} chosen={avatar.id} spaceRef={spaceRef} onFilmEnd={endFilm} onPick={pick} />
      <h1 className={styles.srOnly}>Đấu Trường Mini</h1>
      <div ref={spaceRef} className={styles.space} aria-hidden="true" />

      {film && (
        <button type="button" data-film className={`${styles.skip} ${film === 'wait' ? styles.begin : ''}`} onClick={touchFilm}>
          <span>{film === 'wait' ? 'Chạm để bắt đầu' : 'Bỏ qua'}</span>
        </button>
      )}

      <div className={`${styles.door} ${film ? styles.closed : ''}`} inert={film ? '' : undefined}>
        <form ref={formRef} className={styles.form} onSubmit={submit} noValidate>
          {inviteRoomId && (
            <p className={styles.invite} role="status">
              Bạn được mời vào phòng <strong className="tabular-nums">{inviteRoomId}</strong>
            </p>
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
              placeholder={avatar.name}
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
            <span id="avatar-label" className={styles.srOnly}>
              Nhân vật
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
                  : 'Mở phòng'}
          </button>

          {errorText && (
            <p className={styles.error} role="alert">
              {errorText}
            </p>
          )}

          {inviteRoomId ? (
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
        </form>

        <RecentRooms busy={busy} onJoin={join} />
      </div>
    </div>
  );
}
