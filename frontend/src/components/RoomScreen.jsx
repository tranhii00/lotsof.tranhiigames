import { useEffect, useMemo, useState } from 'react';
import { GAME_CATEGORIES, GAME_META, GAME_TYPES, MAX_PLAYERS, PLAYER_COLORS, SOLO_GAMES, soloGame } from '../constants';
import { ITEM_IDS, LEVELS as ALLEYS } from '../../shared/alleyRules.js';
import { LEVELS } from '../../shared/iceLevels.js';
import { POOL_MODE_INFO } from '../../shared/poolRules.js';
import { useRoom } from '../state/RoomContext';
import { useFriends } from '../utils/friends';
import { fetchVersus, useAccount } from '../utils/account';
import { FOES as ANIMALS, LESSONS, loadScore } from '../utils/jungleSolo';
import { loadArcher } from '../utils/archerStore';
import { loadBest } from '../utils/store2048';
import { TRACKS, loadLantern } from '../utils/tunnelStore';
import { FOES, loadWalls } from '../utils/wallStore';
import AccountButton from './AccountButton';
import Critter from './Critter';
import FriendsButton from './FriendsButton';
import GameShell from './GameShell';
import InviteBar from './InviteBar';
import MembersSheet from './MembersSheet';
import VoiceBar from './VoiceBar';
import styles from './RoomScreen.module.css';

// Drawn by scripts/make-covers.mjs, one picture per game
const COVERS = import.meta.glob('../assets/covers/*.webp', { eager: true, import: 'default' });
const coverOf = (name) => COVERS[`../assets/covers/${name}.webp`];

function summarizeSettings(gameType, s) {
  if (!s) return '';
  switch (gameType) {
    case GAME_TYPES.CARO:
      return '30s/lượt • Chặn 2 đầu';
    case GAME_TYPES.OTHELLO:
      return `Bàn ${s.boardSize === 6 ? '6×6' : '8×8'} • 30s/lượt`;
    case GAME_TYPES.SENTENCE_SCRAMBLE:
      return `Đích ${s.targetScore} câu`;
    case GAME_TYPES.WORD_CHAIN:
      return '10s/lượt • 3 HP';
    case GAME_TYPES.ENGLISH_WORD_BUILDER:
      return `Đích ${s.targetScore} điểm`;
    case GAME_TYPES.RICOCHET_TANKS:
      return `Đích ${s.targetScore}đ${s.teamMode === '2v2' ? ' • Đội 2v2' : ' • 1 HP • Item'}`;
    case GAME_TYPES.SUMO_ARENA:
      return `Đích ${s.targetScore}đ • ${s.teamMode === 'teams' ? `${s.teamCount} đội` : 'Sàn rụng dần'}`;
    case GAME_TYPES.BOMB_ARENA:
      return `Đích ${s.targetScore}đ • 5 loại đồ`;
    case GAME_TYPES.ICE_CREAM:
      if (s.mode === 'hunt') return `Hái & Bắt • ${s.turns} lượt`;
      return s.mode === 'ffa' ? 'Tranh trái cây • 3 sân' : `Vượt ải cùng nhau • ${s.levels} ải`;
    case GAME_TYPES.HEAD_SOCCER:
      return `${s.targetScore} bàn • ${s.matchS} giây`;
    case GAME_TYPES.LANTERN_RUN:
      return `${s.mode === 'last' ? `${s.targetScore} vòng • Ai trụ lâu nhất` : `${s.targetScore} đường đua`}${s.teamMode === 'teams' ? ` • ${s.teamCount} đội` : s.items && s.mode !== 'last' ? ' • 5 loại đồ' : ''}`;
    case GAME_TYPES.TRAP_ALLEY:
      return `Đích ${s.targetScore} xu • ${ITEM_IDS.length - 1} món đồ`;
    case GAME_TYPES.PUPPET_ARCHERS:
      return s.teamMode === 'coop' ? 'Cả nhóm vượt đợt' : `Đích ${s.targetScore} round${s.teamMode === '2v2' ? ' • Đội 2v2' : ''}`;
    case GAME_TYPES.POOL:
      return `${POOL_MODE_INFO[s.mode].name} • ${s.turnMs / 1000}s/cú`;
    case GAME_TYPES.JUNGLE:
      return `Bàn 7×9 • ${s.turnMs / 1000}s/lượt`;
    case GAME_TYPES.LUDO:
      return `${s.quick === false ? 'Truyền thống, 4 ngựa' : 'Ván nhanh, 2 ngựa'} • ${s.teamMode === '2v2' ? 'Đội 2v2' : s.mode === 'skill' ? 'Có phép' : 'Không phép'}`;
    case GAME_TYPES.WALL_CHESS:
      return `${s.mode === 'crown' ? 'Giành vương miện' : 'Chạy sang bờ'} • ${s.teamMode === '2v2' ? 'Đội 2v2' : `Bàn ${s.size}×${s.size}`}${s.hammer ? ' • Có búa' : ''}`;
    case GAME_TYPES.UNO:
      return `${s.mode === 'nomercy' ? 'No Mercy' : 'Cổ điển'} • ${s.teamMode === 'teams' ? `${s.teamCount} đội` : s.target ? `Đích ${s.target}đ` : '1 ván'}`;
    default:
      return '';
  }
}

