import { useCallback, useEffect } from 'react';
import { SUMO_MAPS } from '../../shared/sumoMaps.js';
import { CROWD } from '../../shared/protocol.js';
import { DEFAULT_SETTINGS, GAME_META, GAME_TYPES, sanitizeAvatar, soloGame } from '../constants';
import { LEVELS as ALLEYS } from '../../shared/alleyRules.js';
import { PERCHES } from '../../shared/archerData.js';
import { POOL_MODES, POOL_MODE_INFO } from '../../shared/poolRules.js';
import { ALLEY_PACE } from '../../shared/protocol.js';
import { HOUSES, HOUSE_COUNTS } from '../../shared/movingHouses.js';
import { houseSeconds } from '../../shared/movingWorld.js';
import { SOCCER_SKILLS, normalizePicks, usesBots } from '../../shared/soccerRules.js';
import { teamCountOf, teamProblem } from '../../shared/teams.js';
import { SHAPES, normalizeShoes } from '../../shared/tunnelRules.js';
import { useRoom } from '../state/RoomContext';
import { isUiFocused } from '../utils/uiFocus';
import GameShell from './GameShell';
import InviteBar from './InviteBar';
import SoccerPicks from './SoccerPicks';
import TeamPicker from './TeamPicker';
import TunnelShoes from './TunnelShoes';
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

/** Alone or in teams, for the games up to ten people. Every number of teams that fits so many players. */
function TeamCount({ gameType, settings, patch, count, alone = 'Mạnh ai nấy chơi' }) {
  if (count < 4) return null;
  const most = Math.min(5, Math.floor(count / 2));
  const name = (k) => {
    if (k === 2) return `2 đội ${Math.ceil(count / 2)}v${Math.floor(count / 2)}`;
    return count === k * 2 ? `${k} cặp` : `${k} đội`;
  };
  return (
    <SettingGroup
      label="Chế độ đấu"
      value={teamCountOf(gameType, settings, count)}
      onChange={(k) => patch(k ? { teamMode: 'teams', teamCount: k } : { teamMode: 'ffa' })}
      options={[{ label: alone, value: 0 }, ...Array.from({ length: most - 1 }, (_, i) => ({ label: name(i + 2), value: i + 2 }))]}
    />
  );
}

