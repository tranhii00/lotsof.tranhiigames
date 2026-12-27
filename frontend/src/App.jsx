import { Fragment, Suspense, lazy, useEffect, useMemo } from 'react';
import { GAME_TYPES } from './constants';
import { useGameSocket } from './hooks/useGameSocket';
import { useSoloGame } from './hooks/useSoloGame';
import { RoomContext } from './state/RoomContext';
import ConnectionBanner from './components/ConnectionBanner';
import AudioControl from './components/AudioControl';
import MenuScreen from './components/MenuScreen';
import WaitingScreen from './components/WaitingScreen';
import LobbyScreen from './components/LobbyScreen';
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
import styles from './App.module.css';

// Three.js only downloads for people who actually open the 3D game
const loadSumoArena = () => import('./components/SumoArenaScreen');
const SumoArenaScreen = lazy(loadSumoArena);
const loadBombArena = () => import('./components/BombArenaScreen');
const BombArenaScreen = lazy(loadBombArena);
const loadIceCream = () => import('./components/IceCreamScreen');
const IceCreamScreen = lazy(loadIceCream);
const SoloIceScreen = lazy(() => import('./components/SoloIceScreen'));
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
const SoloTunnelScreen = lazy(() => import('./components/SoloTunnelScreen'));
const loadJungle = () => import('./components/JungleScreen');
const JungleScreen = lazy(loadJungle);
const SoloJungleScreen = lazy(() => import('./components/SoloJungleScreen'));
const loadLudo = () => import('./components/LudoScreen');
const LudoScreen = lazy(loadLudo);

export default function App() {
  const {
    connStatus,
    screen,
    myName,
    setMyName,
    myAvatar,
    setMyAvatar,
    inviteRoomId,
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
    pool,
    uno,
    ludo,
    jungle,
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
  const roomValue = useMemo(() => ({ ...room, actions }), [room, actions]);

  // AudioControl lives in GameShell header on Lobby/Rules/Games, and floats cleanly top-right on Menu/Waiting
  const solo = useSoloGame(screen !== 'menu');
  const playingSolo = Boolean(solo.game);
  const showFloatingAudio = (screen === 'menu' && !playingSolo) || screen === 'waiting';

  // Fetch the game's bundle while players read the rules so round 1 starts instantly
  useEffect(() => {
    if (rulesGameType === GAME_TYPES.SUMO_ARENA) loadSumoArena().catch(() => {});
    if (rulesGameType === GAME_TYPES.BOMB_ARENA) loadBombArena().catch(() => {});
    if (rulesGameType === GAME_TYPES.ICE_CREAM) loadIceCream().catch(() => {});
    if (rulesGameType === GAME_TYPES.HEAD_SOCCER) loadSoccer().catch(() => {});
    if (rulesGameType === GAME_TYPES.PUPPET_ARCHERS) loadArchers().catch(() => {});
    if (rulesGameType === GAME_TYPES.LANTERN_RUN) loadTunnel().catch(() => {});
    if (rulesGameType === GAME_TYPES.POOL) loadPool().catch(() => {});
    if (rulesGameType === GAME_TYPES.UNO) loadUno().catch(() => {});
    if (rulesGameType === GAME_TYPES.LUDO) loadLudo().catch(() => {});
    if (rulesGameType === GAME_TYPES.JUNGLE) loadJungle().catch(() => {});
  }, [rulesGameType]);

  return (
    <RoomContext.Provider value={roomValue}>
    <div className={styles.appContainer}>
      {/* Single-player games need no server, so losing it is not worth a warning there */}
      {!playingSolo && <ConnectionBanner status={connStatus} reconnectingPlayers={reconnectingPlayers} />}

      {showFloatingAudio && (
        <div className={styles.floatingAudioSlot}>
          <AudioControl />
        </div>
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

      {screen === 'menu' && !playingSolo && (
        <MenuScreen
          myName={myName}
          myAvatar={myAvatar}
          inviteRoomId={inviteRoomId}
          pendingAction={pendingAction}
          joinError={joinError}
          onCreateRoom={actions.createRoom}
          onJoinRoom={actions.joinRoom}
          onClearError={actions.clearJoinError}
          onDismissInvite={actions.dismissInvite}
          onPlaySolo={(game, name, avatar) => {
            // The menu goes away: keep what was typed there
            setMyName(name);
            setMyAvatar(avatar);
            solo.start(game);
          }}
        />
      )}

      {screen === 'waiting' && (
        <WaitingScreen
          myName={mePlayer?.name || myName}
          myAvatar={mePlayer?.avatar || myAvatar}
          roomId={roomId}
          notice={notice}
          onCancel={actions.cancelWait}
        />
      )}

      {screen === 'lobby' && (
        <LobbyScreen
          roomId={roomId}
          playersList={playersList}
          mePlayer={mePlayer}
          oppPlayer={oppPlayer}
          socketId={socketId}
          settings={settings}
          chatMsgs={chatMsgs}
          onSelectGame={actions.selectGame}
          onChat={actions.sendChat}
          onLeave={actions.leaveRoom}
        />
      )}

      {screen === 'rules_ready' && rulesGameType && (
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
          onPickArcher={actions.pickArcher}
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

      </Fragment>

      {modal && (
        <Modal
          title={modal.title}
          msg={modal.msg}
          detail={modal.detail}
          type={modal.type}
          roomClosed={modal.roomClosed}
          canReviewBoard={modal.canReviewBoard}
          reviewingBoard={reviewingBoard}
          playersList={playersList}
          socketId={socketId}
          rejoinId={modal.rejoinId}
          choice={choice}
          onRejoin={actions.rejoinRoom}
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