const sum = (list) => list.reduce((a, b) => a + b, 0);

/** What each single-player game offers, and how far I got in it on this device. */
function soloInfo() {
  const lantern = sum(loadLantern().stars);
  const archer = loadArcher().stars;
  const best = loadBest();
  const walls = sum(loadWalls().stars);
  const jungle = sum(loadScore().stars);
  return {
    alley: { cover: GAME_TYPES.TRAP_ALLEY, accent: 'amber', text: 'Đặt bẫy vào hẻm rồi đua với máy, hoặc 2 người chung bàn phím.', chip: `${ALLEYS.length} màn, ${ITEM_IDS.length - 1} món đồ` },
    walls: { cover: GAME_TYPES.WALL_CHESS, accent: 'emerald', text: 'Đấu trí với 8 con thú, cắm rào bẻ đường, giải thế mê cung.', chip: walls ? `${walls}/${FOES.length * 3} sao` : `${FOES.length} đối thủ, từ dễ tới rất khó` },
    jungle: { cover: GAME_TYPES.JUNGLE, accent: 'emerald', text: 'Voi, Sư Tử, Hổ... và Chuột ăn được Voi. Vượt sông, vào hang là thắng.', chip: jungle ? `${jungle}/${ANIMALS.length * 3} sao` : `${ANIMALS.length} đối thủ và ${LESSONS.length} bài học` },
    lantern: { cover: GAME_TYPES.LANTERN_RUN, accent: 'amber', text: 'Đua với máy hoặc chạy vô tận trong lồng đèn khổng lồ.', chip: lantern ? `${lantern}/${TRACKS.length * 3} sao` : `${TRACKS.length} đường đua` },
    archers: { cover: GAME_TYPES.PUPPET_ARCHERS, accent: 'amber', text: 'Kéo cung, thả tên, hạ rối máy qua từng ải.', chip: sum(archer) ? `${sum(archer)}/${archer.length * 3} sao` : `${archer.length} ải và vô tận` },
    kem: { cover: GAME_TYPES.ICE_CREAM, accent: 'cyan', text: 'Hái trái cây, dựng băng chặn quái.', chip: `${LEVELS.length} ải, hoặc đấu với máy` },
    2048: { cover: 'solo_2048', accent: 'amber', text: 'Dồn các ô cùng số cho tới 2048.', chip: best ? `Kỷ lục ${best.toLocaleString('vi-VN')}` : 'Chơi lúc nào cũng được' },
  };
}

/** told: said on the picture after somebody touched a game they may not choose. wishedBy: who asked for this game. */
function GameCard({ cover, accent, title, text, chip, people, locked, readOnly, told, wishedBy, pressed, onClick }) {
  return (
    <button
      type="button"
      disabled={Boolean(locked)}
      aria-disabled={readOnly || undefined}
      aria-pressed={pressed}
      className={`${styles.gameCard} ${styles[`accent_${accent}`]} ${locked ? styles.gameCardLocked : ''} ${readOnly ? styles.readOnly : ''} ${wishedBy ? styles.wished : ''}`}
      onClick={onClick}
    >
      <span className={styles.coverWrap}>
        <img className={styles.cover} src={coverOf(cover)} alt="" width="640" height="360" loading="lazy" decoding="async" onError={(e) => (e.currentTarget.style.visibility = 'hidden')} />
        <span className={`${styles.people} ${told ? styles.told : ''}`} role={told ? 'status' : undefined}>
          {locked || told || people}
        </span>
        {wishedBy && <span className={styles.wish}>{wishedBy}</span>}
      </span>
      <span className={styles.cardBody}>
        <span className={styles.gameTitle}>{title}</span>
        <span className={styles.gameDesc}>{text}</span>
        <span className={styles.settingChip}>{chip}</span>
      </span>
    </button>
  );
}

