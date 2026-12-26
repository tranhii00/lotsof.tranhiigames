import { useState, useEffect, useCallback, useReducer, useRef } from 'react';
import { socket } from '../socket';
import { EVENTS, GAME_TYPES, sanitizeAvatar } from '../constants';
import { buildResultModal, createInitialState, gameReducer } from '../state/gameReducer';
import { loadProfile, saveProfile } from '../utils/profile';
import { sfx } from '../utils/sfx';

function readInviteRoomFromUrl() {
  try {
    const params = new URLSearchParams(window.location.search);
    const code = (params.get('room') || '').trim().toUpperCase();
    return /^[A-Z0-9]{6}$/.test(code) ? code : '';
  } catch {
    return '';
  }
}

function clearInviteQueryParam() {
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.has('room')) {
      url.searchParams.delete('room');
      window.history.replaceState({}, '', url.pathname + url.search + url.hash);
    }
  } catch {
    // ignore
  }
}

export function useGameSocket() {
  const [state, dispatch] = useReducer(gameReducer, undefined, createInitialState);
  const [inviteRoomId, setInviteRoomId] = useState(readInviteRoomFromUrl);
  const [myName, setMyName] = useState(() => loadProfile().name);
  const [myAvatar, setMyAvatar] = useState(() => loadProfile().avatar);

  const timersRef = useRef(new Set());
  const caroSymbolRef = useRef(null);
  caroSymbolRef.current = state.caro.symbol;
  const othelloColorRef = useRef(null);
  othelloColorRef.current = state.othello.myColor;

  const scheduleTimeout = useCallback((fn, ms) => {
    const id = setTimeout(() => {
      timersRef.current.delete(id);
      fn();
    }, ms);
    timersRef.current.add(id);
    return id;
  }, []);

  const clearAllTimers = useCallback(() => {
    for (const id of timersRef.current) clearTimeout(id);
    timersRef.current.clear();
  }, []);

  useEffect(() => {
    try {
      localStorage.removeItem('caroName');
      localStorage.removeItem('caroAvatar');
      localStorage.removeItem('cf_active_host_room');
    } catch {
      // ignore
    }

    const myId = socket.id;
    socket.connect();

    socket.on('connect', () => dispatch({ type: 'CONN_STATUS', status: 'connected' }));
    socket.on('disconnect', () => dispatch({ type: 'CONN_STATUS', status: 'disconnected' }));
    socket.on('reconnect_attempt', () => dispatch({ type: 'CONN_STATUS', status: 'reconnecting' }));
    socket.on('reconnect', () => dispatch({ type: 'CONN_STATUS', status: 'connected' }));

    socket.on(EVENTS.ROOM_CREATED, (payload) => {
      clearAllTimers();
      clearInviteQueryParam();
      setInviteRoomId('');
      dispatch({ type: 'ROOM_CREATED', payload });
    });

    socket.on(EVENTS.JOIN_ERROR, (msg) => {
      dispatch({ type: 'SET_JOIN_ERROR', error: msg });
    });

    socket.on(EVENTS.ROOM_READY, (payload) => {
      clearAllTimers();
      clearInviteQueryParam();
      setInviteRoomId('');
      dispatch({ type: 'ROOM_READY', payload, myId });
    });

    socket.on(EVENTS.PLAYER_JOINED, (payload) => {
      dispatch({ type: 'PLAYER_JOINED', payload, myId });
      sfx.playChat();
    });

    socket.on(EVENTS.PLAYER_LEFT, (payload) => {
      dispatch({ type: 'PLAYER_LEFT', payload, myId });
    });

    socket.on(EVENTS.RETURNED_TO_LOBBY, (payload) => {
      clearAllTimers();
      dispatch({ type: 'RETURNED_TO_LOBBY', payload, myId });
    });

    socket.on(EVENTS.ROOM_STATE_SYNC, (payload) => {
      clearAllTimers();
      clearInviteQueryParam();
      setInviteRoomId('');
      dispatch({ type: 'ROOM_STATE_SYNC', payload, myId });
    });

    socket.on(EVENTS.SETTINGS_UPDATED, (payload) => {
      dispatch({ type: 'SETTINGS_UPDATED', payload });
    });

    socket.on(EVENTS.GAME_SELECTED, (payload) => {
      clearAllTimers();
      dispatch({ type: 'GAME_SELECTED', payload });
    });

    socket.on(EVENTS.READY_UPDATE, (payload) => {
      dispatch({ type: 'READY_UPDATE', payload });
    });

    socket.on(EVENTS.START_COUNTDOWN, ({ gameType, durationMs = 2400, isRematch = false } = {}) => {
      clearAllTimers();
      dispatch({ type: 'COUNTDOWN_START', gameType, durationMs, isRematch });
      sfx.playMatchFound();

      scheduleTimeout(() => {
        dispatch({ type: 'COUNTDOWN_END' });
      }, durationMs + 350);
    });

    socket.on(EVENTS.GAME_STARTED, (payload) => {
      clearAllTimers();
      dispatch({ type: 'GAME_STARTED', payload, myId });
    });

    // ── CARO ──────────────────────────────────────────────────
    socket.on(EVENTS.MOVE_MADE, (payload) => {
      dispatch({ type: 'MOVE_MADE', payload });
      sfx.playMove(payload.role === 'X');
    });

    socket.on(EVENTS.TURN_UPDATE, (turn) => {
      dispatch({ type: 'TURN_UPDATE', turn });
    });

    socket.on(EVENTS.TURN_TIMER, (payload) => {
      dispatch({ type: 'TURN_TIMER', payload });
    });

    socket.on(EVENTS.GAME_OVER, (payload) => {
      dispatch({ type: 'CARO_OVER_MARK', payload });
      const { winner, reason } = payload;
      const mySym = caroSymbolRef.current;

      if (reason === 'timeout') sfx.playBuzzer();
      else if (winner === mySym) sfx.playWin();
      else if (winner) sfx.playLose();

      const delay = reason === 'win' ? 1400 : 400;
      scheduleTimeout(() => {
        dispatch({
          type: 'SET_MODAL',
          modal: buildResultModal({
            gameType: GAME_TYPES.CARO,
            reason,
            winner,
            winnerId: payload.winnerId,
            winnerName: payload.winnerName,
            myId,
            myCaroSymbol: mySym,
          }),
        });
      }, delay);
    });

    // ── OTHELLO ───────────────────────────────────────────────
    socket.on(EVENTS.OTHELLO_MOVE_MADE, (payload) => {
      dispatch({ type: 'OTHELLO_MOVE_MADE', payload });
      sfx.playOthelloPlace();
      if (payload?.flips?.length) {
        sfx.playOthelloFlip(payload.flips.length);
      }
      if (payload?.passed) {
        sfx.playOthelloPass();
      }
    });

    socket.on(EVENTS.OTHELLO_GAME_OVER, (payload) => {
      dispatch({ type: 'OTHELLO_OVER_MARK', payload });
      const { winner, winnerId, winnerName, reason, stats } = payload || {};
      const myCol = othelloColorRef.current;
      const isWin = winner ? winner === myCol : winnerId === myId;
      const isDraw = !winner && !winnerId;

      if (reason === 'timeout') sfx.playBuzzer();
      else if (isWin) sfx.playWin();
      else if (!isDraw) sfx.playLose();

      const delay = reason === 'timeout' || reason === 'forfeit' ? 400 : 950;
      scheduleTimeout(() => {
        dispatch({
          type: 'SET_MODAL',
          modal: buildResultModal({
            gameType: GAME_TYPES.OTHELLO,
            reason,
            winner,
            winnerId,
            winnerName,
            myId,
            myOthelloColor: myCol,
            stats: stats || null,
          }),
        });
      }, delay);
    });

    // ── SENTENCE SCRAMBLE ─────────────────────────────────────
    socket.on(EVENTS.SENTENCE_ROUND_STARTED, (payload) => {
      dispatch({ type: 'SS_ROUND_STARTED', payload });
    });

    socket.on(EVENTS.SENTENCE_SCORE_UPDATE, (payload) => {
      dispatch({ type: 'SS_SCORE_UPDATE', payload });
    });

    socket.on(EVENTS.SENTENCE_SUBMIT_RESULT, (payload) => {
      dispatch({ type: 'SS_SUBMIT_RESULT', payload });
      if (payload.correct) sfx.playWin();
      else sfx.playBuzzer();
    });

    socket.on(EVENTS.SENTENCE_SKIP_RESULT, (payload) => {
      dispatch({ type: 'SS_SKIP_RESULT', payload });
    });

    socket.on(EVENTS.SENTENCE_GAME_OVER, ({ winnerId, winnerName, reason, lastAnswer, players }) => {
      if (players) dispatch({ type: 'UPDATE_PLAYERS', players });
      const isWin = winnerId === myId;
      const isDraw = winnerId === null;
      if (isWin) sfx.playWin();
      else if (!isDraw) sfx.playLose();

      dispatch({
        type: 'SET_MODAL',
        modal: buildResultModal({
          gameType: GAME_TYPES.SENTENCE_SCRAMBLE,
          reason,
          winnerId,
          winnerName,
          myId,
          lastAnswer,
        }),
      });
    });

    // ── WORD CHAIN ────────────────────────────────────────────
    socket.on(EVENTS.WORD_ROUND_STARTED, (payload) => {
      dispatch({ type: 'WC_ROUND_STARTED', payload });
    });

    socket.on(EVENTS.WORD_HP_UPDATE, (payload) => {
      dispatch({ type: 'WC_HP_UPDATE', payload });
      sfx.playBuzzer();
    });

    socket.on(EVENTS.WORD_VALIDATION_RESULT, (payload) => {
      dispatch({ type: 'WC_VALIDATION', payload });
      if (payload.correct) sfx.playWin();
      else sfx.playBuzzer();
    });

    socket.on(EVENTS.WORD_GAME_OVER, ({ winnerId, winnerName, reason, stats, players }) => {
      if (players) dispatch({ type: 'UPDATE_PLAYERS', players });
      dispatch({ type: 'TURN_TIMER', payload: null });
      const isWin = winnerId === myId;
      if (isWin) sfx.playWin();
      else sfx.playLose();

      dispatch({
        type: 'SET_MODAL',
        modal: buildResultModal({
          gameType: GAME_TYPES.WORD_CHAIN,
          reason,
          winnerId,
          winnerName,
          myId,
          stats,
        }),
      });
    });

    // ── ENGLISH WORD BUILDER ──────────────────────────────────
    socket.on(EVENTS.EWB_ROUND_STARTED, (payload) => {
      dispatch({ type: 'EWB_ROUND_STARTED', payload });
    });

    socket.on(EVENTS.EWB_LETTER_SUBMITTED, (payload) => {
      dispatch({ type: 'EWB_LETTER_SUBMITTED', payload });
    });

    socket.on(EVENTS.EWB_SOLVING_START, (payload) => {
      dispatch({ type: 'EWB_SOLVING_START', payload });
    });

    socket.on(EVENTS.EWB_WORD_RESULT, (payload) => {
      dispatch({ type: 'EWB_WORD_RESULT', payload });
      if (payload.correct) sfx.playWin();
      else sfx.playBuzzer();
    });

    socket.on(EVENTS.EWB_SKIP_UPDATE, (payload) => {
      dispatch({ type: 'EWB_SKIP_UPDATE', payload });
    });

    socket.on(EVENTS.EWB_ROUND_END, (payload) => {
      dispatch({ type: 'EWB_ROUND_END', payload });
      if (payload.winnerId === myId) sfx.playWin();
      else if (payload.winnerId) sfx.playLose();
      else sfx.playBuzzer();
    });

    socket.on(EVENTS.EWB_GAME_OVER, ({ winnerId, winnerName, reason, players }) => {
      if (players) dispatch({ type: 'UPDATE_PLAYERS', players });
      dispatch({ type: 'TURN_TIMER', payload: null });
      const isWin = winnerId === myId;
      if (isWin) sfx.playWin();
      else sfx.playLose();

      dispatch({
        type: 'SET_MODAL',
        modal: buildResultModal({
          gameType: GAME_TYPES.ENGLISH_WORD_BUILDER,
          reason,
          winnerId,
          winnerName,
          myId,
        }),
      });
    });

    // ── RICOCHET TANKS ────────────────────────────────────────
    socket.on(EVENTS.TANK_ROUND_STARTED, (payload) => {
      dispatch({ type: 'TANK_ROUND_STARTED', payload });
    });

    socket.on(EVENTS.TANK_ROUND_END, (payload) => {
      dispatch({ type: 'TANK_ROUND_END', payload });
      if (payload?.winnerId === myId) sfx.playWin();
      else if (payload?.winnerTeam && payload?.teamMap?.[myId] === payload.winnerTeam) sfx.playWin();
      else if (payload?.winnerId || payload?.winnerTeam) sfx.playLose();
      else sfx.playBuzzer();
    });

    socket.on(EVENTS.TANK_GAME_OVER, (payload) => {
      const { winnerId, winnerTeam, winnerName, scores, teamMap, reason, stats } = payload;
      dispatch({ type: 'TANK_OVER_MARK', payload });
      dispatch({ type: 'TURN_TIMER', payload: null });

      const isTeam = Boolean(teamMap && (winnerTeam || scores?.A !== undefined));
      const isWin = isTeam ? Boolean(winnerTeam && teamMap?.[myId] === winnerTeam) : winnerId === myId;
      const isDraw = isTeam ? !winnerTeam : winnerId === null;
      if (isWin && !stats?.quit?.[myId]) sfx.playWin();
      else if (!isDraw) sfx.playLose();

      dispatch({
        type: 'SET_MODAL',
        modal: buildResultModal({
          gameType: GAME_TYPES.RICOCHET_TANKS,
          reason,
          stats,
          winnerId,
          winnerTeam,
          winnerName,
          myId,
          teamMap,
          scores,
        }),
      });
    });

    // ── SUMO ARENA ────────────────────────────────────────────
    socket.on(EVENTS.SUMO_ROUND_STARTED, (payload) => {
      dispatch({ type: 'SUMO_ROUND_STARTED', payload });
    });

    socket.on(EVENTS.SUMO_ROUND_END, (payload) => {
      dispatch({ type: 'SUMO_ROUND_END', payload });
      if (payload?.winnerId === myId) sfx.playWin();
      else if (payload?.winnerId) sfx.playLose();
      else sfx.playBuzzer();
    });

    socket.on(EVENTS.SUMO_GAME_OVER, (payload) => {
      dispatch({ type: 'SUMO_OVER_MARK', payload });
      const { winnerId, winnerName, reason } = payload;
      if (winnerId === myId) sfx.playWin();
      else if (winnerId) sfx.playLose();

      // Let the last fall finish playing before the result covers the arena
      scheduleTimeout(() => {
        dispatch({
          type: 'SET_MODAL',
          modal: buildResultModal({
            gameType: GAME_TYPES.SUMO_ARENA,
            reason,
            winnerId,
            winnerName,
            myId,
          }),
        });
      }, 1100);
    });

    // ── BOMB ARENA ────────────────────────────────────────────
    socket.on(EVENTS.BOMB_ROUND_STARTED, (payload) => {
      dispatch({ type: 'BOMB_ROUND_STARTED', payload });
    });

    socket.on(EVENTS.BOMB_ROUND_END, (payload) => {
      dispatch({ type: 'BOMB_ROUND_END', payload });
      if (payload?.winnerId === myId) sfx.playWin();
      else if (payload?.winnerId) sfx.playLose();
      else sfx.playBuzzer();
    });

    socket.on(EVENTS.BOMB_GAME_OVER, (payload) => {
      dispatch({ type: 'BOMB_OVER_MARK', payload });
      const { winnerId, winnerName, reason } = payload;
      if (winnerId === myId) sfx.playWin();
      else if (winnerId) sfx.playLose();

      // Let the winner celebrate for a moment before the result covers the arena
      scheduleTimeout(() => {
        dispatch({
          type: 'SET_MODAL',
          modal: buildResultModal({ gameType: GAME_TYPES.BOMB_ARENA, reason, winnerId, winnerName, myId }),
        });
      }, 1500);
    });

    // ── HEAD SOCCER ───────────────────────────────────────────
    socket.on(EVENTS.SOCCER_MATCH, (payload) => dispatch({ type: 'SOCCER_MATCH', payload }));
    socket.on(EVENTS.SOCCER_GOAL, (payload) => dispatch({ type: 'SOCCER_GOAL', payload }));
    socket.on(EVENTS.SOCCER_QUIT, (payload) => dispatch({ type: 'SOCCER_QUIT', payload }));

    socket.on(EVENTS.SOCCER_GAME_OVER, (payload) => {
      dispatch({ type: 'SOCCER_OVER_MARK', payload });
      const { winnerTeam, teamMap, stats } = payload;
      sfx.playWhistle(true);
      if (winnerTeam && teamMap?.[myId] === winnerTeam && !stats?.quit?.[myId]) sfx.playWin();
      else if (winnerTeam) sfx.playLose();

      // Let the winners celebrate for a moment before the result covers the pitch
      scheduleTimeout(() => {
        dispatch({
          type: 'SET_MODAL',
          modal: buildResultModal({ ...payload, gameType: GAME_TYPES.HEAD_SOCCER, myId }),
        });
      }, 1600);
    });

    // ── POOL ──────────────────────────────────────────────────
    socket.on(EVENTS.POOL_MATCH, (payload) => dispatch({ type: 'POOL_MATCH', payload }));
    socket.on(EVENTS.POOL_SHOT, (payload) => dispatch({ type: 'POOL_PACKET', payload }));
    socket.on(EVENTS.POOL_TURN, (payload) => dispatch({ type: 'POOL_PACKET', payload }));

    socket.on(EVENTS.POOL_GAME_OVER, (payload) => {
      dispatch({ type: 'POOL_PACKET', payload });
      const { winners = [], quit = {} } = payload.stats || {};
      if (winners.includes(myId)) sfx.playWin();
      else if (winners.length > 0 || quit[myId]) sfx.playLose();

      // Leave the last ball on screen for a moment before the result covers the table
      scheduleTimeout(() => {
        dispatch({
          type: 'SET_MODAL',
          modal: buildResultModal({ ...payload, gameType: GAME_TYPES.POOL, myId }),
        });
      }, 1300);
    });

    // ── SHARED / CHAT / RECONNECT ─────────────────────────────
    socket.on(EVENTS.REMATCH_UPDATE, (payload) => dispatch({ type: 'REMATCH_UPDATE', payload }));
    socket.on(EVENTS.LOBBY_UPDATE, (payload) => dispatch({ type: 'LOBBY_UPDATE', payload }));

    socket.on(EVENTS.CHAT_MSG, (data) => {
      const isMine = data.senderId === myId;
      dispatch({ type: 'CHAT_APPEND', msg: { ...data, isMine } });
      if (!isMine) sfx.playChat();
    });

    socket.on(EVENTS.SYSTEM_MSG, (data) => {
      dispatch({
        type: 'CHAT_APPEND',
        msg: { id: `${Date.now()}_${Math.random()}`, ...data, system: true },
      });
    });

    socket.on(EVENTS.OPPONENT_RECONNECTING, (payload) => {
      dispatch({ type: 'OPPONENT_RECONNECTING', payload });
    });

    socket.on(EVENTS.OPPONENT_RECONNECTED, (payload) => {
      dispatch({ type: 'OPPONENT_RECONNECTED', payload });
    });

    socket.on(EVENTS.OPPONENT_DISCONNECTED, (payload) => {
      clearAllTimers();
      dispatch({ type: 'OPPONENT_RECONNECTED' });
      dispatch({ type: 'TURN_TIMER', payload: null });
      const msg =
        payload?.reason === 'timeout'
          ? 'Đối thủ mất kết nối quá lâu nên phòng đã đóng.'
          : payload?.reason === 'self_timeout'
            ? 'Bạn mất kết nối quá lâu hoặc phòng đã đóng. Hãy tạo phòng mới để chơi tiếp.'
            : payload?.reason === 'replaced'
              ? 'Bạn đang chơi phòng này ở một tab khác. Hãy chơi tiếp ở tab đó.'
              : 'Đối thủ đã rời khỏi phòng.';
      dispatch({
        type: 'SET_MODAL',
        modal: { title: 'Phòng đã đóng', msg, type: 'info', roomClosed: true },
      });
    });

    return () => {
      clearAllTimers();
      socket.off();
      socket.disconnect();
    };
  }, [clearAllTimers, scheduleTimeout]);

  // ── Actions ───────────────────────────────────────────────────
  const rememberMe = useCallback((name, avatar) => {
    const me = { playerName: String(name || '').trim() || 'Người chơi', avatar: sanitizeAvatar(avatar) };
    setMyName(me.playerName);
    setMyAvatar(me.avatar);
    saveProfile(me.playerName, me.avatar);
    return me;
  }, []);

  const createRoom = useCallback(
    (name, avatar) => {
      const me = rememberMe(name, avatar);
      dispatch({ type: 'SET_PENDING', pending: 'create' });
      socket.emit(EVENTS.CREATE_ROOM, me);
    },
    [rememberMe]
  );

  const joinRoom = useCallback(
    (name, rid, avatar) => {
      const me = rememberMe(name, avatar);
      dispatch({ type: 'SET_PENDING', pending: 'join' });
      socket.emit(EVENTS.JOIN_ROOM, { ...me, roomId: rid });
    },
    [rememberMe]
  );

  const clearJoinError = useCallback(() => {
    dispatch({ type: 'SET_JOIN_ERROR', error: '' });
  }, []);

  const dismissInvite = useCallback(() => {
    clearInviteQueryParam();
    setInviteRoomId('');
  }, []);

  const cancelWait = useCallback(() => {
    clearAllTimers();
    socket.emit(EVENTS.CANCEL_ROOM);
    dispatch({ type: 'RESET_TO_MENU' });
  }, [clearAllTimers]);

  const leaveRoom = useCallback(() => {
    clearAllTimers();
    socket.emit(EVENTS.LEAVE_ROOM);
    dispatch({ type: 'RESET_TO_MENU' });
  }, [clearAllTimers]);

  const selectGame = useCallback((gameType) => socket.emit(EVENTS.SELECT_GAME, { gameType }), []);
  const cancelGameSelect = useCallback(() => socket.emit(EVENTS.CANCEL_GAME_SELECT), []);
  const updateSettings = useCallback(
    (gameType, settings) => socket.emit(EVENTS.UPDATE_SETTINGS, { gameType, settings }),
    []
  );
  const toggleReady = useCallback(
    (currentlyReady) => socket.emit(currentlyReady ? EVENTS.PLAYER_UNREADY : EVENTS.PLAYER_READY),
    []
  );
  const forfeitGame = useCallback(() => socket.emit(EVENTS.FORFEIT_GAME), []);
  const makeMove = useCallback((r, c) => socket.emit(EVENTS.MAKE_MOVE, { r, c }), []);
  const makeOthelloMove = useCallback((r, c) => socket.emit(EVENTS.OTHELLO_MOVE, { r, c }), []);
  const clearOthelloPass = useCallback(() => dispatch({ type: 'OTHELLO_CLEAR_PASS' }), []);
  const submitSentence = useCallback((words) => socket.emit(EVENTS.SENTENCE_SUBMIT_ANSWER, { words }), []);
  const skipSentence = useCallback(() => socket.emit(EVENTS.SENTENCE_SKIP), []);
  const clearSentenceFeedback = useCallback(() => dispatch({ type: 'SS_CLEAR_FEEDBACK' }), []);
  const submitWord = useCallback((word) => socket.emit(EVENTS.WORD_SUBMIT_ANSWER, { word }), []);
  const submitEwbLetter = useCallback((letter) => socket.emit(EVENTS.EWB_SUBMIT_LETTER, { letter }), []);
  const submitEwbWord = useCallback((word) => socket.emit(EVENTS.EWB_SUBMIT_WORD, { word }), []);
  const skipEwb = useCallback(() => socket.emit(EVENTS.EWB_SKIP), []);
  const sendTankInput = useCallback(
    (mx, my, aim, seq) => socket.emit(EVENTS.TANK_INPUT, { mx, my, aim, seq }),
    []
  );
  const fireTank = useCallback((aim) => socket.emit(EVENTS.TANK_FIRE, { aim }), []);
  const sendSumoInput = useCallback(
    (mx, my, seq) => socket.emit(EVENTS.SUMO_INPUT, { mx, my, seq }),
    []
  );
  const sendSumoDash = useCallback(
    (dx, dy, seq) => socket.emit(EVENTS.SUMO_DASH, { dx, dy, seq }),
    []
  );
  const sendBombInput = useCallback((d, d2, seq) => socket.emit(EVENTS.BOMB_INPUT, { d, d2, seq }), []);
  const placeBomb = useCallback((c, r, seq) => socket.emit(EVENTS.BOMB_PLACE, { c, r, seq }), []);
  const sendSoccerInput = useCallback((k) => socket.emit(EVENTS.SOCCER_INPUT, { k }), []);
  const pickSoccer = useCallback((pick) => socket.emit(EVENTS.SOCCER_PICK, pick), []);
  const sendPoolAim = useCallback((aim) => socket.emit(EVENTS.POOL_AIM, aim), []);
  const shootPool = useCallback((shot) => socket.emit(EVENTS.POOL_SHOOT, shot), []);
  const sendChat = useCallback((message) => socket.emit(EVENTS.CHAT_MSG, { message }), []);
  const requestRematch = useCallback(() => socket.emit(EVENTS.REQUEST_REMATCH), []);
  const requestLobby = useCallback(() => socket.emit(EVENTS.REQUEST_LOBBY), []);
  const toggleReviewBoard = useCallback(() => dispatch({ type: 'TOGGLE_REVIEW_BOARD' }), []);

  const playersList = Object.values(state.players || {}).sort(
    (a, b) => (a.slotIndex ?? 0) - (b.slotIndex ?? 0)
  );
  const mePlayer = state.players?.[socket.id] || null;
  const oppPlayer = playersList.find((p) => p.id !== socket.id) || null;

  return {
    ...state,
    socketId: socket.id,
    myName,
    setMyName,
    myAvatar,
    setMyAvatar,
    inviteRoomId,
    playersList,
    mePlayer,
    oppPlayer,
    actions: {
      createRoom,
      joinRoom,
      clearJoinError,
      dismissInvite,
      cancelWait,
      leaveRoom,
      selectGame,
      cancelGameSelect,
      updateSettings,
      toggleReady,
      forfeitGame,
      makeMove,
      makeOthelloMove,
      clearOthelloPass,
      submitSentence,
      skipSentence,
      clearSentenceFeedback,
      submitWord,
      submitEwbLetter,
      submitEwbWord,
      skipEwb,
      sendTankInput,
      fireTank,
      sendSumoInput,
      sendSumoDash,
      sendBombInput,
      placeBomb,
      sendSoccerInput,
      pickSoccer,
      sendPoolAim,
      shootPool,
      sendChat,
      requestRematch,
      requestLobby,
      toggleReviewBoard,
    },
  };
}
