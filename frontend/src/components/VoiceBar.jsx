import { useState } from 'react';
import { BIG_VOICE_ROOM, MAX_OPEN_MICS } from '../../shared/voiceRules.js';
import { useRoom } from '../state/RoomContext';
import { speakersFor, useVoice, voice } from '../utils/voice';
import { MicIcon, SpeakerIcon } from './Icons';
import styles from './Voice.module.css';

const CHANNELS = [
  ['off', 'Tắt'],
  ['team', 'Đội'],
  ['all', 'Cả phòng'],
];

/** Off, my team or the whole room. Only shown while I have a teammate. */
function Channel({ name, icon, on, team, loud, call, disabled, onPick }) {
  const now = !on ? 'off' : team ? 'team' : 'all';
  return (
    <div className={`${styles.channel} ${loud ? styles.loud : ''} ${call ? styles.call : ''}`} role="group" aria-label={name}>
      <span className={styles.channelName}>
        {icon}
        {name}
      </span>
      {CHANNELS.map(([id, text]) => (
        <button key={id} type="button" className={now === id ? styles.picked : ''} data-channel={id} aria-pressed={now === id} disabled={disabled} onClick={() => onPick(id)}>
          {text}
        </button>
      ))}
    </div>
  );
}

/** Somebody with an open microphone, and how loud I want them. */
function Speaker({ person, loud, connecting, team, setting, canVolume }) {
  const { muted = false, volume = 100 } = setting || {};
  return (
    <li className={loud ? styles.loud : ''}>
      <MicIcon size={14} />
      <span className={styles.speakerName}>
        {person.name}
        {team && <small> (đội)</small>}
        {connecting && <small> đang nối...</small>}
      </span>
      {canVolume && !muted && (
        <input
          type="range"
          min="0"
          max="100"
          step="5"
          value={volume}
          aria-label={`Âm lượng của ${person.name}`}
          onChange={(e) => voice.setPerson(person.id, { volume: Number(e.target.value) })}
        />
      )}
      <button
        type="button"
        className={muted ? styles.mutedBtn : ''}
        aria-pressed={muted}
        aria-label={`Tắt tiếng ${person.name}`}
        title={muted ? 'Nghe lại người này' : 'Tắt tiếng người này, chỉ trên máy bạn'}
        onClick={() => voice.setPerson(person.id, { muted: !muted })}
      >
        <SpeakerIcon off={muted} size={18} />
      </button>
    </li>
  );
}

/** Microphone and speaker switches, and who can be heard right now. */
export default function VoiceBar() {
  const { me, players, spectators, spectating, isHost, actions } = useRoom();
  const view = useVoice();
  const { supported, mic, ear, micTeam, earTeam, sides, busy, problem, states, talking, links, people, canVolume, hold, hand, opening } = view;
  const [hasKeyboard] = useState(() => window.matchMedia('(hover: hover) and (pointer: fine)').matches);
  const loud = new Set(talking.split(','));
  const others = [...players, ...spectators].filter((p) => p.id !== me);
  const calling = speakersFor(view, me);
  const speakers = others.filter((p) => calling.includes(p.id));
  const big = players.length + spectators.length >= BIG_VOICE_ROOM;
  const asking = isHost && big ? spectators.filter((p) => states[p.id]?.hand || states[p.id]?.mic) : []; // Watching, and wants to talk or does
  const blocked = others.filter((p) => links[p.id] === 'blocked');

  if (!supported) return <p className={styles.note}>Trình duyệt này chưa trò chuyện bằng giọng nói được.</p>;

  return (
    <div className={styles.bar}>
      {sides?.[me] ? (
        <div className={styles.channels}>
          <Channel name="Mic" icon={<MicIcon off={!mic} size={18} />} on={mic} team={micTeam} loud={loud.has(me)} disabled={busy} onPick={(to) => voice.chooseMic(to)} />
          <Channel name="Loa" icon={<SpeakerIcon off={!ear} size={18} />} on={ear} team={earTeam} call={!ear && speakers.length > 0} onPick={(to) => voice.chooseEar(to)} />
        </div>
      ) : (
        <div className={styles.switches}>
          <button type="button" className={`${styles.switch} ${mic ? styles.on : ''} ${loud.has(me) ? styles.loud : ''}`} aria-pressed={mic} disabled={busy} onClick={() => voice.setMic(!mic)}>
            <MicIcon off={!mic} />
            {busy ? 'Đang mở...' : hand ? '✋ Đang giơ tay' : mic ? 'Đang mở mic' : big && spectating ? '✋ Giơ tay nói' : 'Mở mic'}
          </button>
          <button type="button" className={`${styles.switch} ${ear ? styles.on : ''} ${!ear && speakers.length ? styles.call : ''}`} aria-pressed={ear} onClick={() => voice.setEar(!ear)}>
            <SpeakerIcon off={!ear} />
            {ear ? 'Đang mở loa' : 'Mở loa'}
          </button>
        </div>
      )}
      {hand && (
        <p className={styles.note} role="status">
          {spectating ? 'Phòng đông nên người xem cần chủ phòng cho nói. Chủ phòng đang thấy bạn giơ tay.' : `Đã đủ ${MAX_OPEN_MICS} mic đang mở. Có người tắt mic là tới lượt bạn.`}
        </p>
      )}
      {opening && (
        <p className={styles.note} role="status">
          Hết trận đội, 3 giây nữa cả phòng sẽ nghe bạn nói.
        </p>
      )}
      {asking.map((p) => (
        <p key={p.id} className={styles.asking}>
          <span>{states[p.id].hand ? `✋ ${p.name} xin nói` : `🎙 ${p.name} (đang xem) đang mở mic`}</span>
          <button type="button" onClick={() => actions.allowVoice(p.id, Boolean(states[p.id].hand))}>
            {states[p.id].hand ? 'Cho nói' : 'Ngưng'}
          </button>
        </p>
      ))}
      {speakers.length > 0 && (
        <ul className={styles.speakers} aria-label="Đang mở mic">
          {speakers.map((p) => (
            <Speaker
              key={p.id}
              person={p}
              loud={loud.has(p.id)}
              connecting={ear && links[p.id] === 'connecting'}
              team={Boolean(states[p.id].micTeam && sides?.[p.id])}
              setting={people[p.id]}
              canVolume={canVolume}
            />
          ))}
        </ul>
      )}
      {!ear && speakers.length > 0 && <p className={styles.note}>Có người đang nói, mở loa để nghe.</p>}
      {hasKeyboard && mic && (
        <label className={styles.holdRow}>
          <input type="checkbox" checked={hold} onChange={(e) => voice.setHold(e.target.checked)} />
          Chỉ nói khi giữ phím ` (dưới Esc)
        </label>
      )}
      {problem && (
        <p className={styles.warn} role="alert">
          {problem}
        </p>
      )}
      {blocked.length > 0 && (
        <p className={styles.warn} role="alert">
          Không nối được tiếng với {blocked.map((p) => p.name).join(', ')}, có thể do mạng của một bên chặn.{' '}
          <button type="button" onClick={() => voice.retry()}>
            Thử lại
          </button>
        </p>
      )}
    </div>
  );
}
