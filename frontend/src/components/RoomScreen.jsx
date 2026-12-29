import { useEffect, useState } from 'react';
import { GAME_CATEGORIES, GAME_META, MAX_PLAYERS, PLAYER_COLORS, SOLO_GAMES, soloGame } from '../constants';
import { useRoom } from '../state/RoomContext';
import { useFriends } from '../utils/friends';
import { fetchVersus, useAccount } from '../utils/account';
import Critter from './Critter';
import { useBond } from './FriendButton';
import { GameCard, SoloSection, summarizeSettings } from './GameLibrary';
import GameShell from './GameShell';
import InviteBar from './InviteBar';
import LobbyMenu from './LobbyMenu';
import MembersSheet from './MembersSheet';
import { InviteChips } from './OnlineFriends';
import PersonCard from './PersonCard';
import PlanButton from './PlanButton';
import VoiceBar from './VoiceBar';
import styles from './RoomScreen.module.css';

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

const ASKS = { none: 'Kết bạn', sent: 'Đã gửi lời mời', asksMe: 'Muốn kết bạn' };

/** bond: what is between this person and me. onOpen: their card, for everybody and not only for the host. */
function Seat({ index, free, player, isMe, away, showScore, versus, bond, onInvite, onOpen }) {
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
  const inside = (
    <>
      <span className={styles.figure}>
        <Critter kind={player.avatar?.id} color={color} size={62} cheer={isMe} />
        {onOpen && (
          <span className={styles.manage} aria-hidden="true">
            <svg viewBox="0 0 20 6" width="18" height="6" fill="currentColor">
              <circle cx="3" cy="3" r="2.2" />
              <circle cx="10" cy="3" r="2.2" />
              <circle cx="17" cy="3" r="2.2" />
            </svg>
          </span>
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
      {onOpen && ASKS[bond] && <span className={`${styles.ask} ${bond === 'asksMe' ? styles.askNow : ''}`}>{ASKS[bond]}</span>}
    </>
  );
  return (
    <li className={`${styles.seat} ${away ? styles.away : ''}`} style={{ '--seat': color }}>
      {onOpen ? (
        <button type="button" className={styles.personSeat} onClick={onOpen} aria-haspopup="dialog" title={`Xem ${player.name}`}>
          {inside}
        </button>
      ) : (
        inside
      )}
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
  const [looking, setLooking] = useState(null); // Whose card is open
  const [stopLooking] = useState(() => () => setLooking(null)); // The same function every time
  const bondWith = useBond();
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
        <LobbyMenu />
        <section className={styles.stage} aria-label="Người trong phòng">
          <ol className={`${styles.seats} ${seats.length > 4 ? styles.crowd : ''}`}>
            {seats.map(({ slot, free, player: p }) => (
              <Seat key={p?.id || slot} index={slot} free={free} player={p} isMe={p?.id === me} away={awayIds.includes(p?.id)} showScore={!alone} versus={p?.id === me ? null : versus[p?.acc]} bond={p ? bondWith(p.acc) : null} onInvite={roomId ? toInvite : null} onOpen={p && p.id !== me ? () => setLooking(p.id) : null} />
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
              <InviteChips />
            </div>
          )}
          {roomId && (
            <div className={styles.tools}>
              {(!alone || spectators.length > 0) && <VoiceBar />}
              {lastGame && [...playersList, ...spectators].some((p) => friends.some((f) => f.pub === p.acc)) && <PlanButton className={styles.members} />}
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
        {looking && <PersonCard key={looking} id={looking} versus={versus[playersList.find((p) => p.id === looking)?.acc]} onClose={stopLooking} />}

        {alone && <SoloSection text="Có người vào phòng là game báo, bấm một cái là chuyển sang chơi chung." problem={soloProblem} onPlay={onPlaySolo} />}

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
