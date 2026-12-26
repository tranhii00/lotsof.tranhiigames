import { useEffect } from 'react';
import { DEFAULT_SETTINGS, GAME_META, GAME_TYPES, sanitizeAvatar } from '../constants';
import { POOL_MODES, POOL_MODE_INFO } from '../../shared/poolRules.js';
import GameShell from './GameShell';
import SoccerPicks from './SoccerPicks';
import styles from './RulesReadyScreen.module.css';

function SettingGroup({ label, options, value, onChange }) {
  return (
    <div className={styles.settingRow}>
      <span className={styles.settingLabel}>{label}</span>
      <div className={styles.optionPills}>
        {options.map((opt) => {
          const active = value === opt.value;
          return (
            <button
              key={String(opt.value)}
              type="button"
              disabled={Boolean(opt.disabled)}
              title={opt.title || undefined}
              aria-pressed={active}
              className={`${styles.optBtn} ${active ? styles.optActive : ''}`}
              onClick={() => {
                if (!opt.disabled) onChange(opt.value);
              }}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function PoolSettings({ settings, patch }) {
  const isCarom = settings.mode === 'carom';
  return (
    <>
      <SettingGroup
        label="Kiểu chơi"
        value={settings.mode}
        onChange={(mode) => patch({ mode })}
        options={POOL_MODES.map((m) => ({ value: m, label: `${POOL_MODE_INFO[m].icon} ${POOL_MODE_INFO[m].name}` }))}
      />
      {isCarom ? (
        <>
          <SettingGroup
            label="Số băng phải chạm"
            value={settings.cushions}
            onChange={(cushions) => patch({ cushions })}
            options={[
              { label: '3 băng', value: 3 },
              { label: '1 băng', value: 1 },
              { label: 'Phăng (không cần)', value: 0 },
            ]}
          />
          <SettingGroup
            label="Điểm thắng"
            value={settings.points}
            onChange={(points) => patch({ points })}
            options={[3, 5, 10].map((n) => ({ label: `${n} điểm`, value: n }))}
          />
        </>
      ) : (
        <SettingGroup
          label="Số ván thắng"
          value={settings.racks}
          onChange={(racks) => patch({ racks })}
          options={[1, 2, 3].map((n) => ({ label: `${n} ván`, value: n }))}
        />
      )}
      {settings.mode === 'cards' && (
        <SettingGroup
          label="Số lá mỗi người"
          value={settings.handSize}
          onChange={(handSize) => patch({ handSize })}
          options={[3, 4, 5].map((n) => ({ label: `${n} lá`, value: n }))}
        />
      )}
      <SettingGroup
        label="Thời gian mỗi cú"
        value={settings.turnMs}
        onChange={(turnMs) => patch({ turnMs })}
        options={[20, 30, 60].map((n) => ({ label: `${n} giây`, value: n * 1000 }))}
      />
      <SettingGroup
        label="Đường ngắm"
        value={settings.guide}
        onChange={(guide) => patch({ guide })}
        options={[
          { label: 'Dài (dễ)', value: 'long' },
          { label: 'Ngắn', value: 'short' },
          { label: 'Tắt (khó)', value: 'off' },
        ]}
      />
    </>
  );
}

export default function RulesReadyScreen({
  roomId,
  gameType,
  readyStatus,
  settings,
  players,
  playersList = [],
  mePlayer,
  oppPlayer,
  socketId,
  chatMsgs,
  onToggleReady,
  onUpdateSettings,
  onPickSoccer,
  onBackToLobby,
  onChat,
  onLeave,
}) {
  const meta = GAME_META[gameType];
  const currentSettings = settings?.[gameType] || DEFAULT_SETTINGS[gameType] || {};
  const rules = meta ? meta.getRules(currentSettings) : [];
  const isMeReady = Boolean(readyStatus?.[socketId]);
  const playerEntries =
    playersList.length > 0 ? playersList : Object.values(players || {});
  const canUse2v2 = playerEntries.length === 4;
  const hasSettings =
    gameType === GAME_TYPES.OTHELLO ||
    gameType === GAME_TYPES.SENTENCE_SCRAMBLE ||
    gameType === GAME_TYPES.ENGLISH_WORD_BUILDER ||
    gameType === GAME_TYPES.RICOCHET_TANKS ||
    gameType === GAME_TYPES.SUMO_ARENA ||
    gameType === GAME_TYPES.BOMB_ARENA ||
    gameType === GAME_TYPES.HEAD_SOCCER ||
    gameType === GAME_TYPES.POOL;

  // Enter key toggles Ready when not focused on an input or button
  useEffect(() => {
    const onKey = (e) => {
      const tag = document.activeElement?.tagName;
      if (e.key === 'Enter' && tag !== 'INPUT' && tag !== 'BUTTON') {
        onToggleReady(isMeReady);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isMeReady, onToggleReady]);

  if (!meta) return null;

  const patch = (partial) => {
    onUpdateSettings(gameType, { ...currentSettings, ...partial });
  };

  return (
    <GameShell
      title={meta.title}
      roomId={roomId}
      playersList={playerEntries}
      mePlayer={mePlayer}
      oppPlayer={oppPlayer}
      socketId={socketId}
      chatMsgs={chatMsgs}
      onChat={onChat}
      onLeave={onLeave}
      canForfeit={false}
    >
      <div className={`${styles.container} ${styles[`accent_${meta.accent}`] || ''}`}>
        <div className={styles.topRow}>
          <button type="button" className={styles.backBtn} onClick={onBackToLobby}>
            ← Chọn game khác
          </button>
          <span className={styles.badge}>{meta.badge}</span>
        </div>

        <div className={styles.mainCard}>
          <div className={styles.header}>
            <div>
              <h1 className={styles.title}>{meta.title}</h1>
              <p className={styles.tagline}>{meta.tagline}</p>
            </div>
          </div>

          {/* Rules List */}
          <div className={styles.section}>
            <h2 className={styles.sectionTitle}>Luật chơi</h2>
            <ul className={styles.rulesList}>
              {rules.map((line, i) => (
                <li key={i} className={styles.ruleItem}>
                  <span className={`${styles.ruleNum} tabular-nums`}>{i + 1}</span>
                  <span>{line}</span>
                </li>
              ))}
            </ul>
          </div>

          {gameType === GAME_TYPES.HEAD_SOCCER && (
            <div className={styles.section}>
              <h2 className={styles.sectionTitle}>Đội và skill của bạn</h2>
              <SoccerPicks
                settings={currentSettings}
                playersList={playerEntries}
                socketId={socketId}
                onPick={onPickSoccer}
              />
            </div>
          )}

          {/* Minimal Essential Room Settings (only shown for games with active choices) */}
          {hasSettings && (
            <div className={styles.section}>
              <div className={styles.sectionHeader}>
                <h2 className={styles.sectionTitle}>Cài đặt trận đấu</h2>
                <span className={styles.hostNote}>
                  {playerEntries.length > 2
                    ? 'Mọi người đều có thể tùy chỉnh'
                    : 'Cả hai đều có thể tùy chỉnh'}
                </span>
              </div>

              <div className={styles.settingsBox}>
                {gameType === GAME_TYPES.OTHELLO && (
                  <SettingGroup
                    label="Kích thước bàn cờ"
                    value={currentSettings.boardSize ?? 8}
                    onChange={(v) => patch({ boardSize: v })}
                    options={[
                      { label: '8×8 (Chuẩn)', value: 8 },
                      { label: '6×6 (Nhanh)', value: 6 },
                    ]}
                  />
                )}

                {gameType === GAME_TYPES.SENTENCE_SCRAMBLE && (
                  <SettingGroup
                    label="Số câu thắng"
                    value={currentSettings.targetScore ?? 5}
                    onChange={(v) => patch({ targetScore: v })}
                    options={[
                      { label: '5 câu', value: 5 },
                      { label: '7 câu', value: 7 },
                      { label: '10 câu', value: 10 },
                    ]}
                  />
                )}

                {gameType === GAME_TYPES.ENGLISH_WORD_BUILDER && (
                  <SettingGroup
                    label="Điểm thắng"
                    value={currentSettings.targetScore ?? 10}
                    onChange={(v) => patch({ targetScore: v })}
                    options={[
                      { label: '5 điểm', value: 5 },
                      { label: '10 điểm', value: 10 },
                    ]}
                  />
                )}

                {(gameType === GAME_TYPES.SUMO_ARENA || gameType === GAME_TYPES.BOMB_ARENA) && (
                  <SettingGroup
                    label="Điểm thắng"
                    value={currentSettings.targetScore ?? 3}
                    onChange={(v) => patch({ targetScore: v })}
                    options={[
                      { label: '3 điểm', value: 3 },
                      { label: '5 điểm', value: 5 },
                    ]}
                  />
                )}

                {gameType === GAME_TYPES.HEAD_SOCCER && (
                  <>
                    <SettingGroup
                      label="Số bàn thắng"
                      value={currentSettings.targetScore ?? 5}
                      onChange={(v) => patch({ targetScore: v })}
                      options={[3, 5, 7].map((n) => ({ label: `${n} bàn`, value: n }))}
                    />
                    <SettingGroup
                      label="Thời gian"
                      value={currentSettings.matchS ?? 120}
                      onChange={(v) => patch({ matchS: v })}
                      options={[
                        { label: '1,5 phút', value: 90 },
                        { label: '2 phút', value: 120 },
                        { label: '3 phút', value: 180 },
                      ]}
                    />
                    {playerEntries.length < 4 && (
                      <SettingGroup
                        label="Máy đá cùng"
                        value={
                          playerEntries.length === 2
                            ? currentSettings.bots === 'on' ? 'on' : 'auto'
                            : currentSettings.bots === 'off' ? 'off' : 'auto'
                        }
                        onChange={(v) => patch({ bots: v })}
                        options={
                          playerEntries.length === 2
                            ? [
                                { label: 'Không, đá 1v1', value: 'auto' },
                                { label: 'Mỗi đội thêm 1 máy', value: 'on' },
                              ]
                            : [
                                { label: 'Thêm 1 máy cho đủ 2v2', value: 'auto' },
                                { label: 'Không, đá 2v1', value: 'off' },
                              ]
                        }
                      />
                    )}
                  </>
                )}

                {gameType === GAME_TYPES.POOL && (
                  <PoolSettings settings={currentSettings} patch={patch} />
                )}

                {gameType === GAME_TYPES.RICOCHET_TANKS && (
                  <>
                    <SettingGroup
                      label="Điểm thắng"
                      value={currentSettings.targetScore ?? 3}
                      onChange={(v) => patch({ targetScore: v })}
                      options={[
                        { label: '3 điểm', value: 3 },
                        { label: '5 điểm', value: 5 },
                      ]}
                    />
                    {canUse2v2 && (
                      <SettingGroup
                        label="Chế độ đấu"
                        value={currentSettings.teamMode || 'ffa'}
                        onChange={(v) => patch({ teamMode: v })}
                        options={[
                          { label: 'Hỗn chiến (FFA)', value: 'ffa' },
                          { label: 'Đội 2v2', value: '2v2' },
                        ]}
                      />
                    )}
                  </>
                )}
              </div>
            </div>
          )}

          {/* Players Ready Strip */}
          <div className={styles.readyGrid}>
            {playerEntries.map((p) => {
              const av = sanitizeAvatar(p.avatar);
              const ready = Boolean(readyStatus?.[p.id]);
              const isSelf = p.id === socketId;
              return (
                <div
                  key={p.id}
                  className={`${styles.playerCard} ${ready ? styles.playerReady : ''}`}
                >
                  <span className={styles.pAvatar} style={{ background: av.color }} aria-hidden="true">
                    {av.emoji}
                  </span>
                  <div className={styles.pInfo}>
                    <span className={styles.pName}>
                      {p.name} {isSelf ? '(Bạn)' : ''}
                    </span>
                    <span className={ready ? styles.statusReady : styles.statusWait}>
                      {ready ? 'Đã sẵn sàng' : 'Đang xem luật...'}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Primary & Switch-Game CTA Row */}
          <div className={styles.ctaRow}>
            <button
              type="button"
              className={styles.switchGameBtn}
              onClick={onBackToLobby}
            >
              ← Đổi game
            </button>
            <button
              type="button"
              className={`${styles.readyBtn} ${isMeReady ? styles.readyBtnActive : ''}`}
              onClick={() => onToggleReady(isMeReady)}
            >
              {isMeReady ? 'Đã sẵn sàng (Bấm để hủy)' : 'Sẵn sàng vào trận'}
            </button>
          </div>
        </div>
      </div>
    </GameShell>
  );
}
