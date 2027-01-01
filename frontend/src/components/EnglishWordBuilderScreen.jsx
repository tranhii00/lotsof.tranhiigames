import { useState, useEffect, useRef } from 'react';
import { sanitizeAvatar } from '../constants';
import GameShell from './GameShell';
import Timer from './Timer';
import styles from './EnglishWordBuilderScreen.module.css';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

export default function EnglishWordBuilderScreen({
  roomId,
  ewb,
  mePlayer,
  oppPlayer,
  socketId,
  timerInfo,
  chatMsgs,
  onSubmitLetter,
  onSubmitWord,
  onSkip,
  onChat,
  onForfeit,
  onLeave,
}) {
  const {
    round,
    targetScore = 10,
    phase,
    firstLetterPlayerId,
    lastLetterPlayerId,
    firstLetter,
    lastLetter,
    lettersSubmitted = {},
    scores = {},
    minLength = 3,
    submitResult,
    skipState,
    roundEndResult,
    myLetter = '',
    syncToken,
  } = ewb;

  const [typedWord, setTypedWord] = useState('');
  const [myPickedLetter, setMyPickedLetter] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const wordInputRef = useRef(null);

  const isFirstSetter = firstLetterPlayerId === socketId;
  const isLastSetter = lastLetterPlayerId === socketId;
  const iSubmittedLetter = Boolean(lettersSubmitted[socketId]);
  const oppSubmittedLetter = Boolean(oppPlayer && lettersSubmitted[oppPlayer.id]);
  const nameOf = (id) =>
    id === socketId ? 'Bạn' : (id === mePlayer?.id ? mePlayer?.name : oppPlayer?.name) || 'Đối thủ';

  // Reset input, picked letter & submission lock on round/phase transition
  useEffect(() => {
    setTypedWord('');
    setIsSubmitting(false);
    if (phase === 'setting') {
      setMyPickedLetter('');
    } else if (phase === 'solving') {
      setTimeout(() => wordInputRef.current?.focus(), 60);
    }
  }, [round, phase]);

  // Reconnect or new match: a word sent while offline never gets an answer, and F5 forgets my letter
  useEffect(() => {
    setIsSubmitting(false);
    setMyPickedLetter(myLetter.toUpperCase());
  }, [syncToken, myLetter]);

  // Release submit lock on every server word result & select text on error so player fixes quickly
  useEffect(() => {
    if (!submitResult) return;
    setIsSubmitting(false);
    if (submitResult.correct === false) {
      setTimeout(() => {
        wordInputRef.current?.focus();
        wordInputRef.current?.select();
      }, 30);
    }
  }, [submitResult]);

  const myScore = scores?.[mePlayer?.id] || 0;
  const oppScore = oppPlayer ? scores?.[oppPlayer.id] || 0 : 0;
  const meAv = sanitizeAvatar(mePlayer?.avatar);
  const oppAv = sanitizeAvatar(oppPlayer?.avatar);

  const hasISkipped = skipState?.skippedFirstPlayerId === socketId;
  const hasOppSkipped = Boolean(skipState && skipState.skippedFirstPlayerId !== socketId);
  const skipSecs = skipState ? Math.ceil((skipState.timeLeftMs || 0) / 1000) : 0;
  const canOppStillSkip = Boolean(skipState?.canOpponentSkip);

  const cleanWord = typedWord.trim().toLowerCase();
  const matchFirst = cleanWord.length > 0 && cleanWord[0] === (firstLetter || '').toLowerCase();
  const matchLast =
    cleanWord.length > 0 && cleanWord[cleanWord.length - 1] === (lastLetter || '').toLowerCase();
  const matchLen = cleanWord.length >= minLength;

  const firstTileChar =
    phase === 'setting'
      ? isFirstSetter
        ? myPickedLetter || '?'
        : lettersSubmitted[firstLetterPlayerId]
          ? '•'
          : '?'
      : (firstLetter || '?').toUpperCase();

  const lastTileChar =
    phase === 'setting'
      ? isLastSetter
        ? myPickedLetter || '?'
        : lettersSubmitted[lastLetterPlayerId]
          ? '•'
          : '?'
      : (lastLetter || '?').toUpperCase();

  const handlePickLetter = (ch) => {
    if (iSubmittedLetter) return;
    setMyPickedLetter(ch);
    onSubmitLetter(ch.toLowerCase());
  };

  const handleWordSubmit = (e) => {
    e.preventDefault();
    if (phase !== 'solving' || isSubmitting || hasISkipped || !cleanWord) return;
    setIsSubmitting(true);
    onSubmitWord(cleanWord);
  };

  return (
    <GameShell
      title="Tạo Từ Tiếng Anh"
      roomId={roomId}
      mePlayer={mePlayer}
      oppPlayer={oppPlayer}
      socketId={socketId}
      chatMsgs={chatMsgs}
      onChat={onChat}
      onLeave={onLeave}
      onForfeit={onForfeit}
      compactLandscape
      headerCenter={
        phase === 'setting' && timerInfo ? (
          <Timer timerInfo={timerInfo} turnDuration={timerInfo.duration} />
        ) : (
          <div className={`${styles.roundPill} tabular-nums`}>
            Vòng {round} • Đích {targetScore}đ
          </div>
        )
      }
    >
      <div className={styles.arena}>
        {/* Scoreboard */}
        <div className={styles.scoreGrid}>
          <div className={styles.scoreCard}>
            <div className={styles.scoreTop}>
              <span className={styles.avatar} style={{ background: meAv.color }} aria-hidden="true">
                {meAv.emoji}
              </span>
              <span className={styles.pName}>{socketId ? 'Bạn' : mePlayer?.name || 'Bạn'}</span>
              <span className={`${styles.scoreValMe} tabular-nums`}>
                {myScore}/{targetScore}
              </span>
            </div>
            <div className={styles.barTrack}>
              <div
                className={styles.barMe}
                style={{ width: `${Math.min(100, (myScore / targetScore) * 100)}%` }}
              />
            </div>
          </div>

          <div className={styles.scoreCard}>
            <div className={styles.scoreTop}>
              <span className={styles.avatar} style={{ background: oppAv.color }} aria-hidden="true">
                {oppAv.emoji}
              </span>
              <span className={styles.pName}>{oppPlayer?.name || 'Đối thủ'}</span>
              <span className={`${styles.scoreValOpp} tabular-nums`}>
                {oppScore}/{targetScore}
              </span>
            </div>
            <div className={styles.barTrack}>
              <div
                className={styles.barOpp}
                style={{ width: `${Math.min(100, (oppScore / targetScore) * 100)}%` }}
              />
            </div>
          </div>
        </div>

        {/* Main Stage Card */}
        <div className={styles.stageCard}>
          {/* Simple, natural fill-in-the-blank word frame */}
          <div className={styles.wordTemplate} aria-label="Mẫu từ ghép">
            <div className={styles.slotGroup}>
              <div
                className={`${styles.letterTile} ${
                  phase === 'setting' && isFirstSetter && !iSubmittedLetter ? styles.tileActive : ''
                } ${phase !== 'setting' || (isFirstSetter && myPickedLetter) ? styles.tileFilled : ''}`}
              >
                {firstTileChar}
              </div>
              <span className={styles.slotRole}>
                Chữ đầu ({nameOf(firstLetterPlayerId)})
              </span>
            </div>

            <div className={styles.wordBlankLine} aria-hidden="true" />

            <div className={styles.slotGroup}>
              <div
                className={`${styles.letterTile} ${
                  phase === 'setting' && isLastSetter && !iSubmittedLetter ? styles.tileActive : ''
                } ${phase !== 'setting' || (isLastSetter && myPickedLetter) ? styles.tileFilled : ''}`}
              >
                {lastTileChar}
              </div>
              <span className={styles.slotRole}>
                Chữ cuối ({nameOf(lastLetterPlayerId)})
              </span>
            </div>
          </div>

          {/* PHASE 1: SETTING LETTERS */}
          {phase === 'setting' && (
            <div className={styles.settingArea}>
              {!socketId ? (
                <div className={styles.waitingBox}>
                  <span>Hai người đang chọn chữ...</span>
                </div>
              ) : !iSubmittedLetter ? (
                <>
                  <div className={styles.settingPromptRow}>
                    <p className={styles.instruction}>
                      Chọn 1 chữ cái cho vị trí <strong>{isFirstSetter ? 'ĐẦU TỪ' : 'CUỐI TỪ'}</strong>
                    </p>
                    <span className={`${styles.oppMiniState} ${oppSubmittedLetter ? styles.oppDone : ''}`}>
                      {oppSubmittedLetter ? 'Đối thủ đã chọn xong' : 'Đối thủ đang chọn...'}
                    </span>
                  </div>
                  <div className={styles.keyboard} role="group" aria-label="Bảng chữ cái A đến Z">
                    {ALPHABET.map((ch) => (
                      <button
                        key={ch}
                        type="button"
                        className={styles.keyBtn}
                        onClick={() => handlePickLetter(ch)}
                      >
                        {ch}
                      </button>
                    ))}
                  </div>
                </>
              ) : (
                <div className={styles.waitingBox}>
                  <span>
                    Đã chọn chữ <strong>{myPickedLetter}</strong> — đang đợi đối thủ chọn chữ{' '}
                    {isFirstSetter ? 'cuối' : 'đầu'}...
                  </span>
                </div>
              )}
            </div>
          )}

          {/* PHASE 2 & 3: SOLVING & ROUND END */}
          {(phase === 'solving' || phase === 'round_end') && (
            <div className={styles.solvingArea}>
              {skipState && phase === 'solving' && (
                <div className={`${styles.skipPanel} ${!canOppStillSkip ? styles.skipDanger : ''}`}>
                  <div className={styles.skipHeader}>
                    <span className={styles.skipTitle}>
                      {!socketId
                        ? `${nameOf(skipState.skippedFirstPlayerId)} đã bỏ qua, người còn lại phải trả lời`
                        : hasISkipped
                        ? `Bạn đã bỏ qua — chờ ${oppPlayer?.name || 'đối thủ'} trả lời`
                        : canOppStillSkip
                          ? `${oppPlayer?.name || 'Đối thủ'} đã bỏ qua — bạn có 5s đầu để cùng bỏ qua`
                          : 'BẮT BUỘC NHẬP TỪ — sai hoặc hết giờ sẽ mất điểm'}
                    </span>
                    <span className={`${styles.skipClock} tabular-nums`}>{skipSecs}s</span>
                  </div>

                  <div className={styles.skipTrack} aria-hidden="true">
                    <div className={styles.skipZoneGrace} />
                    <div
                      className={styles.skipFill}
                      style={{
                        width: `${Math.max(0, Math.min(100, ((skipState.timeLeftMs || 0) / 15_000) * 100))}%`,
                      }}
                    />
                  </div>
                </div>
              )}

              {roundEndResult && (
                <div
                  className={`${styles.resultBox} ${
                    roundEndResult.winnerId === socketId
                      ? styles.resWin
                      : roundEndResult.winnerId
                        ? styles.resLose
                        : styles.resDraw
                  }`}
                  role="status"
                >
                  <div className={styles.resTitle}>
                    {roundEndResult.reason === 'both_skip'
                      ? 'Cả hai cùng bỏ qua — Hòa vòng này'
                      : roundEndResult.winnerId === socketId
                        ? `Bạn ghi +1 điểm${
                            roundEndResult.correctWord
                              ? ` (${roundEndResult.correctWord.toUpperCase()})`
                              : ''
                          }`
                        : `${nameOf(roundEndResult.winnerId)} ghi +1 điểm${
                            roundEndResult.correctWord
                              ? ` (${roundEndResult.correctWord.toUpperCase()})`
                              : ''
                          }`}
                  </div>
                  {roundEndResult.exampleWord && (
                    <div className={styles.exampleWord}>
                      Gợi ý từ hợp lệ: <strong>{roundEndResult.exampleWord.toUpperCase()}</strong>
                    </div>
                  )}
                </div>
              )}

              {phase === 'solving' && (
                <>
                  <div className={styles.liveChecks}>
                    <span className={matchFirst ? styles.chkOk : styles.chkMuted}>
                      Bắt đầu: {firstLetter.toUpperCase()}
                    </span>
                    <span className={matchLast ? styles.chkOk : styles.chkMuted}>
                      Kết thúc: {lastLetter.toUpperCase()}
                    </span>
                    <span className={matchLen ? styles.chkOk : styles.chkMuted}>
                      Từ {minLength} chữ trở lên
                    </span>
                  </div>

                  {socketId && <form className={styles.wordForm} onSubmit={handleWordSubmit}>
                    <input
                      ref={wordInputRef}
                      type="text"
                      className={styles.wordInput}
                      value={typedWord}
                      onChange={(e) => setTypedWord(e.target.value.replace(/[^a-zA-Z]/g, ''))}
                      placeholder={
                        hasISkipped
                          ? 'Bạn đã bỏ qua vòng này...'
                          : `Nhập từ ${firstLetter.toUpperCase()}...${lastLetter.toUpperCase()}`
                      }
                      disabled={hasISkipped || isSubmitting}
                      autoComplete="off"
                      autoCorrect="off"
                      autoCapitalize="none"
                      enterKeyHint="send"
                      spellCheck={false}
                      maxLength={32}
                      aria-label="Nhập từ tiếng Anh khớp chữ đầu và cuối"
                    />
                    <button
                      type="submit"
                      className={styles.submitBtn}
                      disabled={hasISkipped || isSubmitting || !cleanWord}
                    >
                      {isSubmitting ? '...' : 'Gửi'}
                    </button>
                  </form>}

                  {submitResult && submitResult.correct === false && (
                    <div className={styles.errorText} role="alert">
                      {submitResult.reason}
                    </div>
                  )}

                  {socketId && <button
                    type="button"
                    className={styles.skipBtn}
                    onClick={onSkip}
                    disabled={hasISkipped || (hasOppSkipped && !canOppStillSkip)}
                  >
                    {hasISkipped
                      ? 'Đã bấm bỏ qua'
                      : hasOppSkipped
                        ? canOppStillSkip
                          ? `Cùng bỏ qua để hòa vòng (${Math.max(1, skipSecs - 10)}s)`
                          : 'Đã hết 5s đầu — bắt buộc phải nhập từ'
                        : 'Bỏ qua vòng này'}
                  </button>}
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </GameShell>
  );
}
