import { useState, useEffect, useCallback } from 'react';
import { sanitizeAvatar } from '../constants';
import GameShell from './GameShell';
import styles from './SentenceScrambleScreen.module.css';

export default function SentenceScrambleScreen({
  roomId,
  ss,
  mePlayer,
  oppPlayer,
  socketId,
  chatMsgs,
  onSubmit,
  onSkip,
  onClearFeedback,
  onChat,
  onForfeit,
  onLeave,
}) {
  const { round, totalRounds, words, scores, submitResult, lastSolvedAnswer, skipResult } = ss;

  const [availableWords, setAvailableWords] = useState([]);
  const [selectedWords, setSelectedWords] = useState([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [skipCooldown, setSkipCooldown] = useState(false);
  const [solvedBanner, setSolvedBanner] = useState('');
  const [skippedBanner, setSkippedBanner] = useState('');

  // Reset chips when sentence changes
  useEffect(() => {
    setAvailableWords((words || []).map((text, idx) => ({ id: `${round}_${idx}_${text}`, text })));
    setSelectedWords([]);
    setIsSubmitting(false);
  }, [words, round]);

  // Always release submit lock when ANY server submitResult arrives (fixes 2x wrong deadlock!)
  useEffect(() => {
    if (!submitResult) return;
    setIsSubmitting(false);
    if (submitResult.correct && lastSolvedAnswer) {
      setSkippedBanner('');
      setSolvedBanner(lastSolvedAnswer);
      const t = setTimeout(() => setSolvedBanner(''), 2200);
      return () => clearTimeout(t);
    }
  }, [submitResult, lastSolvedAnswer]);

  // Show skipped answer toast when skipping a sentence
  useEffect(() => {
    if (!skipResult) return;
    setIsSubmitting(false);
    setSolvedBanner('');
    setSkippedBanner(skipResult.skippedAnswer || '');
    const t = setTimeout(() => setSkippedBanner(''), 3200);
    return () => clearTimeout(t);
  }, [skipResult]);

  const clearErrIfNeeded = useCallback(() => {
    if (submitResult && submitResult.correct === false) {
      onClearFeedback?.();
    }
  }, [submitResult, onClearFeedback]);

  const handleSelectWord = useCallback(
    (item) => {
      if (isSubmitting) return;
      clearErrIfNeeded();
      setAvailableWords((prev) => prev.filter((w) => w.id !== item.id));
      setSelectedWords((prev) => [...prev, item]);
    },
    [isSubmitting, clearErrIfNeeded]
  );

  const handleRemoveWord = useCallback(
    (item) => {
      if (isSubmitting) return;
      clearErrIfNeeded();
      setSelectedWords((prev) => prev.filter((w) => w.id !== item.id));
      setAvailableWords((prev) => [...prev, item]);
    },
    [isSubmitting, clearErrIfNeeded]
  );

  const handleReset = useCallback(() => {
    if (isSubmitting) return;
    clearErrIfNeeded();
    setAvailableWords((words || []).map((text, idx) => ({ id: `${round}_${idx}_${text}`, text })));
    setSelectedWords([]);
  }, [isSubmitting, clearErrIfNeeded, words, round]);

  const handleSubmit = useCallback(() => {
    if (isSubmitting || availableWords.length > 0 || selectedWords.length === 0) return;
    setIsSubmitting(true);
    onSubmit(selectedWords.map((w) => w.text));
  }, [isSubmitting, availableWords.length, selectedWords, onSubmit]);

  const handleSkip = useCallback(() => {
    if (isSubmitting || skipCooldown || !onSkip) return;
    setIsSubmitting(true);
    setSkipCooldown(true);
    onSkip();
    setTimeout(() => setSkipCooldown(false), 700);
  }, [isSubmitting, skipCooldown, onSkip]);

  // Keyboard shortcuts: Backspace removes last word, Enter submits, Escape resets
  useEffect(() => {
    const onKey = (e) => {
      if (document.activeElement?.tagName === 'INPUT') return;
      if (e.key === 'Backspace' && selectedWords.length > 0 && !isSubmitting) {
        e.preventDefault();
        handleRemoveWord(selectedWords[selectedWords.length - 1]);
      } else if (e.key === 'Enter' && availableWords.length === 0 && selectedWords.length > 0) {
        e.preventDefault();
        handleSubmit();
      } else if (e.key === 'Escape' && selectedWords.length > 0) {
        e.preventDefault();
        handleReset();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedWords, availableWords.length, isSubmitting, handleRemoveWord, handleSubmit, handleReset]);

  const myScore = scores?.[mePlayer?.id] || 0;
  const oppScore = oppPlayer ? scores?.[oppPlayer.id] || 0 : 0;
  const target = totalRounds || 5;
  const meAv = sanitizeAvatar(mePlayer?.avatar);
  const oppAv = sanitizeAvatar(oppPlayer?.avatar);
  const isWrong = submitResult && submitResult.correct === false;

  return (
    <GameShell
      title="Đua Xếp Câu"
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
        <div className={`${styles.roundBadge} tabular-nums`}>
          {socketId ? `Câu #${round} • ` : ''}Đích {target} câu
        </div>
      }
    >
      <div className={styles.arena}>
        {/* Progress Race Scoreboard */}
        <div className={styles.raceBoard}>
          <div className={styles.racerCard}>
            <div className={styles.racerTop}>
              <span className={styles.avatar} style={{ background: meAv.color }} aria-hidden="true">
                {meAv.emoji}
              </span>
              <span className={styles.racerName}>{mePlayer?.name || 'Bạn'}{socketId ? ' (Bạn)' : ''}</span>
              <span className={`${styles.racerScore} tabular-nums`}>
                {myScore}/{target}
              </span>
            </div>
            <div className={styles.progressTrack}>
              <div
                className={styles.progressMe}
                style={{ width: `${Math.min(100, (myScore / target) * 100)}%` }}
              />
            </div>
          </div>

          <div className={styles.racerCard}>
            <div className={styles.racerTop}>
              <span className={styles.avatar} style={{ background: oppAv.color }} aria-hidden="true">
                {oppAv.emoji}
              </span>
              <span className={styles.racerName}>{oppPlayer?.name || 'Đối thủ'}</span>
              <span className={`${styles.racerScoreOpp} tabular-nums`}>
                {oppScore}/{target}
              </span>
            </div>
            <div className={styles.progressTrack}>
              <div
                className={styles.progressOpp}
                style={{ width: `${Math.min(100, (oppScore / target) * 100)}%` }}
              />
            </div>
          </div>
        </div>

        {/* Brief celebration toast when solving or skipping a sentence */}
        {solvedBanner && (
          <div className={styles.solvedToast} role="status">
            <span>Chính xác!</span>
            <span className={styles.solvedSentence}>"{solvedBanner}"</span>
          </div>
        )}

        {skippedBanner && (
          <div className={styles.skippedToast} role="status">
            <span>Đã bỏ qua (0 điểm) — Đáp án:</span>
            <span className={styles.solvedSentence}>"{skippedBanner}"</span>
          </div>
        )}

        {/* Sentence Construction Area */}
        {!socketId && (
          <div className={styles.puzzleCard}>
            <span className={styles.placeholder}>Mỗi người đang xếp câu của riêng mình. Ai đủ {target} câu trước là thắng.</span>
          </div>
        )}
        {socketId && <div className={styles.puzzleCard}>
          <div className={styles.zoneHead}>
            <span className={styles.zoneLabel}>Câu bạn đang xếp</span>
            <span className={styles.shortcutHint}>Backspace: hoàn tác • Enter: gửi</span>
          </div>

          <div className={`${styles.answerBox} ${isWrong ? styles.answerError : ''}`}>
            {selectedWords.length === 0 ? (
              <span className={styles.placeholder}>Chạm vào các thẻ từ bên dưới theo đúng thứ tự...</span>
            ) : (
              selectedWords.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={styles.placedChip}
                  onClick={() => handleRemoveWord(item)}
                >
                  {item.text}
                </button>
              ))
            )}
          </div>

          {isWrong && (
            <div className={styles.errorText} role="alert">
              {submitResult.reason || 'Thứ tự từ chưa đúng, thử xếp lại nhé!'}
            </div>
          )}

          {/* Available Words Bank */}
          <div className={styles.zoneHead}>
            <span className={styles.zoneLabel}>Kho từ ({availableWords.length} từ còn lại)</span>
          </div>

          <div className={styles.wordBank}>
            {availableWords.map((item) => (
              <button
                key={item.id}
                type="button"
                className={styles.bankChip}
                onClick={() => handleSelectWord(item)}
              >
                {item.text}
              </button>
            ))}
          </div>

          {/* Action Buttons */}
          <div className={styles.actions}>
            <button
              type="button"
              className={styles.resetBtn}
              onClick={handleReset}
              disabled={selectedWords.length === 0 || isSubmitting}
            >
              Xếp lại
            </button>
            <button
              type="button"
              className={styles.skipBtn}
              onClick={handleSkip}
              disabled={isSubmitting || skipCooldown}
              title="Bỏ qua câu này (không tính điểm)"
            >
              Bỏ qua (0đ)
            </button>
            <button
              type="button"
              className={styles.submitBtn}
              onClick={handleSubmit}
              disabled={availableWords.length > 0 || selectedWords.length === 0 || isSubmitting}
            >
              {isSubmitting ? 'Đang kiểm tra...' : 'Gửi đáp án'}
            </button>
          </div>
        </div>}
      </div>
    </GameShell>
  );
}
