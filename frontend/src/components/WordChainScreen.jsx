import { useState, useEffect, useRef } from 'react';
import { sanitizeAvatar } from '../constants';
import GameShell from './GameShell';
import Timer from './Timer';
import styles from './WordChainScreen.module.css';

function renderHearts(hp, maxHp) {
  return Array.from({ length: maxHp }, (_, i) => (
    <span
      key={i}
      className={i < hp ? styles.heartFull : styles.heartEmpty}
      aria-hidden="true"
    >
      ♥
    </span>
  ));
}

export default function WordChainScreen({
  roomId,
  wc,
  mePlayer,
  oppPlayer,
  socketId,
  timerInfo,
  chatMsgs,
  onSubmit,
  onChat,
  onForfeit,
  onLeave,
}) {
  const {
    activePlayerId,
    currentWord,
    requiredLetter,
    hp,
    maxHp = 3,
    wordHistory = [],
    wordList = [],
    submitResult,
    damagedEvent,
    turnDuration,
    syncToken,
  } = wc;

  const [typedWord, setTypedWord] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const inputRef = useRef(null);
  const historyEndRef = useRef(null);

  const isMyTurn = activePlayerId === socketId;
  const leftId = mePlayer?.id; // Me, or the first player when I only watch
  const leftTurn = activePlayerId === leftId;
  const activeName = (leftTurn ? mePlayer : oppPlayer)?.name || 'đối thủ';
  const myHp = hp?.[leftId] ?? maxHp;
  const oppHp = oppPlayer ? hp?.[oppPlayer.id] ?? maxHp : maxHp;
  const meAv = sanitizeAvatar(mePlayer?.avatar);
  const oppAv = sanitizeAvatar(oppPlayer?.avatar);

  // Reset input & autofocus on new round/turn
  useEffect(() => {
    setTypedWord('');
    setIsSubmitting(false);
    if (isMyTurn) {
      setTimeout(() => inputRef.current?.focus(), 40);
    }
  }, [currentWord, activePlayerId, isMyTurn]);

  // A word sent while the connection dropped never gets an answer, so unlock the form after reconnecting
  useEffect(() => {
    setIsSubmitting(false);
  }, [syncToken]);

  // On validation error: DO NOT wipe user's typed text — select it so they can fix 1 letter fast!
  useEffect(() => {
    if (!submitResult) return;
    setIsSubmitting(false);
    if (submitResult.correct === false) {
      setTimeout(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      }, 30);
    }
  }, [submitResult]);

  // Auto-scroll word history to latest word
  useEffect(() => {
    historyEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [wordList.length]);

  const cleanInput = typedWord.trim().toLowerCase();
  const req = (requiredLetter || '').toLowerCase();
  const startsOk = cleanInput.length > 0 && cleanInput[0] === req;
  const lenOk = cleanInput.length >= 3;
  const alreadyUsed = cleanInput.length >= 3 && wordList.includes(cleanInput);
  const clientValidHint =
    !cleanInput
      ? null
      : !/^[a-z]+$/.test(cleanInput)
        ? 'Chỉ dùng chữ cái tiếng Anh A–Z'
        : !startsOk
          ? `Phải bắt đầu bằng chữ "${req.toUpperCase()}"`
          : !lenOk
            ? `Cần thêm ${3 - cleanInput.length} chữ cái nữa`
            : alreadyUsed
              ? 'Từ này đã được dùng rồi!'
              : null;

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!isMyTurn || isSubmitting || !cleanInput) return;
    setIsSubmitting(true);
    onSubmit(cleanInput);
  };

  const upperWord = (currentWord || '').toUpperCase();
  const prefixPart = upperWord.slice(0, -1);
  const lastChar = upperWord.slice(-1);

  const historyItems =
    wordHistory.length > 0
      ? wordHistory
      : wordList.map((w) => ({ word: w, by: null }));

  return (
    <GameShell
      title="Nối Từ Tiếng Anh"
      roomId={roomId}
      mePlayer={mePlayer}
      oppPlayer={oppPlayer}
      socketId={socketId}
      chatMsgs={chatMsgs}
      onChat={onChat}
      onLeave={onLeave}
      onForfeit={onForfeit}
      compactLandscape
      headerCenter={<Timer timerInfo={timerInfo} turnDuration={turnDuration} />}
    >
      <div className={styles.arena}>
        {/* Players & HP Strip */}
        <div className={styles.playersRow}>
          <div
            className={`${styles.playerCard} ${leftTurn ? styles.activeMe : ''} ${
              damagedEvent?.playerId === leftId ? styles.hurtShake : ''
            }`}
          >
            <span className={styles.avatar} style={{ background: meAv.color }} aria-hidden="true">
              {meAv.emoji}
            </span>
            <div className={styles.pMeta}>
              <span className={styles.pName}>{socketId ? 'Bạn' : mePlayer?.name || 'Bạn'}</span>
              <div className={styles.hearts} aria-label={`${myHp} trên ${maxHp} máu`}>
                {renderHearts(myHp, maxHp)}
              </div>
            </div>
            {leftTurn && <span className={styles.turnDotMe}>{isMyTurn ? 'Lượt bạn' : 'Đang gõ...'}</span>}
          </div>

          <div
            className={`${styles.playerCard} ${!leftTurn ? styles.activeOpp : ''} ${
              oppPlayer && damagedEvent?.playerId === oppPlayer.id ? styles.hurtShake : ''
            }`}
          >
            <span className={styles.avatar} style={{ background: oppAv.color }} aria-hidden="true">
              {oppAv.emoji}
            </span>
            <div className={styles.pMeta}>
              <span className={styles.pName}>{oppPlayer?.name || 'Đối thủ'}</span>
              <div className={styles.hearts} aria-label={`Đối thủ còn ${oppHp} trên ${maxHp} máu`}>
                {renderHearts(oppHp, maxHp)}
              </div>
            </div>
            {!leftTurn && <span className={styles.turnDotOpp}>Đang gõ...</span>}
          </div>
        </div>

        {/* Center Word Stage */}
        <div className={styles.stageCard}>
          <div className={styles.stageTop}>
            <span className={styles.stageLabel}>Từ hiện tại</span>
            <span className={`${styles.chainCount} tabular-nums`}>
              Chuỗi: {wordList.length} từ
            </span>
          </div>

          <div className={styles.wordDisplay} aria-live="polite">
            <span className={styles.wordPrefix}>{prefixPart}</span>
            <span className={styles.wordEndBadge}>{lastChar}</span>
          </div>

          <p className={styles.promptLine}>
            {isMyTurn ? (
              <>
                Nhập từ tiếng Anh (≥ 3 chữ) bắt đầu bằng{' '}
                <strong className={styles.reqInline}>{req.toUpperCase()}</strong>
              </>
            ) : (
              <>
                Đang chờ <strong>{activeName}</strong> nối chữ{' '}
                <strong className={styles.reqInline}>{req.toUpperCase()}</strong>...
              </>
            )}
          </p>

          {/* Word Input Form */}
          {socketId && <form className={styles.inputRow} onSubmit={handleSubmit}>
            <div className={styles.inputWrap}>
              <span className={styles.prefixChip} aria-hidden="true">
                {req.toUpperCase()}
              </span>
              <input
                ref={inputRef}
                type="text"
                className={styles.wordInput}
                value={typedWord}
                onChange={(e) => setTypedWord(e.target.value.replace(/[^a-zA-Z]/g, ''))}
                placeholder={isMyTurn ? `Gõ từ bắt đầu bằng "${req.toUpperCase()}"...` : 'Chờ tới lượt...'}
                disabled={!isMyTurn || isSubmitting}
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="none"
                enterKeyHint="send"
                spellCheck={false}
                maxLength={32}
                aria-label="Nhập từ tiếng Anh nối tiếp"
              />
            </div>

            <button
              type="submit"
              className={styles.submitBtn}
              disabled={!isMyTurn || isSubmitting || !cleanInput}
            >
              {isSubmitting ? '...' : 'Gửi'}
            </button>
          </form>}

          {/* Instant Client Hint or Server Error */}
          {submitResult && submitResult.correct === false ? (
            <div className={styles.errorBanner} role="alert">
              {submitResult.reason}
            </div>
          ) : isMyTurn && clientValidHint ? (
            <div className={styles.hintBanner}>{clientValidHint}</div>
          ) : isMyTurn && startsOk && lenOk && !alreadyUsed ? (
            <div className={styles.readyHint}>Khớp chữ đầu — nhấn Enter để gửi</div>
          ) : null}

          {/* Auto-scrolling Word History */}
          <div className={styles.historySection}>
            <span className={styles.historyTitle}>Lịch sử chuỗi từ</span>
            <div className={styles.historyList}>
              {historyItems.map((entry, idx) => {
                const cls =
                  entry.by && entry.by === leftId
                    ? styles.chipMe
                    : entry.by
                      ? styles.chipOpp
                      : styles.chipStarter;
                return (
                  <span key={`${entry.word}_${idx}`} className={`${styles.historyChip} ${cls}`}>
                    {entry.word.toUpperCase()}
                  </span>
                );
              })}
              <span ref={historyEndRef} />
            </div>
          </div>
        </div>
      </div>
    </GameShell>
  );
}