function SumoSettings({ settings, patch, count }) {
  const teams = teamCountOf(GAME_TYPES.SUMO_ARENA, settings, count) > 0;
  const many = count >= CROWD && !teams;
  const fresh = settings.play !== 'classic';
  return (
    <>
      <SettingGroup
        label="Luật"
        value={fresh ? settings.mode : 'classic'}
        onChange={(v) => patch(v === 'classic' ? { play: 'classic' } : { play: 'new', mode: v })}
        options={[
          { label: 'Trụ cuối', value: 'last' },
          { label: 'Giữ vương miện', value: 'crown' },
          { label: 'Cổ điển', value: 'classic', title: 'Đài băng phẳng, chỉ có nút HÚC' },
        ]}
      />
      {fresh && (
        <>
          <SettingGroup
            label="Đài"
            value={settings.map}
            onChange={(map) => patch({ map })}
            options={[{ label: '🎲 Đổi mỗi round', value: 'random' }, ...SUMO_MAPS.map((m) => ({ label: `${m.icon} ${m.name}`, value: m.id, title: m.hint }))]}
          />
          <SettingGroup label="Vật phẩm" value={settings.items} onChange={(items) => patch({ items })} options={[{ label: 'Có', value: true }, { label: 'Không', value: false }]} />
          <SettingGroup label="Biến cố từ round 2" value={settings.events} onChange={(events) => patch({ events })} options={[{ label: 'Có', value: true }, { label: 'Không', value: false }]} />
          <SettingGroup
            label="Thêm máy"
            value={settings.bots}
            onChange={(bots) => patch({ bots })}
            options={[{ label: 'Không', value: 0 }, ...[4, 6, 8].map((n) => ({ label: `Cho đủ ${n}`, value: n, disabled: n <= count }))]}
          />
        </>
      )}
      <TeamCount gameType={GAME_TYPES.SUMO_ARENA} settings={settings} patch={patch} count={count} alone="Mạnh ai nấy húc" />
      {many && (
        <SettingGroup
          label="Cách tính điểm"
          value={settings.crowdScore ?? 15}
          onChange={(crowdScore) => patch({ crowdScore })}
          options={[
            { label: 'Hạng, đủ 15đ', value: 15 },
            { label: 'Hạng, đủ 25đ', value: 25 },
            { label: 'Hạng, hết 5 round', value: 0 },
            { label: 'Trụ cuối +1đ', value: -1 },
          ]}
        />
      )}
      {(!many || settings.crowdScore === -1) && (
        <SettingGroup label="Điểm thắng" value={settings.targetScore ?? 3} onChange={(targetScore) => patch({ targetScore })} options={[3, 5].map((n) => ({ label: `${n} điểm`, value: n }))} />
      )}
      {teams && (
        <SettingGroup
          label="Húc trúng đồng đội"
          value={Boolean(settings.friendlyFire)}
          onChange={(friendlyFire) => patch({ friendlyFire })}
          options={[
            { label: 'Chỉ đẩy nhẹ', value: false },
            { label: 'Bay như thường', value: true },
          ]}
        />
      )}
    </>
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

const onOff = (label) => [
  { label: `Bật ${label}`, value: true },
  { label: 'Tắt', value: false },
];

function LudoSettings({ settings, patch, canUse2v2 }) {
  return (
    <>
      <SettingGroup
        label="Độ dài ván"
        value={settings.quick}
        onChange={(quick) => patch({ quick })}
        options={[
          { label: '⚡ Nhanh: 2 ngựa, 5–15 phút', value: true },
          { label: '🐎 Truyền thống: 4 ngựa, 15–90 phút', value: false },
        ]}
      />
      <SettingGroup
        label="Kiểu chơi"
        value={settings.mode}
        onChange={(mode) => patch({ mode })}
        options={[
          { label: 'Cổ điển', value: 'classic' },
          { label: '🎁 Có phép thuật', value: 'skill' },
        ]}
      />
      {canUse2v2 && (
        <SettingGroup
          label="Chế độ đấu"
          value={settings.teamMode}
          onChange={(teamMode) => patch({ teamMode })}
          options={[
            { label: 'Mạnh ai nấy chạy', value: 'ffa' },
            { label: 'Đội 2v2', value: '2v2' },
          ]}
        />
      )}
      <SettingGroup
        label="Thời gian mỗi lượt"
        value={settings.turnMs}
        onChange={(turnMs) => patch({ turnMs })}
        options={[10, 15, 25].map((n) => ({ label: `${n} giây`, value: n * 1000 }))}
      />
    </>
  );
}

function WallSettings({ settings, patch, canUse2v2 }) {
  return (
    <>
      <SettingGroup
        label="Kiểu chơi"
        value={settings.mode}
        onChange={(mode) => patch({ mode })}
        options={[
          { label: '🏁 Chạy sang bờ kia', value: 'race' },
          { label: '👑 Giành vương miện ở giữa', value: 'crown' },
        ]}
      />
      {canUse2v2 && (
        <SettingGroup
          label="Chế độ đấu"
          value={settings.teamMode}
          onChange={(teamMode) => patch({ teamMode })}
          options={[
            { label: 'Mạnh ai nấy chạy', value: 'ffa' },
            { label: 'Đội 2v2', value: '2v2' },
          ]}
        />
      )}
      <SettingGroup
        label="Bàn cờ"
        value={settings.size}
        onChange={(size) => patch({ size })}
        options={[
          { label: '9×9 (chuẩn)', value: 9 },
          { label: '7×7 (nhanh)', value: 7 },
        ]}
      />
      <SettingGroup label="Búa phá rào" value={settings.hammer} onChange={(hammer) => patch({ hammer })} options={[{ label: '🔨 Mỗi người 1 cái', value: true }, { label: 'Không', value: false }]} />
      <SettingGroup label="Hiện số bước còn lại" value={settings.guide} onChange={(guide) => patch({ guide })} options={[{ label: 'Hiện (dễ chơi)', value: true }, { label: 'Tự đếm (khó)', value: false }]} />
      <SettingGroup
        label="Thời gian mỗi lượt"
        value={settings.turnMs}
        onChange={(turnMs) => patch({ turnMs })}
        options={[20, 45, 90].map((n) => ({ label: `${n} giây`, value: n * 1000 }))}
      />
    </>
  );
}

function ArcherSettings({ settings, patch, canUse2v2 }) {
  return (
    <>
      <SettingGroup
        label="Chế độ đấu"
        value={settings.teamMode}
        onChange={(teamMode) => patch({ teamMode })}
        options={[
          { label: 'Mạnh ai nấy bắn', value: 'ffa' },
          ...(canUse2v2 ? [{ label: 'Đội 2v2', value: '2v2' }] : []),
          { label: 'Cả nhóm vượt đợt', value: 'coop' },
        ]}
      />
      {settings.teamMode !== 'coop' && (
        <SettingGroup label="Số round thắng" value={settings.targetScore} onChange={(targetScore) => patch({ targetScore })} options={[3, 5].map((n) => ({ label: `${n} round`, value: n }))} />
      )}
      <SettingGroup
        label="Chỗ đứng"
        value={settings.perch}
        onChange={(perch) => patch({ perch })}
        options={[{ label: '🎲 Mỗi round một kiểu', value: 'random' }, ...Object.entries(PERCHES).map(([id, p]) => ({ label: `${p.icon} ${p.name}`, value: id }))]}
      />
      <SettingGroup label="Gió" value={settings.wind} onChange={(wind) => patch({ wind })} options={onOff('gió')} />
      <SettingGroup label="Đèn trời có quà" value={settings.gifts} onChange={(gifts) => patch({ gifts })} options={onOff('quà')} />
    </>
  );
}

function AlleySettings({ settings, patch }) {
  return (
    <>
      <SettingGroup
        label="Màn"
        value={settings.level}
        onChange={(level) => patch({ level })}
        options={[{ label: '🎲 Ngẫu nhiên', value: 'random' }, ...ALLEYS.map((l, i) => ({ label: l.name, value: i }))]}
      />
      <SettingGroup label="Đích" value={settings.targetScore} onChange={(targetScore) => patch({ targetScore })} options={[12, 20, 30].map((n) => ({ label: `${n} xu`, value: n }))} />
      <SettingGroup
        label="Giờ đặt đồ"
        value={settings.pace}
        onChange={(pace) => patch({ pace })}
        options={[['quick', 'Gấp'], ['normal', 'Vừa'], ['slow', 'Thong thả']].map(([value, name]) => ({ label: `${name}, ${ALLEY_PACE[value].place} giây`, value }))}
      />
    </>
  );
}

function TunnelSettings({ settings, patch, count }) {
  const race = settings.mode !== 'last';
  return (
    <>
      <TeamCount gameType={GAME_TYPES.LANTERN_RUN} settings={settings} patch={patch} count={count} alone="Mạnh ai nấy chạy" />
      <SettingGroup
        label="Kiểu chơi"
        value={settings.mode}
        onChange={(mode) => patch({ mode })}
        options={[
          { label: '🏁 Đua về đích', value: 'race' },
          { label: '🏮 Ai trụ lâu nhất', value: 'last' },
        ]}
      />
      <SettingGroup label={race ? 'Số đường đua' : 'Số vòng'} value={settings.targetScore} onChange={(targetScore) => patch({ targetScore })} options={[1, 3, 5].map((n) => ({ label: `${n}`, value: n }))} />
      <SettingGroup
        label="Loại đèn"
        value={settings.shape}
        onChange={(shape) => patch({ shape })}
        options={[{ label: '🎲 Mỗi lần một kiểu', value: 'random' }, ...SHAPES.map((s, i) => ({ label: s.name, value: i }))]}
      />
      {race && (
        <SettingGroup
          label="Độ dài"
          value={settings.length}
          onChange={(length) => patch({ length })}
          options={[
            { label: 'Ngắn, 35 giây', value: 8 },
            { label: 'Vừa, 55 giây', value: 12 },
            { label: 'Dài, 80 giây', value: 18 },
          ]}
        />
      )}
      <SettingGroup label="Độ khó" value={settings.level} onChange={(level) => patch({ level })} options={['Dễ', 'Vừa', 'Khó'].map((label, value) => ({ label, value }))} />
      <SettingGroup label="Đèn nhỏ cho đồ" value={settings.items} onChange={(items) => patch({ items })} options={onOff('đồ')} />
    </>
  );
}

function UnoSettings({ settings, patch, count }) {
  const noMercy = settings.mode === 'nomercy';
  return (
    <>
      <SettingGroup
        label="Kiểu chơi"
        value={settings.mode}
        onChange={(mode) => patch({ mode, target: 0 })}
        options={[
          { label: '🃏 Cổ điển', value: 'classic' },
          { label: '💀 No Mercy (168 lá)', value: 'nomercy' },
        ]}
      />
      <TeamCount gameType={GAME_TYPES.UNO} settings={settings} patch={patch} count={count} alone="Mạnh ai nấy đánh" />
      {count >= CROWD && <SettingGroup label="Số lá mỗi người" value={settings.handSize ?? 7} onChange={(handSize) => patch({ handSize })} options={[7, 5].map((n) => ({ label: `${n} lá`, value: n }))} />}
      {!noMercy && (
        <>
          {count >= CROWD && (
            <SettingGroup
              label="Ôm quá 20 lá"
              value={settings.cap ?? 0}
              onChange={(cap) => patch({ cap })}
              options={[
                { label: 'Vẫn chơi tiếp', value: 0 },
                { label: 'Bị loại', value: 20 },
              ]}
            />
          )}
          <SettingGroup label="Cộng dồn +2/+4" value={settings.stack} onChange={(stack) => patch({ stack })} options={onOff('cộng dồn')} />
          <SettingGroup label="Luật 7–0" value={settings.sevenZero} onChange={(sevenZero) => patch({ sevenZero })} options={onOff('đổi bài')} />
        </>
      )}
      <SettingGroup label="Đánh lá giống hệt" value={settings.jumpIn} onChange={(jumpIn) => patch({ jumpIn, tuned: 'hand' })} options={onOff('cướp lượt')} />
      <SettingGroup
        label="Thắng khi"
        value={settings.target}
        onChange={(target) => patch({ target })}
        options={[0, ...(noMercy ? [500, 1000] : count >= CROWD ? [200, 300, 500] : [200, 500])].map((n) => ({ label: n ? `Đủ ${n} điểm` : 'Hết bài trước', value: n }))}
      />
      <SettingGroup
        label="Thời gian mỗi lượt"
        value={settings.turnMs}
        onChange={(turnMs) => patch({ turnMs, tuned: 'hand' })}
        options={[...new Set([...(count >= CROWD ? [10, 12, 15, 20] : [15, 20, 30]), settings.turnMs / 1000])].sort((a, b) => a - b).map((n) => ({ label: `${n} giây`, value: n * 1000 }))}
      />
    </>
  );
}

function MovingSettings({ settings, patch, count }) {
  const left = HOUSES.length - settings.start; // Starting late leaves fewer houses
  const seconds = (pace) => houseSeconds(HOUSES[settings.start], Math.max(2, count), pace);
  return (
    <>
      <SettingGroup label="Bắt đầu từ" value={settings.start} onChange={(start) => patch({ start })} options={HOUSES.map((h, value) => ({ label: `${value + 1}. ${h.name}`, value }))} />
      <SettingGroup
        label="Số căn nhà"
        value={HOUSE_COUNTS.find((n) => n >= Math.min(settings.houses, left)) ?? HOUSE_COUNTS[0]}
        onChange={(houses) => patch({ houses })}
        options={HOUSE_COUNTS.filter((n, i) => i === 0 || HOUSE_COUNTS[i - 1] < left).map((n) => ({ label: `${Math.min(n, left)} căn`, value: n }))}
      />
      <SettingGroup
        label="Thời gian"
        value={settings.pace}
        onChange={(pace) => patch({ pace })}
        options={[
          { label: 'Thong thả', value: 'easy' },
          { label: 'Vừa', value: 'normal' },
          { label: 'Gấp rút', value: 'hard' },
        ].map((o) => ({ ...o, title: `Căn đầu tiên: ${seconds(o.value)} giây` }))}
      />
    </>
  );
}

function IceSettings({ settings, patch, count }) {
  return (
    <>
      <SettingGroup
        label="Kiểu chơi"
        value={settings.mode}
        onChange={(mode) => patch({ mode })}
        options={[
          { label: '🤝 Vượt ải cùng nhau', value: 'coop' },
          { label: '🏃 Đội Hái – Đội Bắt', value: 'hunt' },
          { label: '🍓 Tranh trái cây', value: 'ffa' },
        ]}
      />
      {settings.mode === 'coop' && (
        <>
          <SettingGroup
            label="Số ải"
            value={settings.levels}
            onChange={(levels) => patch({ levels })}
            options={[4, 8].map((n) => ({ label: `${n} ải`, value: n }))}
          />
          <SettingGroup
            label="Số tim của cả nhóm"
            value={settings.hearts}
            onChange={(hearts) => patch({ hearts })}
            options={[3, 5].map((n) => ({ label: `${n} tim`, value: n }))}
          />
        </>
      )}
      {settings.mode === 'hunt' && (
        <>
          <SettingGroup
            label="Số lượt"
            value={settings.turns}
            onChange={(turns) => patch({ turns })}
            options={[
              { label: 'Mỗi đội hái 1 lượt', value: 2 },
              { label: 'Mỗi đội hái 2 lượt', value: 4 },
            ]}
          />
          {count === 2 && (
            <SettingGroup
              label="Máy chơi cùng"
              value={settings.bots}
              onChange={(bots) => patch({ bots })}
              options={[
                { label: 'Không, 1 đấu 1', value: 'auto' },
                { label: 'Mỗi đội thêm 1 máy', value: 'on' },
              ]}
            />
          )}
        </>
      )}
    </>
  );
}

export default function RulesReadyScreen({
  roomId,
  gameType,
  readyStatus,
  teams = {},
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
  onPickShoes,
  onPickTeam,
  onBackToLobby,
  onChat,
  onLeave,
}) {
  const { isHost, spectating, seat, spectators, actions } = useRoom();
  const people = playersList.length || Object.keys(players || {}).length;
  const meta = GAME_META[gameType];
  const currentSettings = settings?.[gameType] || DEFAULT_SETTINGS[gameType] || {};
  const rules = meta ? meta.getRules(currentSettings, people) : [];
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
    gameType === GAME_TYPES.ICE_CREAM ||
    gameType === GAME_TYPES.PUPPET_ARCHERS ||
    gameType === GAME_TYPES.LANTERN_RUN ||
    gameType === GAME_TYPES.TRAP_ALLEY ||
    gameType === GAME_TYPES.MOVING_HOUSE ||
    gameType === GAME_TYPES.POOL ||
    gameType === GAME_TYPES.UNO ||
    gameType === GAME_TYPES.JUNGLE ||
    gameType === GAME_TYPES.WALL_CHESS ||
    gameType === GAME_TYPES.LUDO;

  const ids = playerEntries.map((p) => p.id);
  const alone = ids.length < 2; // The game is chosen, the friend still has to come
  const teamCount = teamCountOf(gameType, currentSettings, ids.length);
  const hasTeams = teamCount > 0;
  const problem = hasTeams ? teamProblem(ids, teams, teamCount) : null;
  const isSoccer = gameType === GAME_TYPES.HEAD_SOCCER;
  const picks = isSoccer ? normalizePicks(ids, currentSettings.picks) : null;
  const iceBots = gameType === GAME_TYPES.ICE_CREAM && (ids.length === 3 || (ids.length < 4 && currentSettings.bots === 'on'));
  const isArchers = gameType === GAME_TYPES.PUPPET_ARCHERS;
  const canReady = !spectating && !problem && !alone;
  const toggleReady = useCallback(() => {
    if (canReady) onToggleReady(isMeReady);
  }, [canReady, isMeReady, onToggleReady]);

  // Enter key toggles Ready when not focused on an input or button
  useEffect(() => {
    const onKey = (e) => {
      // Not while the key is held down, and not through an open window or the chat
      if (e.key === 'Enter' && !e.repeat && !isUiFocused() && document.activeElement?.tagName !== 'BUTTON') {
        toggleReady();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [toggleReady]);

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
      alone={alone && spectators.length === 0}
    >
      <div className={`${styles.container} ${styles[`accent_${meta.accent}`] || ''}`}>
        <div className={styles.topRow}>
          {!isHost && (
            <span className={styles.hostNote}>👑 {playerEntries.find((p) => p.role === 'host')?.name || 'Chủ phòng'} chọn game</span>
          )}
          <span className={styles.badge}>{meta.badge}</span>
        </div>

        <div className={styles.mainCard}>
          <div className={styles.header}>
            <div>
              <h1 className={styles.title}>{meta.title}</h1>
              <p className={styles.tagline}>{meta.tagline}</p>
            </div>
          </div>

          {alone && (
            <div className={styles.invite}>
              <p>Chờ thêm người nữa là chơi được. Ai mở link này cũng tới thẳng đây.</p>
              <InviteBar roomId={roomId} />
            </div>
          )}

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

          {hasTeams && (
            <div className={styles.section}>
              <div className={styles.sectionHeader}>
                <h2 className={styles.sectionTitle}>Chọn đội</h2>
                <span className={styles.hostNote}>
                  {isHost && ids.length > 2 ? 'Bấm ⇄ để chuyển người khác' : 'Đổi qua lại thoải mái'}
                </span>
              </div>
              <TeamPicker
                playersList={playerEntries}
                teams={teams}
                socketId={socketId}
                isHost={isHost}
                readyStatus={readyStatus}
                problem={problem}
                teamCount={teamCount}
                bots={iceBots || (isSoccer && usesBots(currentSettings.bots, ids.length)) ? 2 : 0}
                badgeOf={isSoccer ? (id) => <span title={SOCCER_SKILLS[picks[id].skill].name}>{SOCCER_SKILLS[picks[id].skill].icon}</span> : null}
                onPick={onPickTeam}
                onShuffle={actions.shuffleTeams}
              />
            </div>
          )}

          {isSoccer && !spectating && (
            <div className={styles.section}>
              <h2 className={styles.sectionTitle}>Skill của bạn</h2>
              <SoccerPicks skill={picks[socketId]?.skill} onPick={onPickSoccer} />
            </div>
          )}

          {gameType === GAME_TYPES.LANTERN_RUN && !spectating && (
            <div className={styles.section}>
              <h2 className={styles.sectionTitle}>Đôi hài của bạn</h2>
              <TunnelShoes {...normalizeShoes(ids, currentSettings.picks)[socketId]} onPick={onPickShoes} />
            </div>
          )}

          {/* Minimal Essential Room Settings (only shown for games with active choices) */}
          {hasSettings && !spectating && (
            <div className={styles.section}>
              <div className={styles.sectionHeader}>
                <h2 className={styles.sectionTitle}>Cài đặt trận đấu</h2>
                <span className={styles.hostNote}>
                  {alone ? 'Chỉnh trước trong lúc chờ' : playerEntries.length > 2 ? 'Mọi người đều có thể tùy chỉnh' : 'Cả hai đều có thể tùy chỉnh'}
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

                {gameType === GAME_TYPES.SUMO_ARENA && <SumoSettings settings={currentSettings} patch={patch} count={ids.length} />}
                {gameType === GAME_TYPES.BOMB_ARENA && (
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
                    {!alone && playerEntries.length < 4 && (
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

                {gameType === GAME_TYPES.ICE_CREAM && (
                  <IceSettings settings={currentSettings} patch={patch} count={playerEntries.length} />
                )}

                {gameType === GAME_TYPES.POOL && (
                  <PoolSettings settings={currentSettings} patch={patch} />
                )}

                {gameType === GAME_TYPES.LANTERN_RUN && <TunnelSettings settings={currentSettings} patch={patch} count={ids.length} />}
                {gameType === GAME_TYPES.TRAP_ALLEY && <AlleySettings settings={currentSettings} patch={patch} />}
                {gameType === GAME_TYPES.MOVING_HOUSE && <MovingSettings settings={currentSettings} patch={patch} count={ids.length} />}
                {isArchers && <ArcherSettings settings={currentSettings} patch={patch} canUse2v2={canUse2v2} />}
                {gameType === GAME_TYPES.JUNGLE && (
                  <SettingGroup
                    label="Thời gian mỗi lượt"
                    value={currentSettings.turnMs}
                    onChange={(turnMs) => patch({ turnMs })}
                    options={[20, 30, 60].map((n) => ({ label: `${n} giây`, value: n * 1000 }))}
                  />
                )}
                {gameType === GAME_TYPES.LUDO && <LudoSettings settings={currentSettings} patch={patch} canUse2v2={canUse2v2} />}
                {gameType === GAME_TYPES.WALL_CHESS && <WallSettings settings={currentSettings} patch={patch} canUse2v2={canUse2v2} />}
                {gameType === GAME_TYPES.UNO && <UnoSettings settings={currentSettings} patch={patch} count={ids.length} />}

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
          <div className={`${styles.readyGrid} ${playerEntries.length > 4 ? styles.crowd : ''}`}>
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
                      {ready ? 'Đã sẵn sàng' : p.solo ? `Đang chơi ${soloGame(p.solo)?.title ?? 'game khác'} một mình` : 'Đang xem luật...'}
                    </span>
                  </div>
                </div>
              );
            })}
            {alone && <div className={`${styles.playerCard} ${styles.emptySeat}`}>Ghế trống, chờ người vào</div>}
          </div>

          {spectators.length > 0 && (
            <p className={styles.watchers}>👁 Đang xem: {spectators.map((s) => (s.wantsSeat ? `${s.name} (chờ ghế)` : s.name)).join(', ')}</p>
          )}
          {!spectating && ids.length > 2 && (
            <button type="button" className={styles.standBtn} onClick={() => actions.standUp()}>
              Đứng dậy ngồi xem
            </button>
          )}

          {/* Primary & Switch-Game CTA Row */}
          <div className={styles.ctaRow}>
            {spectating ? (
              <button type="button" className={styles.readyBtn} aria-pressed={seat?.free ? undefined : seat?.wanted} onClick={() => actions.takeSeat(seat?.free || !seat?.wanted)}>
                {seat?.free ? 'Vào chơi luôn' : seat?.wanted ? '✓ Đang chờ ghế, có chỗ là vào (Bấm để thôi)' : 'Đủ người rồi. Bấm để chờ ghế trống'}
              </button>
            ) : (
              <>
                {isHost && (
                  <button type="button" className={styles.switchGameBtn} onClick={onBackToLobby}>
                    ← Menu game
                  </button>
                )}
                <button
                  type="button"
                  className={`${styles.readyBtn} ${isMeReady ? styles.readyBtnActive : ''}`}
                  disabled={!canReady}
                  onClick={toggleReady}
                >
                  {alone ? 'Chờ thêm 1 người' : problem ? (teamCount > 2 ? 'Các đội chưa cân' : 'Hai đội chưa cân') : isMeReady ? 'Đã sẵn sàng (Bấm để hủy)' : 'Sẵn sàng vào trận'}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </GameShell>
  );
}
