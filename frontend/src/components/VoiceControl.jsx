import { useEffect, useRef, useState } from 'react';
import { GAME_TYPES } from '../constants';
import { useRoom } from '../state/RoomContext';
import { speakersFor, useVoice, voice } from '../utils/voice';
import { MicIcon } from './Icons';
import VoiceBar from './VoiceBar';
import styles from './Voice.module.css';

// Letters are answers there, also in the moment the text field has lost the focus
const TYPING_GAMES = [GAME_TYPES.WORD_CHAIN, GAME_TYPES.ENGLISH_WORD_BUILDER, GAME_TYPES.SENTENCE_SCRAMBLE];
const HOLD_CODE = 'Backquote'; // No game uses it, and it is not needed for writing

function isWriting() {
  const el = document.activeElement;
  return el?.tagName === 'TEXTAREA' || el?.isContentEditable || (el?.tagName === 'INPUT' && !['range', 'checkbox'].includes(el.type));
}

/** M switches the microphone. The key below Esc is held to talk, for people who chose that. */
function useVoiceKeys(game) {
  useEffect(() => {
    const letGo = () => voice.press(false);
    const onDown = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.code === HOLD_CODE && voice.hold && voice.mic) {
        e.preventDefault();
        voice.press(true);
      } else if (e.code === 'KeyM' && !e.repeat && voice.supported && !TYPING_GAMES.includes(game) && !isWriting()) voice.setMic(!voice.mic);
    };
    const onUp = (e) => e.code === HOLD_CODE && letGo();
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    window.addEventListener('blur', letGo);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', letGo);
      letGo();
    };
  }, [game]);
}

/** One button in the bar of every game: shows whether I am heard, opens the switches. */
export default function VoiceControl() {
  const { me, game } = useRoom();
  const view = useVoice();
  const { mic, ear, micTeam, sides, talking } = view;
  const teamOnly = mic && micTeam && Boolean(sides?.[me]);
  useVoiceKeys(game);
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);
  const waiting = !ear && speakersFor(view, me).length > 0;

  useEffect(() => {
    if (!open) return undefined;
    const onOutside = (e) => !wrapRef.current?.contains(e.target) && setOpen(false);
    const onKey = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('pointerdown', onOutside);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onOutside);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div className={styles.wrap} ref={wrapRef}>
      <button
        type="button"
        className={`${styles.button} ${mic ? styles.on : ear ? styles.hearing : ''} ${talking ? styles.loud : ''}`}
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label={`Trò chuyện bằng giọng nói: mic ${teamOnly ? 'chỉ đội nghe' : mic ? 'đang mở' : 'tắt'}, loa ${ear ? 'đang mở' : 'tắt'}`}
        title="Mic và loa trò chuyện (phím M: bật, tắt mic)"
      >
        <MicIcon off={!mic} size={18} />
        {waiting && <span className={styles.dot} />}
        {teamOnly && (
          <span className={styles.tag} aria-hidden="true">
            Đội
          </span>
        )}
      </button>
      {open && (
        <div className={styles.popover} role="dialog" aria-label="Trò chuyện bằng giọng nói">
          <VoiceBar />
        </div>
      )}
    </div>
  );
}