/** Me against each of the others who has an account too: { [their code]: { wins, losses, draws } } */
function useVersus(players, me) {
  const { status } = useAccount();
  const [versus, setVersus] = useState({});
  const others = players
    .filter((p) => p.id !== me && p.acc)
    .map((p) => p.acc)
    .sort()
    .join(',');
  useEffect(() => {
    if (status !== 'in' || !others) return undefined;
    let here = true;
    fetchVersus(others.split(',')).then(
      (found) => here && setVersus(found),
      () => {}
    );
    return () => {
      here = false;
    };
  }, [status, others]);
  return status === 'in' ? versus : {};
}

function Seat({ index, free, player, isMe, away, showScore, versus, onInvite, onManage }) {
  const color = PLAYER_COLORS[index % PLAYER_COLORS.length];
  if (!player) {
    return (
      <li className={styles.seat} style={{ '--seat': color }}>
        <button type="button" className={styles.emptySeat} onClick={onInvite} disabled={!onInvite} aria-label={free > 1 ? `Còn ${free} ghế trống, bấm để mời` : 'Còn ghế trống, bấm để mời'}>
          <span className={styles.figure} aria-hidden="true">
            <span className={styles.plus}>+</span>
          </span>
          <span className={styles.seatName}>{free > 1 ? `Còn ${free} ghế` : 'Còn trống'}</span>
        </button>
      </li>
    );
  }
  const status = away
    ? ['Mất mạng, đang chờ']
    : player.solo && !isMe
      ? [`Đang chơi ${soloGame(player.solo)?.title ?? 'một mình'}`]
      : [player.role === 'host' ? '👑 Chủ phòng' : isMe ? 'Bạn' : '', showScore ? `${player.score || 0} trận thắng` : '', versus ? `Bạn ${versus.wins} – ${versus.losses}` : ''].filter(Boolean);
  return (
    <li className={`${styles.seat} ${away ? styles.away : ''}`} style={{ '--seat': color }}>
      <span className={styles.figure}>
        <Critter kind={player.avatar?.id} color={color} size={62} cheer={isMe} />
        {onManage && (
          <button type="button" className={styles.manage} onClick={onManage} aria-label={`Mời ${player.name} ra hoặc đưa làm chủ phòng`} title="Mời ra, đổi chủ phòng">
            <svg viewBox="0 0 20 6" width="18" height="6" fill="currentColor" aria-hidden="true">
              <circle cx="3" cy="3" r="2.2" />
              <circle cx="10" cy="3" r="2.2" />
              <circle cx="17" cy="3" r="2.2" />
            </svg>
          </button>
        )}
      </span>
      <span className={styles.seatName}>
        {player.name}
        {isMe ? ' (bạn)' : ''}
        {player.acc && (
          <span className={styles.known} title="Đã đăng nhập" role="img" aria-label="đã đăng nhập">
            ✓
          </span>
        )}
      </span>
      <span className={styles.seatStatus}>
        {status.map((part) => (
          <span key={part}>{part}</span>
        ))}
      </span>
    </li>
  );
}

/** The four seats of a small room as always; a bigger one shows its people and one more seat for all that are free. */
function seatsOf(playersList) {
  const slotOf = (p, i) => p.slotIndex ?? i;
  if (playersList.length < 4 && playersList.every((p, i) => slotOf(p, i) < 4)) {
    return Array.from({ length: 4 }, (_, slot) => ({ slot, free: 1, player: playersList.find((p, i) => slotOf(p, i) === slot) }));
  }
  const taken = playersList.map((player, i) => ({ slot: slotOf(player, i), player }));
  const free = MAX_PLAYERS - taken.length;
  if (free <= 0) return taken;
  const slots = new Set(taken.map((t) => t.slot));
  return [...taken, { slot: Array.from({ length: MAX_PLAYERS }, (_, i) => i).find((i) => !slots.has(i)), free }];
}

