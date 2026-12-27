import { useState, useEffect, useRef } from 'react';
import { AVATARS, sanitizeAvatar } from '../constants';
import jungleCover from '../assets/covers/jungle.webp';
import iceCover from '../assets/covers/ice_cream.webp';
import { loadArcher } from '../utils/archerStore';
import { loadBest } from '../utils/store2048';
import { TRACKS, loadLantern } from '../utils/tunnelStore';
import lanternCover from '../assets/covers/lantern_run.webp';
import archerCover from '../assets/covers/puppet_archers.webp';
import RecentRooms from './RecentRooms';
import styles from './MenuScreen.module.css';

function extractRoomCode(raw) {
  const str = String(raw || '').trim();
  const urlMatch = str.match(/[?&]room=([A-Za-z0-9]{6})/i);
  if (urlMatch) return urlMatch[1].toUpperCase();
  return str.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 6);
}

export default function MenuScreen({
  myName,
  myAvatar,
  inviteRoomId,
  pendingAction,
  joinError,
  onCreateRoom,
  onJoinRoom,
  onClearError,
  onDismissInvite,
  onPlaySolo,
}) {
  const [soloBest] = useState(loadBest);
  const [archer] = useState(loadArcher);
  const [lantern] = useState(loadLantern);
  const lanternStars = lantern.stars.reduce((a, b) => a + b, 0);
  const archerStars = archer.stars.reduce((a, b) => a + b, 0);
  const [name, setName] = useState(() => myName || '');
  const [selectedAvatar, setSelectedAvatar] = useState(() => sanitizeAvatar(myAvatar));
  const [tab, setTab] = useState(() => (inviteRoomId ? 'join' : 'create'));
  const [roomInput, setRoomInput] = useState(() => inviteRoomId || '');
  const [localError, setLocalError] = useState('');
  const nameInputRef = useRef(null);

  useEffect(() => {
    if (inviteRoomId) {
      setTab('join');
      setRoomInput(inviteRoomId);
      if (!name) {
        setTimeout(() => nameInputRef.current?.focus(), 60);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inviteRoomId]);

  const errorText = localError || joinError;
  const isBusy = Boolean(pendingAction);

  const handleSwitchTab = (nextTab) => {
    setTab(nextTab);
    setLocalError('');
    onClearError?.();
  };

  const handleCreate = () => {
    const clean = name.trim();
    if (!clean) {
      setLocalError('Vui lòng nhập tên hiển thị của bạn!');
      return;
    }
    setLocalError('');
    onCreateRoom(clean, selectedAvatar);
  };

  const joinWithCode = (code) => {
    const clean = name.trim();
    if (!clean) {
      setLocalError('Vui lòng nhập tên hiển thị trước khi vào phòng!');
      return;
    }
    const rid = extractRoomCode(code);
    if (rid.length !== 6) {
      setLocalError('Mã phòng phải gồm đúng 6 ký tự (VD: AB12CD).');
      return;
    }
    setLocalError('');
    onJoinRoom(clean, rid, selectedAvatar);
  };

  const handlePrimarySubmit = (e) => {
    e.preventDefault();
    if (isBusy) return;
    if (tab === 'create') handleCreate();
    else joinWithCode(roomInput);
  };

  return (
    <div className={styles.screen}>
      <div className={styles.card}>
        <header className={styles.hero}>
          <h1 className={styles.title}>Đấu Trường Mini</h1>
        </header>

        {/* Streamlined Invite Banner */}
        {inviteRoomId && (
          <div className={styles.inviteBanner} role="status">
            <div className={styles.inviteInfo}>
              <span className={styles.inviteTag}>Lời mời vào phòng</span>
              <span className={`${styles.inviteCode} tabular-nums`}>{inviteRoomId}</span>
            </div>
            <button
              type="button"
              className={styles.inviteDismiss}
              onClick={() => {
                onDismissInvite?.();
                setRoomInput('');
              }}
              aria-label="Bỏ lời mời"
            >
              ×
            </button>
          </div>
        )}

        <form className={styles.form} onSubmit={handlePrimarySubmit} noValidate>
          {/* Display Name */}
          <div className={styles.field}>
            <label htmlFor="player-name-input" className={styles.label}>
              Tên hiển thị
            </label>
            <div className={styles.nameInputWrap}>
              <input
                ref={nameInputRef}
                id="player-name-input"
                type="text"
                className={styles.nameInput}
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (localError || joinError) {
                    setLocalError('');
                    onClearError?.();
                  }
                }}
                placeholder={inviteRoomId ? 'Nhập tên của bạn để vào phòng...' : 'Nhập tên của bạn...'}
                maxLength={20}
                autoComplete="off"
                data-form-type="other"
              />
              {name.length > 0 && (
                <button
                  type="button"
                  className={styles.clearNameBtn}
                  onClick={() => {
                    setName('');
                    setLocalError('');
                    onClearError?.();
                    nameInputRef.current?.focus();
                  }}
                  aria-label="Xóa tên hiện tại"
                  title="Xóa tên"
                >
                  ×
                </button>
              )}
            </div>
          </div>

          {/* Avatar Selector */}
          <div className={styles.field}>
            <span className={styles.label} id="avatar-picker-label">
              Chọn nhân vật
            </span>
            <div className={styles.avatarGrid} role="radiogroup" aria-labelledby="avatar-picker-label">
              {AVATARS.map((av) => {
                const active = selectedAvatar.id === av.id;
                return (
                  <button
                    key={av.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    aria-label={`Chọn nhân vật ${av.name}`}
                    className={`${styles.avatarBtn} ${active ? styles.avatarActive : ''}`}
                    style={{ '--av-color': av.color }}
                    onClick={() => setSelectedAvatar(av)}
                  >
                    <span aria-hidden="true">{av.emoji}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Mode Tabs */}
          <div className={styles.tabs} role="tablist" aria-label="Chế độ phòng">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'create'}
              className={`${styles.tabBtn} ${tab === 'create' ? styles.tabActive : ''}`}
              onClick={() => handleSwitchTab('create')}
            >
              Tạo phòng mới
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'join'}
              className={`${styles.tabBtn} ${tab === 'join' ? styles.tabActive : ''}`}
              onClick={() => handleSwitchTab('join')}
            >
              Vào phòng
            </button>
          </div>

          {/* Room Code Input (Join Tab) */}
          {tab === 'join' && (
            <div className={styles.field}>
              <label htmlFor="room-code-input" className={styles.label}>
                Mã phòng (6 ký tự hoặc dán link mời)
              </label>
              <input
                id="room-code-input"
                type="text"
                className={`${styles.roomCodeInput} tabular-nums`}
                value={roomInput}
                onChange={(e) => {
                  setRoomInput(extractRoomCode(e.target.value));
                  if (localError || joinError) {
                    setLocalError('');
                    onClearError?.();
                  }
                }}
                onPaste={(e) => {
                  const pasted = e.clipboardData.getData('text');
                  if (pasted) {
                    e.preventDefault();
                    setRoomInput(extractRoomCode(pasted));
                  }
                }}
                placeholder="VD: AB12CD"
                autoCapitalize="characters"
                spellCheck={false}
              />
            </div>
          )}

          {/* Error Feedback (visible on BOTH tabs!) */}
          {errorText && (
            <div className={styles.errorBox} role="alert">
              <span>{errorText}</span>
            </div>
          )}

          {/* Primary Action */}
          <button
            type="submit"
            className={`${styles.primaryBtn} ${tab === 'join' ? styles.joinBtn : ''}`}
            disabled={isBusy}
          >
            {pendingAction === 'create'
              ? 'Đang tạo phòng...'
              : pendingAction === 'join'
                ? 'Đang vào phòng...'
                : tab === 'create'
                  ? 'Tạo phòng & lấy mã mời'
                  : `Vào phòng${roomInput.length === 6 ? ` #${roomInput}` : ''}`}
          </button>
        </form>

        <RecentRooms busy={isBusy} onJoin={joinWithCode} />

        <section className={styles.solo} aria-label="Chơi một mình">
          <h2 className={styles.soloHeading}>Chơi một mình</h2>
          <button type="button" className={styles.soloCard} disabled={isBusy} onClick={() => onPlaySolo('jungle', name, selectedAvatar)}>
            <img className={styles.soloPicture} src={jungleCover} alt="" width="88" height="50" />
            <span className={styles.soloText}>
              <strong>Cờ Thú</strong>
              <span>8 đối thủ máy, bài học nhanh, hoặc 2 người một máy</span>
            </span>
          </button>
          <button type="button" className={styles.soloCard} disabled={isBusy} onClick={() => onPlaySolo('lantern', name, selectedAvatar)}>
            <img className={styles.soloPicture} src={lanternCover} alt="" width="88" height="50" />
            <span className={styles.soloText}>
              <strong>Đèn Kéo Quân</strong>
              <span>{lanternStars > 0 ? `${lanternStars}/${TRACKS.length * 3} sao` : '12 đường đua với máy và chạy vô tận'}</span>
            </span>
          </button>
          <button type="button" className={styles.soloCard} disabled={isBusy} onClick={() => onPlaySolo('archers', name, selectedAvatar)}>
            <img className={styles.soloPicture} src={archerCover} alt="" width="88" height="50" />
            <span className={styles.soloText}>
              <strong>Rối Gỗ Bắn Cung</strong>
              <span>{archerStars > 0 ? `${archerStars}/${archer.stars.length * 3} sao` : '20 ải, vô tận và tự chọn thế đứng'}</span>
            </span>
          </button>
          <button
            type="button"
            className={styles.soloCard}
            disabled={isBusy}
            onClick={() => onPlaySolo('2048', name, selectedAvatar)}
          >
            <span className={styles.soloArt} aria-hidden="true">
              <span>2</span>
              <span>0</span>
              <span>4</span>
              <span>8</span>
            </span>
            <span className={styles.soloText}>
              <strong>2048</strong>
              <span>{soloBest > 0 ? `Kỷ lục ${soloBest.toLocaleString('vi-VN')} điểm` : 'Không cần tạo phòng'}</span>
            </span>
          </button>
          <button
            type="button"
            className={styles.soloCard}
            disabled={isBusy}
            onClick={() => onPlaySolo('kem', name, selectedAvatar)}
          >
            <img className={styles.soloPic} src={iceCover} alt="" />
            <span className={styles.soloText}>
              <strong>Kem Băng</strong>
              <span>Vượt ải một mình, hoặc hái và bắt với máy</span>
            </span>
          </button>
        </section>
      </div>
    </div>
  );
}
