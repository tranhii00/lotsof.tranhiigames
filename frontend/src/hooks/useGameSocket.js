import { useState, useEffect, useCallback, useReducer, useRef } from 'react';
import { socket } from '../socket';
import { EVENTS, GAME_TYPES, sanitizeAvatar } from '../constants';
import { buildResultModal, createInitialState, gameReducer } from '../state/gameReducer';
import { seatFor } from '../state/roomInfo';
import { resultDelayMs } from '../../shared/protocol.js';
import { displayName, loadProfile, saveProfile } from '../utils/profile';
import { introduceMe } from '../utils/account';
import { forgetRoom, rememberRoom } from '../utils/recentRooms';
import { loadGameSettings, saveGameSettings } from '../utils/gameSettings';
import { sfx } from '../utils/sfx';
import { voice } from '../utils/voice';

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
  const [resuming, setResuming] = useState(() => Boolean(socket.activeSession)); // F5 inside a room

  // Me on the first seat, for a room that only exists on this device
  const meRef = useRef(null);
  meRef.current = { id: socket.id, name: displayName(myName, myAvatar), avatar: sanitizeAvatar(myAvatar), role: 'host', slotIndex: 0, score: 0 };
  const aloneRef = useRef(false);
  aloneRef.current =
    ['waiting', 'rules_ready'].includes(state.screen) &&
    Object.keys(state.players).length < 2 &&
    Object.keys(state.spectators).length === 0;

  const timersRef = useRef(new Set());
  const caroSymbolRef = useRef(null);
  caroSymbolRef.current = state.caro.symbol;
  const othelloColorRef = useRef(null);
  othelloColorRef.current = state.othello.myColor;
  const spectating = Boolean(state.spectators[socket.id]);
  const spectatingRef = useRef(false);
  spectatingRef.current = spectating;

  // Keep the list of recent rooms up to date with the people met there
  useEffect(() => {
    if (!state.roomId) return;
    const others = Object.values({ ...state.players, ...state.spectators }).filter((p) => p.id !== socket.id);
    rememberRoom(state.roomId, others.map((p) => p.name));
  }, [state.roomId, state.players, state.spectators]);

  const inRoom = state.screen !== 'menu';
  useEffect(() => {
    voice.sync({ room: inRoom ? state.roomId : '', me: socket.id, states: state.voice, sides: state.sides, online: state.connStatus === 'connected' });
  }, [inRoom, state.roomId, state.voice, state.sides, state.connStatus]);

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

    const showResult = (gameType, payload, extra) => {
      const { reason } = payload;
      const modal = () =>
        dispatch({
          type: 'SET_MODAL',
          modal: buildResultModal({ ...payload, gameType, myId, spectating: spectatingRef.current, ...extra }),
        });
      const delay = resultDelayMs(gameType, reason);
      if (delay > 0) scheduleTimeout(modal, delay);
      else modal();
    };
    // Spectators hear the fanfare no matter who wins
    const playOutcome = (won, decided = true) => {
      if (won || (decided && spectatingRef.current)) sfx.playWin();
      else if (decided) sfx.playLose();
    };

    socket.on('connect', () => dispatch({ type: 'CONN_STATUS', status: 'connected' }));
    socket.on('disconnect', () => dispatch({ type: 'CONN_STATUS', status: 'disconnected' }));
    socket.on('reconnect_attempt', () => dispatch({ type: 'CONN_STATUS', status: 'reconnecting' }));
    socket.on('reconnect', () => dispatch({ type: 'CONN_STATUS', status: 'connected' }));

    socket.on(EVENTS.ROOM_CREATED, (payload) => {
      clearAllTimers();
      clearInviteQueryParam();
      setInviteRoomId('');
      dispatch({ type: 'ROOM_CREATED', payload, myId });
    });

    socket.on(EVENTS.JOIN_ERROR, (msg) => {
      dispatch({ type: 'SET_JOIN_ERROR', error: msg, me: meRef.current });
    });
    socket.on('resume_failed', () => setResuming(false));

    socket.on(EVENTS.ROOM_READY, (payload) => {
      clearAllTimers();
      clearInviteQueryParam();
      setInviteRoomId('');
      dispatch({ type: 'ROOM_READY', payload, myId });
      if (aloneRef.current) sfx.playChat(); // My friend is here
    });

    socket.on(EVENTS.PLAYER_JOINED, (payload) => {
      dispatch({ type: 'ROOM_MEMBERS', payload, myId });
      sfx.playChat();
    });

    socket.on(EVENTS.ROOM_MEMBERS, (payload) => dispatch({ type: 'ROOM_MEMBERS', payload, myId }));
    socket.on(EVENTS.CHOICE_UPDATE, (payload) => dispatch({ type: 'CHOICE_UPDATE', payload }));
    socket.on(EVENTS.VOICE_SIGNAL, (payload) => voice.signal(payload));
    voice.send = (kind, payload) => socket.emit(kind === 'state' ? EVENTS.VOICE_STATE : EVENTS.VOICE_SIGNAL, payload);

    socket.on(EVENTS.REMOVED_FROM_ROOM, ({ roomId } = {}) => {
      clearAllTimers();
      forgetRoom(roomId);
      dispatch({
        type: 'SET_MODAL',
        modal: { title: 'Bạn đã bị mời ra khỏi phòng', msg: 'Chủ phòng đã mời bạn ra khỏi phòng này.', type: 'info', roomClosed: true },
      });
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
      setResuming(false);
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
      else playOutcome(winner && winner === mySym, Boolean(winner));
      showResult(GAME_TYPES.CARO, payload, { myCaroSymbol: mySym });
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
      const { winner, winnerId, reason } = payload;
      const myCol = othelloColorRef.current;
      if (reason === 'timeout') sfx.playBuzzer();
      else playOutcome(winner ? winner === myCol : winnerId === myId, Boolean(winner || winnerId));
      showResult(GAME_TYPES.OTHELLO, payload, { myOthelloColor: myCol });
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

    socket.on(EVENTS.SENTENCE_GAME_OVER, (payload) => {
      if (payload.players) dispatch({ type: 'UPDATE_PLAYERS', players: payload.players });
      playOutcome(payload.winnerId === myId, payload.winnerId !== null);
      showResult(GAME_TYPES.SENTENCE_SCRAMBLE, payload);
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

    socket.on(EVENTS.WORD_GAME_OVER, (payload) => {
      if (payload.players) dispatch({ type: 'UPDATE_PLAYERS', players: payload.players });
      dispatch({ type: 'TURN_TIMER', payload: null });
      playOutcome(payload.winnerId === myId);
      showResult(GAME_TYPES.WORD_CHAIN, payload);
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
      if (payload.winnerId) playOutcome(payload.winnerId === myId);
      else sfx.playBuzzer();
    });

    socket.on(EVENTS.EWB_GAME_OVER, (payload) => {
      if (payload.players) dispatch({ type: 'UPDATE_PLAYERS', players: payload.players });
      dispatch({ type: 'TURN_TIMER', payload: null });
      playOutcome(payload.winnerId === myId);
      showResult(GAME_TYPES.ENGLISH_WORD_BUILDER, payload);
    });

    // ── RICOCHET TANKS ────────────────────────────────────────
    socket.on(EVENTS.TANK_ROUND_STARTED, (payload) => {
      dispatch({ type: 'TANK_ROUND_STARTED', payload });
    });

    socket.on(EVENTS.TANK_ROUND_END, (payload) => {
      dispatch({ type: 'TANK_ROUND_END', payload });
      const { winnerId, winnerTeam, teamMap } = payload;
      if (winnerId || winnerTeam) playOutcome(winnerId === myId || (winnerTeam && teamMap?.[myId] === winnerTeam));
      else sfx.playBuzzer();
    });

    socket.on(EVENTS.TANK_GAME_OVER, (payload) => {
      const { winnerId, winnerTeam, scores, teamMap, stats } = payload;
      dispatch({ type: 'TANK_OVER_MARK', payload });
      dispatch({ type: 'TURN_TIMER', payload: null });

      const isTeam = Boolean(teamMap && (winnerTeam || scores?.A !== undefined));
      const isWin = isTeam ? Boolean(winnerTeam && teamMap?.[myId] === winnerTeam) : winnerId === myId;
      const isDraw = isTeam ? !winnerTeam : winnerId === null;
      playOutcome(isWin && !stats?.quit?.[myId], !isDraw);
      showResult(GAME_TYPES.RICOCHET_TANKS, payload);
    });

    // ── SUMO ARENA ────────────────────────────────────────────
    socket.on(EVENTS.SUMO_ROUND_STARTED, (payload) => {
      dispatch({ type: 'SUMO_ROUND_STARTED', payload });
    });

    socket.on(EVENTS.SUMO_ROUND_END, (payload) => {
      dispatch({ type: 'SUMO_ROUND_END', payload });
      if (payload.winnerTeam) playOutcome(payload.teamMap?.[myId] === payload.winnerTeam);
      else if (payload.winnerId) playOutcome(payload.winnerId === myId);
      else sfx.playBuzzer();
    });

    socket.on(EVENTS.SUMO_GAME_OVER, (payload) => {
      dispatch({ type: 'SUMO_OVER_MARK', payload });
      const { winnerId, winnerTeam, teamMap, stats } = payload;
      playOutcome(winnerTeam ? teamMap?.[myId] === winnerTeam && !stats?.quit?.[myId] : winnerId === myId, Boolean(winnerId || winnerTeam));
      showResult(GAME_TYPES.SUMO_ARENA, payload);
    });

    // ── BOMB ARENA ────────────────────────────────────────────
    socket.on(EVENTS.BOMB_ROUND_STARTED, (payload) => {
      dispatch({ type: 'BOMB_ROUND_STARTED', payload });
    });

    socket.on(EVENTS.BOMB_ROUND_END, (payload) => {
      dispatch({ type: 'BOMB_ROUND_END', payload });
      if (payload.winnerId) playOutcome(payload.winnerId === myId);
      else sfx.playBuzzer();
    });

    socket.on(EVENTS.BOMB_GAME_OVER, (payload) => {
      dispatch({ type: 'BOMB_OVER_MARK', payload });
      playOutcome(payload.winnerId === myId, Boolean(payload.winnerId));
      showResult(GAME_TYPES.BOMB_ARENA, payload);
    });

    // ── LANTERN RUN ───────────────────────────────────────────
    socket.on(EVENTS.TUNNEL_RACE, (payload) => dispatch({ type: 'TUNNEL_RACE', payload }));
    socket.on(EVENTS.TUNNEL_RACE_END, (payload) => dispatch({ type: 'TUNNEL_RACE_END', payload }));
    socket.on(EVENTS.TUNNEL_QUIT, (payload) => dispatch({ type: 'TUNNEL_QUIT', payload }));
    socket.on(EVENTS.TUNNEL_GAME_OVER, (payload) => {
      dispatch({ type: 'TUNNEL_OVER_MARK', payload });
      const { winnerId, winnerTeam, teamMap, stats } = payload;
      const won = winnerTeam ? teamMap?.[myId] === winnerTeam : winnerId === myId;
      playOutcome(won && !stats?.quit?.[myId], Boolean(winnerId || winnerTeam));
      showResult(GAME_TYPES.LANTERN_RUN, payload);
    });

    // ── TRAP ALLEY ────────────────────────────────────────────
    socket.on(EVENTS.ALLEY_VIEW, (payload) => dispatch({ type: 'ALLEY_VIEW', payload }));
    socket.on(EVENTS.ALLEY_GAME_OVER, (payload) => {
      dispatch({ type: 'ALLEY_OVER_MARK', payload });
      playOutcome(payload.winnerId === myId && !payload.stats?.quit?.[myId], Boolean(payload.winnerId));
      showResult(GAME_TYPES.TRAP_ALLEY, payload);
    });

    // ── MOVING HOUSE ──────────────────────────────────────────
    socket.on(EVENTS.MOVING_STAGE_STARTED, (payload) => dispatch({ type: 'MOVING_STAGE', payload }));
    socket.on(EVENTS.MOVING_STAGE_END, (payload) => dispatch({ type: 'MOVING_STAGE_END', payload }));
    socket.on(EVENTS.MOVING_QUIT, (payload) => dispatch({ type: 'MOVING_QUIT', payload }));
    socket.on(EVENTS.MOVING_GAME_OVER, (payload) => {
      dispatch({ type: 'MOVING_OVER_MARK', payload });
      playOutcome(payload.stats?.won === true && !payload.stats?.quit?.[myId], true);
      showResult(GAME_TYPES.MOVING_HOUSE, payload);
    });

    // ── PUPPET ARCHERS ────────────────────────────────────────
    socket.on(EVENTS.ARCHER_MATCH, (payload) => dispatch({ type: 'ARCHER_MATCH', payload }));
    socket.on(EVENTS.ARCHER_QUIT, (payload) => dispatch({ type: 'ARCHER_QUIT', payload }));
    socket.on(EVENTS.ARCHER_GAME_OVER, (payload) => {
      dispatch({ type: 'ARCHER_OVER_MARK', payload });
      const { winnerId, winnerTeam, teamMap, stats } = payload;
      const won = teamMap ? winnerTeam && teamMap[myId] === winnerTeam : winnerId === myId;
      playOutcome(stats?.coop ? stats.waves > 0 : won && !stats?.quit?.[myId], Boolean(winnerId || winnerTeam || stats?.coop));
      showResult(GAME_TYPES.PUPPET_ARCHERS, payload);
    });

    // ── HEAD SOCCER ───────────────────────────────────────────
    socket.on(EVENTS.SOCCER_MATCH, (payload) => dispatch({ type: 'SOCCER_MATCH', payload }));
    socket.on(EVENTS.SOCCER_GOAL, (payload) => dispatch({ type: 'SOCCER_GOAL', payload }));
    socket.on(EVENTS.SOCCER_QUIT, (payload) => dispatch({ type: 'SOCCER_QUIT', payload }));

    socket.on(EVENTS.SOCCER_GAME_OVER, (payload) => {
      dispatch({ type: 'SOCCER_OVER_MARK', payload });
      const { winnerTeam, teamMap, stats } = payload;
      sfx.playWhistle(true);
      playOutcome(winnerTeam && teamMap?.[myId] === winnerTeam && !stats?.quit?.[myId], Boolean(winnerTeam));
      showResult(GAME_TYPES.HEAD_SOCCER, payload);
    });

    // ── ICE CREAM ─────────────────────────────────────────────
    socket.on(EVENTS.ICE_STAGE_STARTED, (payload) => dispatch({ type: 'ICE_STAGE', payload }));
    socket.on(EVENTS.ICE_STAGE_END, (payload) => dispatch({ type: 'ICE_STAGE_END', payload }));
    socket.on(EVENTS.ICE_QUIT, (payload) => dispatch({ type: 'ICE_QUIT', payload }));

    socket.on(EVENTS.ICE_GAME_OVER, (payload) => {
      dispatch({ type: 'ICE_OVER_MARK', payload });
      const { winnerId, winnerTeam, teamMap, stats } = payload;
      const mine = winnerTeam ? teamMap?.[myId] === winnerTeam : winnerId === myId || stats?.won === true;
      playOutcome(mine && !stats?.quit?.[myId], Boolean(winnerTeam || winnerId || stats?.won !== null));
      showResult(GAME_TYPES.ICE_CREAM, payload);
    });

    // ── POOL ──────────────────────────────────────────────────
    socket.on(EVENTS.POOL_MATCH, (payload) => dispatch({ type: 'POOL_MATCH', payload }));
    socket.on(EVENTS.POOL_SHOT, (payload) => dispatch({ type: 'POOL_PACKET', payload }));
    socket.on(EVENTS.POOL_TURN, (payload) => dispatch({ type: 'POOL_PACKET', payload }));

    socket.on(EVENTS.POOL_GAME_OVER, (payload) => {
      dispatch({ type: 'POOL_PACKET', payload });
      const { winners = [], quit = {} } = payload.stats || {};
      playOutcome(winners.includes(myId), winners.length > 0 || Boolean(quit[myId]));
      showResult(GAME_TYPES.POOL, payload);
    });

    // ── UNO ───────────────────────────────────────────────────
    socket.on(EVENTS.UNO_STATE, (payload) => dispatch({ type: 'UNO_PACKET', payload }));
    socket.on(EVENTS.UNO_GAME_OVER, (payload) => {
      dispatch({ type: 'UNO_PACKET', payload });
      const { winners = [] } = payload.stats || {};
      scheduleTimeout(() => playOutcome(winners.includes(myId)), 700); // After the last card has landed
      showResult(GAME_TYPES.UNO, payload);
    });

    // ── CỜ CÁ NGỰA ────────────────────────────────────────────
    socket.on(EVENTS.LUDO_STATE, (payload) => dispatch({ type: 'LUDO_PACKET', payload }));
    socket.on(EVENTS.LUDO_GAME_OVER, (payload) => {
      dispatch({ type: 'LUDO_PACKET', payload });
      const { winners = [] } = payload.stats || {};
      scheduleTimeout(() => playOutcome(winners.includes(myId)), 1800); // After the last horse has arrived
      showResult(GAME_TYPES.LUDO, payload);
    });

    // ── CỜ THÚ ────────────────────────────────────────────────
    socket.on(EVENTS.JUNGLE_STATE, (payload) => dispatch({ type: 'JUNGLE_PACKET', payload }));
    socket.on(EVENTS.JUNGLE_GAME_OVER, (payload) => {
      dispatch({ type: 'JUNGLE_PACKET', payload }); // The screen has its own fanfare
      showResult(GAME_TYPES.JUNGLE, payload);
    });

    // ── CỜ CHẶN TƯỜNG ─────────────────────────────────────────
    socket.on(EVENTS.WALL_STATE, (payload) => dispatch({ type: 'WALL_PACKET', payload }));
    socket.on(EVENTS.WALL_GAME_OVER, (payload) => {
      dispatch({ type: 'WALL_PACKET', payload }); // The table plays its own fanfare
      showResult(GAME_TYPES.WALL_CHESS, payload);
    });

    // ── SHARED / CHAT / RECONNECT ─────────────────────────────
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
      setResuming(false);
      if (aloneRef.current && payload?.reason !== 'replaced') {
        // Nobody else was there to miss: simply open the next room
        dispatch({ type: 'LOCAL_ROOM', me: meRef.current, renewed: true });
        return;
      }
      const msg =
        payload?.reason === 'replaced'
          ? 'Bạn đang chơi phòng này ở một tab khác. Hãy chơi tiếp ở tab đó.'
          : 'Bạn mất kết nối quá lâu hoặc phòng đã đóng. Ra ngoài, mục Phòng gần đây cho biết phòng còn mở không.';
      dispatch({
        type: 'SET_MODAL',
        modal: { title: 'Đã ra khỏi phòng', msg, type: 'info', roomClosed: true },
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
    const me = { playerName: displayName(name, avatar), avatar: sanitizeAvatar(avatar) };
    const typed = String(name || '').trim();
    setMyName(typed);
    setMyAvatar(me.avatar);
    saveProfile(typed, me.avatar);
    introduceMe({ name: typed, avatar: me.avatar });
    return me;
  }, []);

  /** A new name or character out of my profile. The room learns it in the effect below. */
  const changeMe = useCallback((name, avatar) => void rememberMe(name, avatar), [rememberMe]);

  const createRoom = useCallback(
    (name, avatar) => {
      const me = rememberMe(name, avatar);
      dispatch({ type: 'SET_PENDING', pending: 'create' });
      socket.emit(EVENTS.CREATE_ROOM, { ...me, settings: loadGameSettings() });
    },
    [rememberMe]
  );

  // The room on this device gets its code once the server answers (and once more right after a failure)
  const { screen, roomId, connStatus } = state;
  useEffect(() => {
    if (screen === 'waiting' && !roomId && connStatus === 'connected') createRoom(myName, myAvatar);
    // A new name or character is no reason for a new room
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen, roomId, connStatus, createRoom]);

  // The room shows me as my profile does. Between matches only: in the middle of one nobody should turn into somebody else
  const meHere = state.players[socket.id] || state.spectators[socket.id];
  const betweenMatches = ['waiting', 'lobby', 'rules_ready'].includes(screen) && !state.showCountdown;
  const shownName = displayName(myName, myAvatar);
  const shownAvatar = sanitizeAvatar(myAvatar).id;
  const nameHere = meHere?.name;
  const avatarHere = meHere?.avatar?.id;
  const askedFor = useRef(''); // Once is enough: the character may be taken here
  useEffect(() => {
    if (!betweenMatches || !nameHere) {
      askedFor.current = '';
      return;
    }
    if (nameHere === shownName && avatarHere === shownAvatar) return;
    const avatar = sanitizeAvatar({ id: shownAvatar });
    if (!roomId) {
      dispatch({ type: 'ME_CHANGED', me: { id: socket.id, name: shownName, avatar } });
      return;
    }
    const wish = [roomId, shownName, shownAvatar].join('|');
    if (connStatus !== 'connected' || askedFor.current === wish) return;
    askedFor.current = wish;
    socket.emit(EVENTS.SET_PROFILE, { playerName: shownName, avatar });
  }, [betweenMatches, nameHere, avatarHere, shownName, shownAvatar, roomId, connStatus]);

  // A room that takes this long to come back must not keep anybody from the front door
  useEffect(() => {
    if (!resuming) return undefined;
    const timer = setTimeout(() => setResuming(false), 5000);
    return () => clearTimeout(timer);
  }, [resuming]);

  const joinRoom = useCallback(
    (name, rid, avatar) => {
      const me = rememberMe(name, avatar);
      dispatch({ type: 'SET_PENDING', pending: 'join' });
      socket.emit(EVENTS.JOIN_ROOM, { ...me, roomId: rid });
    },
    [rememberMe]
  );

  /** Out of wherever I am and over to a friend's room, with the name and character from before. */
  const switchRoom = useCallback(
    (rid) => {
      clearAllTimers();
      socket.emit(EVENTS.LEAVE_ROOM);
      dispatch({ type: 'RESET_TO_MENU' });
      joinRoom(myName, rid, myAvatar);
    },
    [clearAllTimers, joinRoom, myAvatar, myName]
  );

  const clearJoinError = useCallback(() => {
    dispatch({ type: 'SET_JOIN_ERROR', error: '' });
  }, []);

  const dismissInvite = useCallback(() => {
    clearInviteQueryParam();
    setInviteRoomId('');
  }, []);

  const leaveRoom = useCallback(() => {
    clearAllTimers();
    socket.emit(EVENTS.LEAVE_ROOM);
    dispatch({ type: 'RESET_TO_MENU' });
  }, [clearAllTimers]);

  const selectGame = useCallback((gameType) => socket.emit(EVENTS.SELECT_GAME, { gameType }), []);
  const tellSolo = useCallback((game) => socket.emit(EVENTS.SOLO_PLAY, { game }), []);
  const linkAccount = useCallback((ticket) => socket.emit(EVENTS.LINK_ACCOUNT, { ticket }), []);
  const cancelGameSelect = useCallback(() => socket.emit(EVENTS.CANCEL_GAME_SELECT), []);
  const updateSettings = useCallback(
    (gameType, settings) => {
      saveGameSettings(gameType, settings);
      socket.emit(EVENTS.UPDATE_SETTINGS, { gameType, settings });
    },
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
  // Many of these go out every second, so people who only watch must not send them at all
  const sendLive = useCallback((event, payload) => {
    if (!spectatingRef.current) socket.emit(event, payload);
  }, []);
  const sendTankInput = useCallback((mx, my, aim, seq) => sendLive(EVENTS.TANK_INPUT, { mx, my, aim, seq }), [sendLive]);
  const fireTank = useCallback((aim) => sendLive(EVENTS.TANK_FIRE, { aim }), [sendLive]);
  const sendSumoInput = useCallback((mx, my, seq, ch) => sendLive(EVENTS.SUMO_INPUT, { mx, my, seq, ch }), [sendLive]);
  const sendSumoDash = useCallback((dx, dy, seq, k) => sendLive(EVENTS.SUMO_DASH, { dx, dy, seq, k }), [sendLive]);
  const sendSumoBrace = useCallback((seq) => sendLive(EVENTS.SUMO_BRACE, { dx: 0, dy: 0, seq }), [sendLive]);
  const throwSumoSnow = useCallback((x, y) => sendLive(EVENTS.SUMO_THROW, { x, y }), [sendLive]);
  const sendBombInput = useCallback((d, d2, seq) => sendLive(EVENTS.BOMB_INPUT, { d, d2, seq }), [sendLive]);
  const placeBomb = useCallback((c, r, seq) => sendLive(EVENTS.BOMB_PLACE, { c, r, seq }), [sendLive]);
  const sendIceInput = useCallback((d, d2, seq) => sendLive(EVENTS.ICE_INPUT, { d, d2, seq }), [sendLive]);
  const castIce = useCallback((use) => sendLive(EVENTS.ICE_USE, use), [sendLive]);
  const sendSoccerInput = useCallback((k) => sendLive(EVENTS.SOCCER_INPUT, { k }), [sendLive]);
  const pickSoccer = useCallback((pick) => socket.emit(EVENTS.SOCCER_PICK, pick), []);
  const sendArcherInput = useCallback((input) => sendLive(EVENTS.ARCHER_INPUT, input), [sendLive]);
  const shootArrow = useCallback((shot) => sendLive(EVENTS.ARCHER_SHOOT, shot), [sendLive]);
  const pickBlessing = useCallback((id) => sendLive(EVENTS.ARCHER_BLESS, { id }), [sendLive]);
  const sendTunnelInput = useCallback((input) => sendLive(EVENTS.TUNNEL_INPUT, input), [sendLive]);
  const sendAlleyInput = useCallback((input) => sendLive(EVENTS.ALLEY_INPUT, input), [sendLive]);
  const playAlley = useCallback((action) => sendLive(EVENTS.ALLEY_ACTION, action), [sendLive]);
  const sendMovingInput = useCallback((mx, my, seq) => sendLive(EVENTS.MOVING_INPUT, { mx, my, seq }), [sendLive]);
  const actMoving = useCallback((act) => sendLive(EVENTS.MOVING_ACT, act), [sendLive]);
  const pickShoes = useCallback((pick) => socket.emit(EVENTS.TUNNEL_PICK, pick), []);
  const sendPoolAim = useCallback((aim) => socket.emit(EVENTS.POOL_AIM, aim), []);
  const shootPool = useCallback((shot) => socket.emit(EVENTS.POOL_SHOOT, shot), []);
  const playUno = useCallback((action) => sendLive(EVENTS.UNO_ACTION, action), [sendLive]);
  const playLudo = useCallback((action) => sendLive(EVENTS.LUDO_ACTION, action), [sendLive]);
  const playJungle = useCallback((from, to) => sendLive(EVENTS.JUNGLE_MOVE, { from, to }), [sendLive]);
  const playWall = useCallback((action) => sendLive(EVENTS.WALL_ACTION, action), [sendLive]);
  const sendChat = useCallback((message, team = false) => socket.emit(EVENTS.CHAT_MSG, { message, team: team === true }), []);
  const wishGame = useCallback((gameType) => socket.emit(EVENTS.WISH_GAME, { gameType }), []);
  const shuffleTeams = useCallback(() => socket.emit(EVENTS.SHUFFLE_TEAMS), []);
  const requestRematch = useCallback(() => socket.emit(EVENTS.REQUEST_REMATCH), []);
  const requestLobby = useCallback(() => socket.emit(EVENTS.REQUEST_LOBBY), []);
  const kickMember = useCallback((id) => socket.emit(EVENTS.KICK_MEMBER, { id }), []);
  const transferHost = useCallback((id) => socket.emit(EVENTS.TRANSFER_HOST, { id }), []);
  const lockRoom = useCallback((locked) => socket.emit(EVENTS.LOCK_ROOM, { locked }), []);
  const pickTeam = useCallback((team, id) => socket.emit(EVENTS.PICK_TEAM, { team, id }), []);
  const standUp = useCallback((id) => socket.emit(EVENTS.STAND_UP, id ? { id } : {}), []);
  const allowVoice = useCallback((id, on) => socket.emit(EVENTS.VOICE_ALLOW, { id, on }), []);
  const takeSeat = useCallback((wants = true) => socket.emit(EVENTS.TAKE_SEAT, { wants }), []);
  const toggleReviewBoard = useCallback(() => dispatch({ type: 'TOGGLE_REVIEW_BOARD' }), []);

  const playersList = Object.values(state.players || {}).sort(
    (a, b) => (a.slotIndex ?? 0) - (b.slotIndex ?? 0)
  );
  // Spectators see the match from the side of the first player, but nothing on it is "mine"
  const viewerId = spectating ? '' : socket.id;
  const mePlayer = state.players?.[socket.id] || (spectating ? playersList[0] : null) || null;
  const oppPlayer = playersList.find((p) => p.id !== mePlayer?.id) || null;

  return {
    ...state,
    socketId: viewerId,
    room: {
      roomId: state.roomId,
      inside: state.screen !== 'menu',
      me: socket.id,
      players: playersList,
      spectators: Object.values(state.spectators),
      awayIds: Object.keys(state.reconnectingPlayers),
      isHost: Boolean(state.hostId) && state.hostId === socket.id,
      spectating,
      locked: state.locked,
      sides: state.sides,
      wishes: state.wishes,
      game: state.screen === 'rules_ready' ? state.rulesGameType : state.screen,
      seat: spectating ? seatFor(state, socket.id) : null,
      limit: seatFor(state, socket.id).limit,
    },
    myName,
    setMyName,
    myAvatar,
    setMyAvatar,
    inviteRoomId,
    resuming,
    playersList,
    mePlayer,
    oppPlayer,
    actions: {
      changeMe,
      createRoom,
      joinRoom,
      switchRoom,
      clearJoinError,
      dismissInvite,
      leaveRoom,
      selectGame,
      tellSolo,
      linkAccount,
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
      sendSumoBrace,
      throwSumoSnow,
      sendBombInput,
      placeBomb,
      sendIceInput,
      castIce,
      sendSoccerInput,
      pickSoccer,
      sendArcherInput,
      shootArrow,
      pickBlessing,
        sendTunnelInput,
      pickShoes,
      sendAlleyInput,
      playAlley,
      sendMovingInput,
      actMoving,
      sendPoolAim,
      shootPool,
      playUno,
      playLudo,
      playJungle,
      playWall,
      sendChat,
      wishGame,
      shuffleTeams,
      requestRematch,
      requestLobby,
      kickMember,
      transferHost,
      lockRoom,
      pickTeam,
      takeSeat,
      standUp,
      allowVoice,
      toggleReviewBoard,
    },
  };
}