/** The room: who sits where, how to get friends in, and every game, for one person as well as for ten. */
export default function RoomScreen({ roomId, playersList = [], mePlayer, oppPlayer, socketId, settings, notice, connecting, chatMsgs, soloProblem, onSelectGame, onPlaySolo, onRetry, onChat, onLeave }) {
  const { me, isHost, spectators, spectating, awayIds, locked, wishes, lastGame, actions } = useRoom();
  const { friends } = useFriends();
  const [showMembers, setShowMembers] = useState(false);
  const { rev } = useAccount(); // Goes up when the account brought progress from another device
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const progress = useMemo(soloInfo, [rev]);
  const versus = useVersus(playersList, me);
  const [asked, setAsked] = useState(null); // The game a guest touched
  useEffect(() => {
    if (!asked) return undefined;
    const timer = setTimeout(() => setAsked(null), 2200);
    return () => clearTimeout(timer);
  }, [asked]);

  const count = playersList.length;
  const alone = count < 2;
  const host = playersList.find((p) => p.role === 'host');
  const mayChoose = alone || isHost;
  const full = count >= MAX_PLAYERS;
  const seats = seatsOf(playersList);
  const soloIds = new Set(SOLO_GAMES.map((s) => s.gameType));

  // A wish counts while the person is a guest here. By chance only a game comes up that everybody can play
  const fits = (gt) => count <= GAME_META[gt].maxPlayers;
  const wished = {}; // { [gameType]: names }
  for (const p of playersList) {
    const gt = wishes[p.id];
    if (p.role !== 'host' && GAME_META[gt]) (wished[gt] ||= []).push(p.id === me ? 'Bạn' : p.name);
  }
  const wishList = Object.entries(wished).sort((a, b) => b[1].length - a[1].length);
  // Several wishes: the draw decides between them, otherwise between all the games
  const drawFrom = wishList.length > 1 ? wishList.map(([gt]) => gt) : GAME_CATEGORIES.flatMap((c) => c.games).filter(fits);
  const drawGame = () => onSelectGame(drawFrom[Math.floor(Math.random() * drawFrom.length)]);

  const toInvite = () => document.getElementById('room-invite')?.scrollIntoView({ block: 'center', behavior: 'smooth' });

  const categories = (count > 2 ? [...GAME_CATEGORIES].sort((a, b) => (b.id === 'action') - (a.id === 'action')) : GAME_CATEGORIES)
    .map((c) => ({ ...c, games: alone ? c.games.filter((g) => !soloIds.has(g)) : c.games }))
    .filter((c) => c.games.length > 0);

  return (
    <GameShell
      title="Phòng"
      roomId={roomId}
      playersList={playersList}
      mePlayer={mePlayer}
      oppPlayer={oppPlayer}
      socketId={socketId}
      chatMsgs={chatMsgs}
      onChat={onChat}
      onLeave={onLeave}
      canForfeit={false}
      alone={alone && spectators.length === 0}
    >
      <div className={styles.container}>
        <section className={styles.stage} aria-label="Người trong phòng">
          <ol className={`${styles.seats} ${seats.length > 4 ? styles.crowd : ''}`}>
            {seats.map(({ slot, free, player: p }) => (
              <Seat key={p?.id || slot} index={slot} free={free} player={p} isMe={p?.id === me} away={awayIds.includes(p?.id)} showScore={!alone} versus={p?.id === me ? null : versus[p?.acc]} onInvite={roomId ? toInvite : null} onManage={isHost && p && p.id !== me ? () => setShowMembers(true) : null} />
            ))}
          </ol>
          {notice && (
            <p className={styles.notice} role="status">
              {notice}
              {!roomId && (
                <button type="button" onClick={onRetry} disabled={connecting}>
                  {connecting ? 'Đang nối...' : 'Thử lại'}
                </button>
              )}
            </p>
          )}
          {roomId && !full && (
            <div id="room-invite">
              <InviteBar roomId={roomId} />
            </div>
          )}
          {roomId && (
            <div className={styles.tools}>
              {(!alone || spectators.length > 0) && <VoiceBar />}
              <AccountButton className={styles.members} />
              <FriendsButton className={styles.members} />
              {lastGame && [...playersList, ...spectators].some((p) => friends.some((f) => f.pub === p.acc)) && <FriendsButton planning className={styles.members} />}
              {!spectating && count > 2 && (
                <button type="button" className={styles.members} onClick={() => actions.standUp()}>
                  Đứng dậy ngồi xem
                </button>
              )}
              <button type="button" className={styles.members} onClick={() => setShowMembers(true)}>
                {locked ? '🔒 ' : ''}
                {isHost ? '👑 Quản lý phòng' : 'Xem thành viên'}
                {spectators.length > 0 ? ` • ${spectators.length} người xem` : ''}
              </button>
            </div>
          )}
        </section>

        {showMembers && <MembersSheet onClose={() => setShowMembers(false)} />}

        {alone && (
          <section className={styles.section} aria-labelledby="solo-heading">
            <div className={styles.sectionHead}>
              <h2 id="solo-heading">Chơi ngay một mình</h2>
              <p>Có người vào phòng là game báo, bấm một cái là chuyển sang chơi chung.</p>
            </div>
            {soloProblem && (
              <p className={styles.notice} role="alert">
                {soloProblem}
              </p>
            )}
            <div className={`${styles.grid} ${styles.soloGrid}`}>
              {SOLO_GAMES.map((s) => (
                <GameCard key={s.id} {...progress[s.id]} title={s.title} people={s.gameType ? `1–${GAME_META[s.gameType].maxPlayers} người` : '1 người'} onClick={() => onPlaySolo(s.id)} />
              ))}
            </div>
          </section>
        )}

        <section className={styles.section} aria-labelledby="games-heading">
          <div className={styles.sectionHead}>
            <h2 id="games-heading">{alone ? 'Chơi với bạn bè' : isHost ? 'Chọn game cho cả phòng' : `Chờ ${host?.name || 'chủ phòng'} chọn game`}</h2>
            <p>
              {!alone
                ? isHost
                  ? 'Bạn là chủ phòng nên bạn chọn. Muốn người khác chọn thì đưa chủ phòng cho họ.'
                  : spectating
                    ? 'Bạn đang xem, chủ phòng chọn game cho cả nhóm.'
                    : 'Bấm vào game bạn muốn chơi, chủ phòng sẽ thấy tên bạn ở đó. Bấm lại là thôi.'
                : roomId
                  ? 'Chọn trước một game rồi gửi link, ai mở link là tới thẳng game đó.'
                  : 'Có mạng lại là chọn được.'}
            </p>
          </div>
          {!alone && (isHost || wishList.length > 0) && (
            <div className={styles.wishes}>
              {wishList.map(([gt, names]) =>
                isHost ? (
                  <button key={gt} type="button" onClick={() => onSelectGame(gt)}>
                    <strong>{GAME_META[gt].title}</strong> {names.join(', ')} xin chơi
                  </button>
                ) : (
                  <span key={gt}>
                    <strong>{GAME_META[gt].title}</strong> {names.join(', ')} xin chơi
                  </span>
                )
              )}
              {isHost && (
                <button type="button" className={styles.draw} onClick={drawGame}>
                  {wishList.length > 1 ? `Bốc thăm ${wishList.length} game được xin` : 'Bốc đại một game'}
                </button>
              )}
            </div>
          )}
          <div className={styles.categories}>
          {categories.map((cat) => (
            <div key={cat.id} className={`${styles.category} ${styles[`accent_${cat.accent}`]}`} style={{ '--n': Math.min(4, cat.games.length) }}>
              <h3>{cat.title}</h3>
              <div className={styles.grid}>
                {cat.games.map((gt) => {
                  const meta = GAME_META[gt];
                  const locks = roomId ? '' : 'Cần có mạng';
                  const some = count > meta.maxPlayers ? `${meta.maxPlayers} người chơi, ${count - meta.maxPlayers} người xem` : '';
                  return (
                    <GameCard
                      key={gt}
                      cover={gt}
                      accent={meta.accent}
                      title={meta.title}
                      text={meta.tagline}
                      chip={summarizeSettings(gt, settings?.[gt])}
                      people={some || (meta.maxPlayers > 2 ? `2–${meta.maxPlayers} người` : '2 người')}
                      locked={locks}
                      readOnly={!mayChoose && spectating}
                      told={asked === gt ? 'Chủ phòng mới chọn được' : ''}
                      wishedBy={!alone && wished[gt] ? `${wished[gt].join(', ')} xin chơi` : ''}
                      pressed={!mayChoose && !spectating ? wishes[me] === gt : undefined}
                      onClick={() => (mayChoose ? onSelectGame(gt) : spectating ? setAsked(gt) : actions.wishGame(gt))}
                    />
                  );
                })}
              </div>
            </div>
          ))}
          </div>
        </section>

        {!alone && (
          <section className={styles.aside} aria-label="Chơi riêng một mình">
            {soloProblem && (
              <p className={styles.notice} role="alert">
                {soloProblem}
              </p>
            )}
            <span>Chơi riêng trong lúc chờ:</span>
            {SOLO_GAMES.map((s) => (
              <button key={s.id} type="button" onClick={() => onPlaySolo(s.id)}>
                {s.title}
              </button>
            ))}
          </section>
        )}
      </div>
    </GameShell>
  );
}
