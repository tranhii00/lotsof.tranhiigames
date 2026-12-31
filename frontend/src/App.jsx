import { Fragment, Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { GAME_META, GAME_TYPES, SOLO_GAMES } from './constants';
import { createSoloLoader } from './utils/soloLoad';
import { useGameSocket } from './hooks/useGameSocket';
import { useSoloGame } from './hooks/useSoloGame';
import { useRoomBack } from './hooks/useRoomBack';
import { RoomContext } from './state/RoomContext';
import { fetchTicket, livesInLobby, needsName, startAccount, syncIfChanged, takeLoginNote, useAccount, wasSignedIn } from './utils/account';
import { introduceAgain, inviteFriend, openFriends, tellDoing } from './utils/friends';
import { inApp } from './utils/inApp';
import { startDucking } from './utils/ducking';
import { markDoorUsed } from './utils/introSeen';
import { loadProfile } from './utils/profile';
import InAppCard from './components/InAppCard';
import ConnectionBanner from './components/ConnectionBanner';
import AudioControl from './components/AudioControl';
import FriendCalls from './components/FriendCalls';
import FrontDoor from './components/FrontDoor';
import HomeScreen from './components/HomeScreen';
import RoomScreen from './components/RoomScreen';
import RoomCall from './components/RoomCall';
import RulesReadyScreen from './components/RulesReadyScreen';
import GameScreen from './components/GameScreen';
import OthelloScreen from './components/OthelloScreen';
import SentenceScrambleScreen from './components/SentenceScrambleScreen';
import WordChainScreen from './components/WordChainScreen';
import EnglishWordBuilderScreen from './components/EnglishWordBuilderScreen';
import RicochetTanksScreen from './components/RicochetTanksScreen';
import Solo2048Screen from './components/Solo2048Screen';
import CountdownOverlay from './components/CountdownOverlay';
import Modal from './components/Modal';
import accountStyles from './components/AccountSheet.module.css';
import styles from './App.module.css';

const loginNote = takeLoginNote(); // Once per page load

// Three.js only downloads for people who actually open the 3D game
const loadSumoArena = () => import('./components/SumoArenaScreen');
const SumoArenaScreen = lazy(loadSumoArena);
const loadSoloSumo = () => import('./components/SoloSumoScreen');
const SoloSumoScreen = lazy(loadSoloSumo);
const loadBombArena = () => import('./components/BombArenaScreen');
const BombArenaScreen = lazy(loadBombArena);
const loadIceCream = () => import('./components/IceCreamScreen');
const IceCreamScreen = lazy(loadIceCream);
const loadSoloIce = () => import('./components/SoloIceScreen');
const SoloIceScreen = lazy(loadSoloIce);
const loadSoccer = () => import('./components/SoccerScreen');
const SoccerScreen = lazy(loadSoccer);
const loadPool = () => import('./components/PoolScreen');
const PoolScreen = lazy(loadPool);
const loadUno = () => import('./components/UnoScreen');
const UnoScreen = lazy(loadUno);
const loadArchers = () => import('./components/ArcherScreen');
const ArcherScreen = lazy(loadArchers);
const loadSoloArcher = () => import('./components/SoloArcherScreen');
const SoloArcherScreen = lazy(loadSoloArcher);
const loadTunnel = () => import('./components/TunnelScreen');
const TunnelScreen = lazy(loadTunnel);
const loadJungle = () => import('./components/JungleScreen');
const JungleScreen = lazy(loadJungle);
const loadSoloJungle = () => import('./components/SoloJungleScreen');
const SoloJungleScreen = lazy(loadSoloJungle);
const loadSoloTunnel = () => import('./components/SoloTunnelScreen');
const SoloTunnelScreen = lazy(loadSoloTunnel);
const loadLudo = () => import('./components/LudoScreen');
const LudoScreen = lazy(loadLudo);
const loadWalls = () => import('./components/WallScreen');
const WallScreen = lazy(loadWalls);
const loadSoloWalls = () => import('./components/SoloWallScreen');
const SoloWallScreen = lazy(loadSoloWalls);
const loadAlley = () => import('./components/AlleyScreen');
const AlleyScreen = lazy(loadAlley);
const loadSoloAlley = () => import('./components/SoloAlleyScreen');
const SoloAlleyScreen = lazy(loadSoloAlley);
const loadMoving = () => import('./components/MovingScreen');
const MovingScreen = lazy(loadMoving);
const loadSoloMoving = () => import('./components/SoloMovingScreen');
const SoloMovingScreen = lazy(loadSoloMoving);

const soloLoader = createSoloLoader(
  { sumo: loadSoloSumo, kem: loadSoloIce, archers: loadSoloArcher, lantern: loadSoloTunnel, walls: loadSoloWalls, jungle: loadSoloJungle, alley: loadSoloAlley, moving: loadSoloMoving }, // 2048 is part of the page
  {
    isOffline: () => navigator.onLine === false,
    isReachable: () => fetch('/', { method: 'HEAD', cache: 'no-store', signal: AbortSignal.timeout?.(5000) }).then((r) => r.ok, () => false),
  }
);

export default function App() {
  const {
    connStatus,
    screen,
    myName,
    myAvatar,
    setMyName,
    setMyAvatar,
    inviteRoomId,
    resuming,
    roomId,
    players,
    playersList,
    mePlayer,
    oppPlayer,
    socketId,
    settings,
    pendingAction,
    joinError,
    rulesGameType,
    readyStatus,
    showCountdown,
    countdownInfo,
    timerInfo,
    caro,
    othello,
    ss,
    wc,
    ewb,
    tank,
    sumo,
    bomb,
    soccer,
    ice,
    archers,
    tunnel,
    alley,
    moving,
    pool,
    uno,
    ludo,
    jungle,
    walls,
    chatMsgs,
    modal,
    reviewingBoard,
    choice,
    notice,
    teams,
    room,
    reconnectingPlayers,
    actions,
  } = useGameSocket();

  // Playing alone goes on inside the room, until a match with the others begins
  const inRoom = ['waiting', 'lobby', 'rules_ready'].includes(screen);
  const solo = useSoloGame(showCountdown || !(screen === 'menu' || inRoom));
  const playingSolo = Boolean(solo.game);
  const covered = showCountdown || (Boolean(modal) && !playingSolo); // A result or the countdown lies over the screen
  // What was played last in this room, for the next date
  const [lastGame, setLastGame] = useState('');
  useEffect(() => {
    if (screen === 'menu') setLastGame('');
    else if (GAME_META[screen]) setLastGame(screen);
  }, [screen]);
  // Out of the lobby into a room of my own, and what to do as soon as it is there: call a friend, or choose a game
  const account = useAccount();
  const [errand, setErrand] = useState(null); // { pub } | { game }
  const { createRoom, selectGame } = actions;
  const lobbyName = myName || account.user?.name || '';
  // Quick taps land before React has greyed out the button: without this each one would open its own room
  const openingRoom = useRef(false);
  useEffect(() => {
    if (!pendingAction) openingRoom.current = false;
  }, [pendingAction]);
  const openRoom = useCallback(
    (then = null) => {
      if (pendingAction || openingRoom.current) return;
      openingRoom.current = true;
      setErrand(then);
      createRoom(lobbyName, myAvatar);
    },
    [pendingAction, createRoom, lobbyName, myAvatar]
  );
  useEffect(() => {
    if (!errand || pendingAction) return;
    setErrand(null);
    if (screen !== 'waiting' || !roomId) return; // No server: the room is only on this device
    if (errand.pub) inviteFriend(errand.pub, roomId);
    if (errand.game) selectGame(errand.game);
  }, [errand, pendingAction, screen, roomId, selectGame]);
  const callFriend = useCallback((pub) => (roomId ? inviteFriend(pub, roomId) : openRoom({ pub })), [roomId, openRoom]);
  useRoomBack(screen !== 'menu');

  const roomValue = useMemo(() => ({ ...room, actions, covered, lastGame, callFriend, resting: inRoom && !covered }), [room, actions, covered, lastGame, callFriend, inRoom]);

  // The others in the room see that I am busy. Asked again after a reconnect, in case the server forgot.
  const toldSolo = room.players.find((p) => p.id === room.me)?.solo || null;
  const { tellSolo } = actions;
  useEffect(() => {
    if (roomId && screen !== 'menu' && connStatus === 'connected' && !room.spectating && toldSolo !== solo.game) tellSolo(solo.game);
  }, [roomId, screen, connStatus, room.spectating, toldSolo, solo.game, tellSolo]);

  // What I am doing, for the owner's page
  const doing = playingSolo ? `solo:${solo.game}` : GAME_META[screen] ? `${room.spectating ? 'watch:' : ''}${screen}` : screen === 'menu' ? '' : 'room';
  useEffect(() => {
    tellDoing(doing);
  }, [doing]);

  // ── Account ────────────────────────────────────────────────────
  useEffect(() => {
    startAccount();
  }, []);
  // The music steps back while somebody talks
  useEffect(() => {
    return startDucking();
  }, []);

  const [note, setNote] = useState(loginNote);
  useEffect(() => {
    if (!note) return undefined;
    const timer = setTimeout(() => setNote(null), 6000);
    return () => clearTimeout(timer);
  }, [note]);

  // Signed out from another device while I sit in a room: say so once. At the door the login button says it already
  const toldLoggedOut = useRef(false);
  const loggedOut = account.status === 'guest' && inRoom;
  useEffect(() => {
    if (!loggedOut || toldLoggedOut.current || !wasSignedIn()) return;
    toldLoggedOut.current = true;
    setNote({ ok: false, text: 'Bạn đã bị đăng xuất. Về trang đầu để đăng nhập lại nha.' });
  }, [loggedOut]);

  // The room learns which account I am, and that I signed out. Told again whenever it does not know.
  const myAccount = account.status === 'in' ? account.user.pub : null;
  const knownAccount = [...room.players, ...room.spectators].find((p) => p.id === room.me)?.acc || null;
  const { linkAccount } = actions;
  useEffect(() => {
    if (!roomId || screen === 'menu' || connStatus !== 'connected' || account.status === 'off' || myAccount === knownAccount) return undefined;
    if (!myAccount) {
      linkAccount(null);
      return undefined;
    }
    let here = true;
    fetchTicket(roomId, room.me).then(
      (ticket) => here && linkAccount(ticket),
      () => {} // Offline: this match simply is not remembered
    );
    return () => {
      here = false;
    };
  }, [roomId, screen, connStatus, account.status, myAccount, knownAccount, room.me, linkAccount]);

  // Friends: one connection as long as I am signed in. They hear of a new name once the account has saved it, not before
  const shownAs = account.status === 'in' ? account.told : '';
  useEffect(() => {
    if (shownAs) introduceAgain(shownAs);
  }, [shownAs]);
  useEffect(() => {
    if (!myAccount) return undefined;
    return openFriends();
  }, [myAccount]);

  // New stars are saved as soon as I come out of a game
  useEffect(() => {
    syncIfChanged();
  }, [solo.game]);

  // The account knew a newer name or character than this device
  useEffect(() => {
    if (account.rev === 0) return;
    const saved = loadProfile();
    setMyName(saved.name);
    setMyAvatar(saved.avatar);
  }, [account.rev, setMyName, setMyAvatar]);

  const [insideApp, setInsideApp] = useState(inApp);

  // With an account I live in the lobby: once past the door, every way out of a room or a game leads there
  const [pastDoor, setPastDoor] = useState(false);
  const enterLobby = useCallback(() => setPastDoor(true), []);
  const beenInside = Boolean(roomId || solo.game);
  useEffect(() => {
    if (!beenInside) return;
    markDoorUsed();
    setPastDoor(true);
  }, [beenInside]);
  const invitedIn = pendingAction === 'join' && Boolean(inviteRoomId); // Still on the way from the door to a friend
  const atHome = screen === 'menu' && !resuming && pastDoor && !invitedIn && livesInLobby(account);

  // Fetch the game's bundle while players read the rules so round 1 starts instantly
  useEffect(() => {
    if (rulesGameType === GAME_TYPES.SUMO_ARENA) loadSumoArena().catch(() => {});
    if (rulesGameType === GAME_TYPES.BOMB_ARENA) loadBombArena().catch(() => {});
    if (rulesGameType === GAME_TYPES.ICE_CREAM) loadIceCream().catch(() => {});
    if (rulesGameType === GAME_TYPES.HEAD_SOCCER) loadSoccer().catch(() => {});
    if (rulesGameType === GAME_TYPES.PUPPET_ARCHERS) loadArchers().catch(() => {});
    if (rulesGameType === GAME_TYPES.LANTERN_RUN) loadTunnel().catch(() => {});
    if (rulesGameType === GAME_TYPES.TRAP_ALLEY) loadAlley().catch(() => {});
    if (rulesGameType === GAME_TYPES.MOVING_HOUSE) loadMoving().catch(() => {});
    if (rulesGameType === GAME_TYPES.POOL) loadPool().catch(() => {});
    if (rulesGameType === GAME_TYPES.UNO) loadUno().catch(() => {});
    if (rulesGameType === GAME_TYPES.LUDO) loadLudo().catch(() => {});
    if (rulesGameType === GAME_TYPES.JUNGLE) loadJungle().catch(() => {});
    if (rulesGameType === GAME_TYPES.WALL_CHESS) loadWalls().catch(() => {});
  }, [rulesGameType]);

  // Fetched while I look around in the lobby or the room, so they still open when the network goes away
  const lookingAround = atHome || (screen === 'waiting' && Boolean(roomId));
  useEffect(() => {
    if (!lookingAround) return undefined;
    const timer = setTimeout(() => soloLoader.prefetch(), 1500);
    return () => clearTimeout(timer);
  }, [lookingAround]);

  const [soloProblem, setSoloProblem] = useState('');
  const openingSolo = useRef(false);
  const playSolo = async (id) => {
    if (openingSolo.current) return; // The second tap of a double tap, or another game while this one loads
    openingSolo.current = true;
    setSoloProblem('');
    const result = await soloLoader.open(id).finally(() => (openingSolo.current = false));
    if (result === 'open') solo.start(id);
    else if (result === 'offline') setSoloProblem('Game này chưa tải xong mà đang mất mạng. Chơi 2048 trước nha, có mạng lại là mở được.');
    else {
      window.history.replaceState({}, '', SOLO_GAMES.find((s) => s.id === id).hash); // The fresh page opens the game, still in this room
      window.location.reload();
    }
  };

  // Every screen begins at its top, wherever the one before was scrolled to
  useEffect(() => {
    window.scrollTo(0, 0); // Newer browsers return a promise, which React would take for the clean-up
  }, [screen, solo.game, atHome]);

  return (
    <RoomContext.Provider value={roomValue}>
    <div className={styles.appContainer}>
      {/* Single-player games need no server, so losing it is not worth a warning there */}
      {!playingSolo && !(inRoom && !roomId) && <ConnectionBanner status={connStatus} reconnectingPlayers={reconnectingPlayers} />}

      {screen === 'menu' && !playingSolo && !atHome && (
        <div className={styles.floatingAudioSlot}>
          <AudioControl />
        </div>
      )}

      {insideApp && screen === 'menu' && !playingSolo && !resuming && <InAppCard app={insideApp} onStay={() => setInsideApp(null)} />}
      {note && !(note.ok && screen === 'menu') && (
        <p className={accountStyles.toast} role="status">
          {note.text}
        </p>
      )}

      {myAccount && (
        <FriendCalls
          quiet={resuming || covered || (screen === 'menu' && needsName(account)) || !(playingSolo || inRoom || (screen === 'menu' && !pendingAction))}
          inMatch={covered || !(playingSolo || inRoom || screen === 'menu')}
          solo={solo.game}
          onExitSolo={solo.exit}
          name={myName}
          avatar={myAvatar}
        />
      )}

      {showCountdown && (
        <CountdownOverlay
          gameType={countdownInfo?.gameType || rulesGameType || screen}
          durationMs={countdownInfo?.durationMs || 2400}
          isRematch={countdownInfo?.isRematch}
          playersList={playersList}
          mePlayer={mePlayer}
          oppPlayer={oppPlayer}
        />
      )}

      {solo.game === '2048' && <Solo2048Screen onExit={solo.exit} />}
      {solo.game === 'sumo' && (
        <Suspense fallback={<div className={styles.loading3d}>Đang tải Sumo Rớt Đài...</div>}>
          <SoloSumoScreen myName={myName} myAvatar={myAvatar} onExit={solo.exit} />
        </Suspense>
      )}

      {solo.game === 'kem' && (
        <Suspense fallback={<div className={styles.loading3d}>Đang làm lạnh sân băng...</div>}>
          <SoloIceScreen myName={myName} myAvatar={myAvatar} onExit={solo.exit} />
        </Suspense>
      )}

      {solo.game === 'jungle' && (
        <Suspense fallback={<div className={styles.loading3d}>Đang vào rừng...</div>}>
          <SoloJungleScreen myName={myName} myAvatar={myAvatar} onExit={solo.exit} />
        </Suspense>
      )}

      {solo.game === 'archers' && (
        <Suspense fallback={<div className={styles.loading3d}>Đang dựng sân khấu rối...</div>}>
          <SoloArcherScreen avatar={myAvatar?.id || 'fox'} onExit={solo.exit} />
        </Suspense>
      )}

      {solo.game === 'lantern' && (
        <Suspense fallback={<div className={styles.loading3d}>Đang thắp đèn...</div>}>
          <SoloTunnelScreen avatar={myAvatar?.id || 'fox'} onExit={solo.exit} />
        </Suspense>
      )}

      {solo.game === 'walls' && (
        <Suspense fallback={<div className={styles.loading3d}>Đang lát sân gạch...</div>}>
          <SoloWallScreen myName={myName} myAvatar={myAvatar} onExit={solo.exit} />
        </Suspense>
      )}

      {solo.game === 'moving' && (
        <Suspense fallback={<div className={styles.loading3d}>Xe ba gác đang tới...</div>}>
          <SoloMovingScreen myName={myName} myAvatar={myAvatar} onExit={solo.exit} />
        </Suspense>
      )}

      {solo.game === 'alley' && (
        <Suspense fallback={<div className={styles.loading3d}>Đang dọn hẻm...</div>}>
          <SoloAlleyScreen myName={myName} myAvatar={myAvatar} onExit={solo.exit} />
        </Suspense>
      )}

      {playingSolo && inRoom && (
        <RoomCall
          key={solo.game}
          solo={solo.game}
          screen={screen}
          rulesGameType={rulesGameType}
          chatMsgs={chatMsgs}
          onJoin={(gameType) => {
            solo.exit();
            if (gameType) actions.selectGame(gameType);
          }}
        />
      )}

      {screen === 'menu' && !playingSolo && (resuming ? (
        <div className={styles.loading3d}>Đang vào lại phòng...</div>
      ) : atHome ? (
        <HomeScreen
          myName={myName}
          myAvatar={myAvatar}
          settings={settings}
          pendingAction={pendingAction}
          joinError={joinError}
          offline={connStatus === 'disconnected' || connStatus === 'reconnecting'}
          inviteRoomId={inviteRoomId}
          soloProblem={soloProblem}
          onCreateRoom={() => openRoom()}
          onJoinRoom={(rid) => actions.joinRoom(lobbyName, rid, myAvatar)}
          onClearError={actions.clearJoinError}
          onDismissInvite={actions.dismissInvite}
          onSelectGame={(game) => openRoom({ game })}
          onPlaySolo={playSolo}
        />
      ) : (
        <FrontDoor
          myName={myName}
          myAvatar={myAvatar}
          inviteRoomId={inviteRoomId}
          justSignedIn={Boolean(loginNote?.ok)}
          pendingAction={pendingAction}
          joinError={joinError}
          onIntroduce={actions.changeMe}
          onEnterLobby={enterLobby}
          onCreateRoom={actions.createRoom}
          onJoinRoom={actions.joinRoom}
          onClearError={actions.clearJoinError}
          onDismissInvite={actions.dismissInvite}
        />
      ))}

      {(screen === 'waiting' || screen === 'lobby') && !playingSolo && (
        <RoomScreen
          roomId={roomId}
          playersList={playersList}
          mePlayer={mePlayer}
          oppPlayer={oppPlayer}
          socketId={socketId}
          settings={settings}
          notice={notice}
          connecting={pendingAction === 'create'}
          chatMsgs={chatMsgs}
          onSelectGame={actions.selectGame}
          soloProblem={soloProblem}
          onPlaySolo={playSolo}
          onRetry={() => actions.createRoom(myName, myAvatar)}
          onChat={actions.sendChat}
          onLeave={actions.leaveRoom}
        />
      )}

      {screen === 'rules_ready' && rulesGameType && !playingSolo && (
        <RulesReadyScreen
          roomId={roomId}
          gameType={rulesGameType}
          readyStatus={readyStatus}
          teams={teams}
          settings={settings}
          players={players}
          playersList={playersList}
          mePlayer={mePlayer}
          oppPlayer={oppPlayer}
          socketId={socketId}
          chatMsgs={chatMsgs}
          onToggleReady={actions.toggleReady}
          onUpdateSettings={actions.updateSettings}
          onPickSoccer={actions.pickSoccer}
          onPickShoes={actions.pickShoes}
          onPickTeam={actions.pickTeam}
          onBackToLobby={actions.cancelGameSelect}
          onChat={actions.sendChat}
          onLeave={actions.leaveRoom}
        />
      )}

      <Fragment key={room.spectating ? 'watching' : 'playing'}>
      {screen === 'caro' && (
        <GameScreen
          roomId={roomId}
          caro={caro}
          players={players}
          mePlayer={mePlayer}
          oppPlayer={oppPlayer}
          socketId={socketId}
          timerInfo={timerInfo}
          chatMsgs={chatMsgs}
          settings={settings}
          onMove={actions.makeMove}
          onChat={actions.sendChat}
          onForfeit={actions.forfeitGame}
          onLeave={actions.leaveRoom}
        />
      )}

      {screen === 'othello' && (
        <OthelloScreen
          roomId={roomId}
          othello={othello}
          players={players}
          mePlayer={mePlayer}
          oppPlayer={oppPlayer}
          socketId={socketId}
          timerInfo={timerInfo}
          chatMsgs={chatMsgs}
          settings={settings}
          onMove={actions.makeOthelloMove}
          onClearPass={actions.clearOthelloPass}
          onChat={actions.sendChat}
          onForfeit={actions.forfeitGame}
          onLeave={actions.leaveRoom}
        />
      )}

      {screen === 'sentence_scramble' && (
        <SentenceScrambleScreen
          roomId={roomId}
          ss={ss}
          mePlayer={mePlayer}
          oppPlayer={oppPlayer}
          socketId={socketId}
          chatMsgs={chatMsgs}
          onSubmit={actions.submitSentence}
          onSkip={actions.skipSentence}
          onClearFeedback={actions.clearSentenceFeedback}
          onChat={actions.sendChat}
          onForfeit={actions.forfeitGame}
          onLeave={actions.leaveRoom}
        />
      )}

      {screen === 'word_chain' && (
        <WordChainScreen
          roomId={roomId}
          wc={wc}
          mePlayer={mePlayer}
          oppPlayer={oppPlayer}
          socketId={socketId}
          timerInfo={timerInfo}
          chatMsgs={chatMsgs}
          onSubmit={actions.submitWord}
          onChat={actions.sendChat}
          onForfeit={actions.forfeitGame}
          onLeave={actions.leaveRoom}
        />
      )}

      {screen === 'english_word_builder' && (
        <EnglishWordBuilderScreen
          roomId={roomId}
          ewb={ewb}
          mePlayer={mePlayer}
          oppPlayer={oppPlayer}
          socketId={socketId}
          timerInfo={timerInfo}
          chatMsgs={chatMsgs}
          onSubmitLetter={actions.submitEwbLetter}
          onSubmitWord={actions.submitEwbWord}
          onSkip={actions.skipEwb}
          onChat={actions.sendChat}
          onForfeit={actions.forfeitGame}
          onLeave={actions.leaveRoom}
        />
      )}

      {screen === 'ricochet_tanks' && (
        <RicochetTanksScreen
          roomId={roomId}
          tank={tank}
          players={players}
          playersList={playersList}
          mePlayer={mePlayer}
          oppPlayer={oppPlayer}
          socketId={socketId}
          chatMsgs={chatMsgs}
          onSendInput={actions.sendTankInput}
          onFire={actions.fireTank}
          onChat={actions.sendChat}
          onForfeit={actions.forfeitGame}
          onLeave={actions.leaveRoom}
        />
      )}

      {screen === 'sumo_arena' && (
        <Suspense fallback={<div className={styles.loading3d}>Đang tải đấu trường 3D...</div>}>
          <SumoArenaScreen
            roomId={roomId}
            sumo={sumo}
            players={players}
            playersList={playersList}
            mePlayer={mePlayer}
            oppPlayer={oppPlayer}
            socketId={socketId}
            chatMsgs={chatMsgs}
            onSendInput={actions.sendSumoInput}
            onDash={actions.sendSumoDash}
            onBrace={actions.sendSumoBrace}
            onThrow={actions.throwSumoSnow}
            onChat={actions.sendChat}
            onForfeit={actions.forfeitGame}
            onLeave={actions.leaveRoom}
          />
        </Suspense>
      )}

      {screen === 'bomb_arena' && (
        <Suspense fallback={<div className={styles.loading3d}>Đang tải sân đặt bom...</div>}>
          <BombArenaScreen
            roomId={roomId}
            bomb={bomb}
            players={players}
            playersList={playersList}
            mePlayer={mePlayer}
            oppPlayer={oppPlayer}
            socketId={socketId}
            chatMsgs={chatMsgs}
            onSendInput={actions.sendBombInput}
            onPlaceBomb={actions.placeBomb}
            onChat={actions.sendChat}
            onForfeit={actions.forfeitGame}
            onLeave={actions.leaveRoom}
          />
        </Suspense>
      )}

      {screen === 'ice_cream' && (
        <Suspense fallback={<div className={styles.loading3d}>Đang làm lạnh sân băng...</div>}>
          <IceCreamScreen
            roomId={roomId}
            ice={ice}
            playersList={playersList}
            mePlayer={mePlayer}
            oppPlayer={oppPlayer}
            socketId={socketId}
            chatMsgs={chatMsgs}
            onSendInput={actions.sendIceInput}
            onUseIce={actions.castIce}
            onChat={actions.sendChat}
            onForfeit={actions.forfeitGame}
            onLeave={actions.leaveRoom}
          />
        </Suspense>
      )}

      {screen === 'head_soccer' && (
        <Suspense fallback={<div className={styles.loading3d}>Đang tải sân bóng...</div>}>
          <SoccerScreen
            roomId={roomId}
            soccer={soccer}
            players={players}
            playersList={playersList}
            mePlayer={mePlayer}
            oppPlayer={oppPlayer}
            socketId={socketId}
            chatMsgs={chatMsgs}
            onSendInput={actions.sendSoccerInput}
            onChat={actions.sendChat}
            onForfeit={actions.forfeitGame}
            onLeave={actions.leaveRoom}
          />
        </Suspense>
      )}

      {screen === 'lantern_run' && (
        <Suspense fallback={<div className={styles.loading3d}>Đang thắp đèn...</div>}>
          <TunnelScreen
            roomId={roomId}
            tunnel={tunnel}
            players={players}
            playersList={playersList}
            mePlayer={mePlayer}
            oppPlayer={oppPlayer}
            socketId={socketId}
            chatMsgs={chatMsgs}
            onInput={actions.sendTunnelInput}
            onChat={actions.sendChat}
            onForfeit={actions.forfeitGame}
            onLeave={actions.leaveRoom}
          />
        </Suspense>
      )}

      {screen === 'trap_alley' && (
        <Suspense fallback={<div className={styles.loading3d}>Đang dọn hẻm...</div>}>
          <AlleyScreen
            roomId={roomId}
            alley={alley}
            players={players}
            playersList={playersList}
            mePlayer={mePlayer}
            oppPlayer={oppPlayer}
            socketId={socketId}
            chatMsgs={chatMsgs}
            onInput={actions.sendAlleyInput}
            onAction={actions.playAlley}
            onChat={actions.sendChat}
            onForfeit={actions.forfeitGame}
            onLeave={actions.leaveRoom}
          />
        </Suspense>
      )}

      {screen === 'moving_house' && (
        <Suspense fallback={<div className={styles.loading3d}>Xe ba gác đang tới...</div>}>
          <MovingScreen
            roomId={roomId}
            moving={moving}
            playersList={playersList}
            mePlayer={mePlayer}
            oppPlayer={oppPlayer}
            socketId={socketId}
            chatMsgs={chatMsgs}
            onSendInput={actions.sendMovingInput}
            onAct={actions.actMoving}
            onChat={actions.sendChat}
            onForfeit={actions.forfeitGame}
            onLeave={actions.leaveRoom}
          />
        </Suspense>
      )}

      {screen === 'puppet_archers' && (
        <Suspense fallback={<div className={styles.loading3d}>Đang dựng sân khấu rối...</div>}>
          <ArcherScreen
            roomId={roomId}
            archers={archers}
            players={players}
            playersList={playersList}
            mePlayer={mePlayer}
            oppPlayer={oppPlayer}
            socketId={socketId}
            chatMsgs={chatMsgs}
            onInput={actions.sendArcherInput}
            onShoot={actions.shootArrow}
            onBless={actions.pickBlessing}
            onChat={actions.sendChat}
            onForfeit={actions.forfeitGame}
            onLeave={actions.leaveRoom}
          />
        </Suspense>
      )}

      {screen === 'pool' && (
        <Suspense fallback={<div className={styles.loading3d}>Đang xếp bi lên bàn...</div>}>
          <PoolScreen
            roomId={roomId}
            pool={pool}
            players={players}
            playersList={playersList}
            mePlayer={mePlayer}
            oppPlayer={oppPlayer}
            socketId={socketId}
            chatMsgs={chatMsgs}
            onAim={actions.sendPoolAim}
            onShoot={actions.shootPool}
            onChat={actions.sendChat}
            onForfeit={actions.forfeitGame}
            onLeave={actions.leaveRoom}
          />
        </Suspense>
      )}

      {screen === 'uno' && (
        <Suspense fallback={<div className={styles.loading3d}>Đang chia bài...</div>}>
          <UnoScreen
            roomId={roomId}
            uno={uno}
            players={players}
            playersList={playersList}
            mePlayer={mePlayer}
            oppPlayer={oppPlayer}
            socketId={socketId}
            chatMsgs={chatMsgs}
            onAction={actions.playUno}
            onChat={actions.sendChat}
            onForfeit={actions.forfeitGame}
            onLeave={actions.leaveRoom}
          />
        </Suspense>
      )}

      {screen === 'jungle' && (
        <Suspense fallback={<div className={styles.loading3d}>Đang vào rừng...</div>}>
          <JungleScreen
            roomId={roomId}
            jungle={jungle}
            players={players}
            playersList={playersList}
            mePlayer={mePlayer}
            oppPlayer={oppPlayer}
            socketId={socketId}
            chatMsgs={chatMsgs}
            onMove={actions.playJungle}
            onChat={actions.sendChat}
            onForfeit={actions.forfeitGame}
            onLeave={actions.leaveRoom}
          />
        </Suspense>
      )}

      {screen === 'ludo' && (
        <Suspense fallback={<div className={styles.loading3d}>Đang bày bàn cờ...</div>}>
          <LudoScreen
            roomId={roomId}
            ludo={ludo}
            players={players}
            playersList={playersList}
            mePlayer={mePlayer}
            oppPlayer={oppPlayer}
            socketId={socketId}
            chatMsgs={chatMsgs}
            onAction={actions.playLudo}
            onChat={actions.sendChat}
            onForfeit={actions.forfeitGame}
            onLeave={actions.leaveRoom}
          />
        </Suspense>
      )}

      {screen === 'wall_chess' && (
        <Suspense fallback={<div className={styles.loading3d}>Đang lát sân gạch...</div>}>
          <WallScreen
            roomId={roomId}
            walls={walls}
            players={players}
            playersList={playersList}
            mePlayer={mePlayer}
            oppPlayer={oppPlayer}
            socketId={socketId}
            chatMsgs={chatMsgs}
            reviewing={reviewingBoard}
            onAction={actions.playWall}
            onChat={actions.sendChat}
            onForfeit={actions.forfeitGame}
            onLeave={actions.leaveRoom}
          />
        </Suspense>
      )}

      </Fragment>

      {/* News about the room waits until I am done playing alone */}
      {modal && !playingSolo && (
        <Modal
          title={modal.title}
          msg={modal.msg}
          detail={modal.detail}
          type={modal.type}
          roomClosed={modal.roomClosed}
          coop={modal.coop}
          canReviewBoard={modal.canReviewBoard}
          reviewingBoard={reviewingBoard}
          playersList={playersList}
          socketId={socketId}
          choice={choice}
          onRematch={actions.requestRematch}
          onBackToLobby={actions.requestLobby}
          onLeaveRoom={actions.leaveRoom}
          onToggleReview={actions.toggleReviewBoard}
        />
      )}
    </div>
    </RoomContext.Provider>
  );
}
