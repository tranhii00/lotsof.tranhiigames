import { DurableObject } from 'cloudflare:workers';
import {
  COUNTDOWN_MS,
  DEFAULT_SETTINGS,
  EVENTS,
  GAME_META,
  GAME_TYPES,
  MAX_PLAYERS,
  pickFreeAvatar,
  RECONNECT_GRACE_MS,
  WAITING_GRACE_MS,
} from '../shared/protocol.js';
import {
  sanitizeSettings,
  validateChat,
  validateCreateRoom,
  validateGameType,
  validateJoinRoom,
} from './validators.js';
import { forfeitCaro, handleCaroAlarm, handleCaroEvent, initCaro } from './games/caro.js';
import {
  buildOthelloSnapshot,
  forfeitOthello,
  handleOthelloAlarm,
  handleOthelloEvent,
  initOthello,
} from './games/othello.js';
import {
  forfeitSentenceScramble,
  handleSentenceScrambleEvent,
  initSentenceScramble,
} from './games/sentenceScramble.js';
import {
  forfeitWordChain,
  handleWordChainAlarm,
  handleWordChainEvent,
  initWordChain,
} from './games/wordChain.js';
import {
  forfeitWordBuilder,
  handleWordBuilderAlarm,
  handleWordBuilderEvent,
  initWordBuilder,
} from './games/wordBuilder.js';
import {
  buildTankClientSnapshot,
  eliminateTankPlayer,
  forfeitRicochetTanks,
  handleRicochetTanksAlarm,
  handleRicochetTanksEvent,
  initRicochetTanks,
  startTankRound,
} from './games/ricochetTanks.js';
import {
  buildSumoClientSnapshot,
  eliminateSumoPlayer,
  forfeitSumoArena,
  handleSumoAlarm,
  handleSumoEvent,
  initSumoArena,
  startSumoRound,
} from './games/sumoArena.js';
import {
  buildBombClientSnapshot,
  eliminateBombPlayer,
  forfeitBombArena,
  handleBombAlarm,
  handleBombEvent,
  initBombArena,
  startBombRound,
} from './games/bombArena.js';
import {
  applySoccerPick,
  buildSoccerClientSnapshot,
  eliminateSoccerPlayer,
  forfeitHeadSoccer,
  handleSoccerEvent,
  initHeadSoccer,
  refreshSoccerPicks,
  startSoccerMatch,
} from './games/headSoccer.js';
import {
  buildPoolClientSnapshot,
  eliminatePoolPlayer,
  forfeitPool,
  handlePoolAlarm,
  handlePoolEvent,
  initPool,
} from './games/pool.js';

function vnTime() {
  return new Date().toLocaleTimeString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Ho_Chi_Minh',
  });
}

function defaultAllSettings() {
  return {
    [GAME_TYPES.CARO]: { ...DEFAULT_SETTINGS.caro },
    [GAME_TYPES.OTHELLO]: { ...DEFAULT_SETTINGS.othello },
    [GAME_TYPES.SENTENCE_SCRAMBLE]: { ...DEFAULT_SETTINGS.sentence_scramble },
    [GAME_TYPES.WORD_CHAIN]: { ...DEFAULT_SETTINGS.word_chain },
    [GAME_TYPES.ENGLISH_WORD_BUILDER]: { ...DEFAULT_SETTINGS.english_word_builder },
    [GAME_TYPES.RICOCHET_TANKS]: { ...DEFAULT_SETTINGS.ricochet_tanks },
    [GAME_TYPES.SUMO_ARENA]: { ...DEFAULT_SETTINGS.sumo_arena },
    [GAME_TYPES.BOMB_ARENA]: { ...DEFAULT_SETTINGS.bomb_arena },
    [GAME_TYPES.HEAD_SOCCER]: { ...DEFAULT_SETTINGS.head_soccer },
    [GAME_TYPES.POOL]: { ...DEFAULT_SETTINGS.pool },
  };
}

export class GameRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.room = null;
    this.tankRuntime = null;
    this.sumoRuntime = null;
    this.bombRuntime = null;
    this.soccerRuntime = null;
    this.tankTickInterval = null;
    ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS state (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL
        )
      `);
    });
  }

  startTankLoop(fn, intervalMs = 50) {
    this.stopTankLoop();
    this.tankTickInterval = setInterval(fn, intervalMs);
  }

  stopTankLoop() {
    if (this.tankTickInterval !== null) {
      clearInterval(this.tankTickInterval);
      this.tankTickInterval = null;
    }
  }

  // ── SQLite State & Multi-Timer Queue Helpers ───────────────────
  sysMsg(text) {
    return { system: true, message: text, time: vnTime() };
  }

  loadRoom() {
    if (this.room !== null) return this.room;
    const rows = this.ctx.storage.sql
      .exec("SELECT value FROM state WHERE key = 'room'")
      .toArray();
    if (rows.length > 0) {
      this.room = JSON.parse(rows[0].value);
    }
    return this.room;
  }

  saveRoom(room) {
    this.room = room;
    if (room === null) {
      this.ctx.storage.sql.exec("DELETE FROM state WHERE key = 'room'");
    } else {
      this.ctx.storage.sql.exec(
        "INSERT OR REPLACE INTO state (key, value) VALUES ('room', ?)",
        JSON.stringify(room)
      );
    }
  }

  loadTimers() {
    const rows = this.ctx.storage.sql
      .exec("SELECT value FROM state WHERE key = 'timers'")
      .toArray();
    return rows.length > 0 ? JSON.parse(rows[0].value) : [];
  }

  async saveTimers(timers) {
    if (timers.length === 0) {
      this.ctx.storage.sql.exec("DELETE FROM state WHERE key = 'timers'");
      await this.ctx.storage.deleteAlarm();
      return;
    }
    this.ctx.storage.sql.exec(
      "INSERT OR REPLACE INTO state (key, value) VALUES ('timers', ?)",
      JSON.stringify(timers)
    );
    const earliest = Math.min(...timers.map((t) => t.runAt));
    await this.ctx.storage.setAlarm(Math.max(Date.now() + 20, earliest));
  }

  async scheduleNamedTimer(name, delayMs, meta) {
    const timers = this.loadTimers().filter((t) => t.name !== name);
    timers.push({
      name,
      runAt: Date.now() + Math.max(50, delayMs),
      token: crypto.randomUUID(),
      meta,
    });
    await this.saveTimers(timers);
  }

  async clearNamedTimer(name) {
    const timers = this.loadTimers().filter((t) => t.name !== name);
    await this.saveTimers(timers);
  }

  // Convenience wrappers used by game engines (always scoped to 'game' slot)
  async scheduleAlarm(delayMs, meta) {
    await this.scheduleNamedTimer('game', delayMs, meta);
  }

  async clearAlarm() {
    await this.clearNamedTimer('game');
  }

  async cleanupRoom() {
    this.stopTankLoop();
    this.tankRuntime = null;
    this.sumoRuntime = null;
    this.bombRuntime = null;
    this.soccerRuntime = null;
    this.saveRoom(null);
    await this.saveTimers([]);
  }

  recordWin(room, winnerId) {
    if (winnerId && room.players[winnerId]) {
      room.players[winnerId].score = (room.players[winnerId].score || 0) + 1;
    }
  }

  getHostId(room) {
    return Object.keys(room.players).find((id) => room.players[id].role === 'host') || null;
  }

  nextSlotIndex(room) {
    const used = new Set(Object.values(room.players || {}).map((p) => p.slotIndex));
    for (let i = 0; i < MAX_PLAYERS; i++) {
      if (!used.has(i)) return i;
    }
    return Object.keys(room.players || {}).length;
  }

  // RPC method called by Worker entrypoint to avoid room ID collisions
  async isAvailable() {
    const room = this.loadRoom();
    if (!room) return true;
    // If no active sockets and no active reconnect grace timers remain, reclaim room
    const hasLiveSocket = this.ctx.getWebSockets().length > 0;
    const hasReconnectTimer = this.loadTimers().some((t) => t.name.startsWith('reconnect:'));
    if (!hasLiveSocket && !hasReconnectTimer) {
      await this.cleanupRoom();
      return true;
    }
    return false;
  }

  // ── WebSocket Transport Helpers ────────────────────────────────
  sendWs(ws, event, payload) {
    try {
      ws.send(JSON.stringify({ event, payload }));
    } catch {
      // ignore closed socket
    }
  }

  sendTo(clientId, event, payload) {
    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment();
      if (att && att.clientId === clientId) {
        this.sendWs(ws, event, payload);
      }
    }
  }

  broadcast(event, payload, excludeClientId = null) {
    const room = this.loadRoom();
    if (!room) return;
    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment();
      if (!att) continue;
      if (excludeClientId && att.clientId === excludeClientId) continue;
      if (room.players && room.players[att.clientId]) {
        this.sendWs(ws, event, payload);
      }
    }
  }

  // Build client-safe snapshot for ROOM_STATE_SYNC on reconnect / F5 resume
  buildClientSnapshot(room, clientId) {
    const hostId = this.getHostId(room);
    const gs = room.gameState;
    let gameSnapshot = null;
    let turnTimer = null;

    if (gs && room.selectedGame === GAME_TYPES.CARO) {
      gameSnapshot = {
        board: gs.board,
        turn: gs.turn,
        xPlayerId: gs.xPlayerId,
        oPlayerId: gs.oPlayerId,
        lastMove: gs.lastMove,
        winningLine: gs.winningLine,
        turnDuration: gs.settings?.turnMs ?? DEFAULT_SETTINGS.caro.turnMs,
        settings: gs.settings,
      };
      if (room.status === 'playing' && gs.turnStartedAt && gs.settings?.turnMs > 0) {
        turnTimer = { timestamp: gs.turnStartedAt, duration: gs.settings.turnMs };
      }
    } else if (gs && room.selectedGame === GAME_TYPES.OTHELLO) {
      gameSnapshot = buildOthelloSnapshot(room);
      if (room.status === 'playing' && gs.turnStartedAt && gs.settings?.turnMs > 0) {
        turnTimer = { timestamp: gs.turnStartedAt, duration: gs.settings.turnMs };
      }
    } else if (gs && room.selectedGame === GAME_TYPES.SENTENCE_SCRAMBLE) {
      const pState = gs.playersState?.[clientId] || { sentenceIndex: 0, completed: 0 };
      const cur = gs.matchSentences?.[pState.sentenceIndex];
      gameSnapshot = {
        round: pState.sentenceIndex + 1,
        totalRounds: gs.targetScore,
        words: cur ? cur.words : [],
        scores: gs.scores,
        targetScore: gs.targetScore,
        settings: gs.settings,
      };
    } else if (gs && room.selectedGame === GAME_TYPES.WORD_CHAIN) {
      gameSnapshot = {
        activePlayerId: gs.activePlayerId,
        currentWord: gs.currentWord,
        requiredLetter: gs.currentWord.slice(-1).toLowerCase(),
        hp: gs.hp,
        maxHp: gs.maxHp,
        wordList: gs.usedWords,
        wordHistory: gs.wordHistory,
        turnDuration: gs.settings?.turnMs ?? DEFAULT_SETTINGS.word_chain.turnMs,
        settings: gs.settings,
      };
      if (room.status === 'playing' && gs.turnStartedAt) {
        turnTimer = {
          timestamp: gs.turnStartedAt,
          duration: gs.settings?.turnMs ?? DEFAULT_SETTINGS.word_chain.turnMs,
        };
      }
    } else if (gs && room.selectedGame === GAME_TYPES.ENGLISH_WORD_BUILDER) {
      let skipState = null;
      if (gs.skippedFirstPlayerId && gs.skipTimerStart) {
        const elapsed = Date.now() - gs.skipTimerStart;
        const timeLeftMs = Math.max(0, gs.skipDuration - elapsed);
        skipState = {
          skippedFirstPlayerId: gs.skippedFirstPlayerId,
          timeLeftMs,
          canOpponentSkip: timeLeftMs > 10_000,
        };
      }
      gameSnapshot = {
        round: gs.round,
        targetScore: gs.targetScore,
        phase: gs.phase,
        firstLetterPlayerId: gs.firstLetterPlayerId,
        lastLetterPlayerId: gs.lastLetterPlayerId,
        firstLetter: gs.phase === 'setting' ? '' : gs.firstLetter || '',
        lastLetter: gs.phase === 'setting' ? '' : gs.lastLetter || '',
        lettersSubmitted: gs.lettersSubmitted,
        myLetter: (clientId === gs.firstLetterPlayerId ? gs.firstLetter : gs.lastLetter) || '',
        scores: gs.scores,
        minLength: gs.settings?.minLength ?? 2,
        skipState,
        settings: gs.settings,
      };
      if (room.status === 'playing' && gs.phase === 'setting' && gs.settingStartedAt && gs.settings?.settingMs > 0) {
        turnTimer = { timestamp: gs.settingStartedAt, duration: gs.settings.settingMs };
      }
    } else if (gs && room.selectedGame === GAME_TYPES.RICOCHET_TANKS) {
      gameSnapshot = buildTankClientSnapshot(this, room);
    } else if (gs && room.selectedGame === GAME_TYPES.SUMO_ARENA) {
      gameSnapshot = buildSumoClientSnapshot(this, room);
    } else if (gs && room.selectedGame === GAME_TYPES.BOMB_ARENA) {
      gameSnapshot = buildBombClientSnapshot(this, room);
    } else if (gs && room.selectedGame === GAME_TYPES.HEAD_SOCCER) {
      gameSnapshot = buildSoccerClientSnapshot(this, room);
    } else if (gs && room.selectedGame === GAME_TYPES.POOL) {
      gameSnapshot = buildPoolClientSnapshot(room, clientId);
    }

    const finishedInfo =
      room.status === 'finished' && gs
        ? {
            winnerId: gs.lastWinnerId ?? null,
            winnerTeam: gs.lastWinnerTeam ?? null,
            winnerName:
              gs.lastWinnerName ||
              (gs.lastWinnerId ? room.players[gs.lastWinnerId]?.name || '' : ''),
            winner: gs.lastWinner ?? null,
            reason: gs.lastReason || 'win',
            scores: gs.scores || null,
            stats: gs.lastStats || null,
            teamMap: gs.teamMap || null,
            rematchRequests: gs.rematchRequests || {},
            lobbyRequests: gs.lobbyRequests || {},
          }
        : null;

    const reconnectingPlayers = {};
    const nowMs = Date.now();
    for (const [pid, deadline] of Object.entries(room.disconnectedPlayers || {})) {
      if (pid !== clientId && room.players[pid] && deadline > nowMs) {
        reconnectingPlayers[pid] = {
          clientId: pid,
          playerName: room.players[pid].name,
          timeoutMs: Math.max(0, deadline - nowMs),
        };
      }
    }

    return {
      roomId: room.id,
      status: room.status,
      selectedGame: room.selectedGame,
      hostId,
      players: room.players,
      settings: room.settings,
      readyStatus: room.readyStatus || {},
      reconnectingPlayers,
      gameSnapshot,
      finishedInfo,
      turnTimer,
      serverNow: nowMs,
    };
  }

  // ── HTTP -> WebSocket Upgrade ──────────────────────────────────
  async fetch(request) {
    const upgradeHeader = request.headers.get('Upgrade');
    if (!upgradeHeader || upgradeHeader.toLowerCase() !== 'websocket') {
      return new Response('Expected Upgrade: websocket', { status: 426 });
    }

    const url = new URL(request.url);
    const roomId = (url.searchParams.get('roomId') || '').trim().toUpperCase();
    const clientId = (url.searchParams.get('clientId') || crypto.randomUUID()).trim();

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);

    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({
      clientId,
      roomId,
      origin: url.origin,
      connId: crypto.randomUUID(),
    });

    return new Response(null, { status: 101, webSocket: client });
  }

  // ── Game Dispatch Helpers ──────────────────────────────────────
  async initializeSelectedGame(room) {
    room.status = 'playing';
    this.saveRoom(room);

    if (room.selectedGame === GAME_TYPES.CARO) {
      await initCaro(this, room);
    } else if (room.selectedGame === GAME_TYPES.OTHELLO) {
      await initOthello(this, room);
    } else if (room.selectedGame === GAME_TYPES.SENTENCE_SCRAMBLE) {
      await initSentenceScramble(this, room);
    } else if (room.selectedGame === GAME_TYPES.WORD_CHAIN) {
      await initWordChain(this, room);
    } else if (room.selectedGame === GAME_TYPES.ENGLISH_WORD_BUILDER) {
      await initWordBuilder(this, room);
    } else if (room.selectedGame === GAME_TYPES.RICOCHET_TANKS) {
      await initRicochetTanks(this, room);
    } else if (room.selectedGame === GAME_TYPES.SUMO_ARENA) {
      await initSumoArena(this, room);
    } else if (room.selectedGame === GAME_TYPES.BOMB_ARENA) {
      await initBombArena(this, room);
    } else if (room.selectedGame === GAME_TYPES.HEAD_SOCCER) {
      await initHeadSoccer(this, room);
    } else if (room.selectedGame === GAME_TYPES.POOL) {
      await initPool(this, room);
    }
  }

  async maybeStartCountdown(room) {
    if (room.status !== 'rules_ready') return false;
    const playerIds = Object.keys(room.players);
    const allReady = playerIds.length >= 2 && playerIds.every((id) => room.readyStatus?.[id] === true);
    if (!allReady) return false;

    room.status = 'countdown';
    room.gameState = null;
    this.saveRoom(room);
    this.broadcast(EVENTS.START_COUNTDOWN, {
      gameType: room.selectedGame,
      durationMs: COUNTDOWN_MS,
    });
    await this.scheduleAlarm(COUNTDOWN_MS, { type: 'start_game' });
    return true;
  }

  /**
   * Action games keep the running round in memory only. If the Durable Object was restarted mid-round
   * (deploy, eviction), replay that round so returning players do not stare at an empty arena.
   */
  async restoreLostActionRound(room) {
    if (room.status !== 'playing' || room.gameState?.phase !== 'fighting') return;
    if (room.selectedGame === GAME_TYPES.SUMO_ARENA && !this.sumoRuntime) {
      startSumoRound(this, room);
    } else if (room.selectedGame === GAME_TYPES.BOMB_ARENA && !this.bombRuntime) {
      startBombRound(this, room);
    } else if (room.selectedGame === GAME_TYPES.HEAD_SOCCER && !this.soccerRuntime) {
      startSoccerMatch(this, room);
    } else if (room.selectedGame === GAME_TYPES.RICOCHET_TANKS && !this.tankRuntime) {
      await startTankRound(this, room);
    }
  }

  async broadcastVoteProgress(room, type, requestsMap, lastVoterId = null) {
    const activeIds = Object.keys(room.players);
    const total = activeIds.length;
    const validIds = activeIds.filter((id) => Boolean(requestsMap?.[id]));
    const count = validIds.length;
    const evt = type === 'rematch' ? EVENTS.REMATCH_UPDATE : EVENTS.LOBBY_UPDATE;

    if (count === 0) {
      this.broadcast(evt, null);
      return false;
    }

    if (total >= 2 && count >= total) {
      if (type === 'rematch') {
        this.stopTankLoop();
        room.status = 'countdown';
        room.gameState = null;
        this.saveRoom(room);
        this.broadcast(EVENTS.START_COUNTDOWN, {
          gameType: room.selectedGame,
          durationMs: COUNTDOWN_MS,
          isRematch: true,
        });
        await this.scheduleAlarm(COUNTDOWN_MS, { type: 'start_game' });
      } else {
        this.stopTankLoop();
        this.tankRuntime = null;
        this.sumoRuntime = null;
        this.bombRuntime = null;
        this.soccerRuntime = null;
        await this.clearAlarm();
        room.status = 'lobby';
        room.selectedGame = null;
        room.gameState = null;
        room.readyStatus = {};
        this.saveRoom(room);

        this.broadcast(EVENTS.RETURNED_TO_LOBBY, {
          roomId: room.id,
          hostId: this.getHostId(room),
          players: room.players,
          settings: room.settings,
        });
        this.broadcast(EVENTS.SYSTEM_MSG, this.sysMsg('Mọi người đã quay lại Sảnh chờ.'));
      }
      return true;
    }

    this.saveRoom(room);
    const voterName = (lastVoterId && room.players[lastVoterId]?.name) || room.players[validIds[0]]?.name || 'Người chơi';
    const progressTag = total > 2 ? ` (${count}/${total})` : '';

    for (const pid of activeIds) {
      const byMe = Boolean(requestsMap[pid]);
      const msg = byMe
        ? type === 'rematch'
          ? `Đang đợi người chơi khác đồng ý chơi lại${progressTag}...`
          : `Đang đợi người chơi khác đồng ý về Sảnh${progressTag}...`
        : type === 'rematch'
          ? `${voterName} muốn chơi ván nữa${progressTag}.`
          : `${voterName} muốn về Sảnh chọn game khác${progressTag}.`;

      this.sendTo(pid, evt, { msg, requested: true, byMe, count, total });
    }
    return false;
  }

  async removePlayerFromRoom(room, leavingId, reason = 'left') {
    const leavingPlayer = room.players?.[leavingId];
    if (!leavingPlayer) return;

    delete room.players[leavingId];
    if (room.tokens) delete room.tokens[leavingId];
    if (room.readyStatus) delete room.readyStatus[leavingId];
    if (room.disconnectedPlayers) delete room.disconnectedPlayers[leavingId];
    await this.clearNamedTimer(`reconnect:${leavingId}`);

    // Reassign host if the host left
    const remainingPlayers = Object.values(room.players).sort(
      (a, b) => (a.slotIndex ?? 0) - (b.slotIndex ?? 0)
    );
    if (remainingPlayers.length > 0 && !this.getHostId(room)) {
      remainingPlayers[0].role = 'host';
    }

    // Close entire room if fewer than 2 players remain
    if (remainingPlayers.length < 2) {
      const msgText =
        reason === 'timeout'
          ? `${leavingPlayer.name} không kết nối lại kịp.`
          : `${leavingPlayer.name} đã rời phòng.`;
      this.broadcast(EVENTS.OPPONENT_DISCONNECTED, { reason, clientId: leavingId }, leavingId);
      this.broadcast(EVENTS.SYSTEM_MSG, this.sysMsg(msgText), leavingId);
      await this.cleanupRoom();
      return;
    }

    // 2 or 3 players still remain -> keep room alive!
    const hostId = this.getHostId(room);
    const leaveMsg =
      reason === 'timeout'
        ? `${leavingPlayer.name} không kết nối lại kịp và đã bị loại khỏi phòng.`
        : `${leavingPlayer.name} đã rời phòng.`;

    this.saveRoom(room);
    this.broadcast(
      EVENTS.PLAYER_LEFT,
      {
        clientId: leavingId,
        playerName: leavingPlayer.name,
        reason,
        hostId,
        players: room.players,
      },
      leavingId
    );
    this.broadcast(EVENTS.SYSTEM_MSG, this.sysMsg(leaveMsg), leavingId);

    if (room.status === 'rules_ready') {
      // Auto-reset 2v2 to FFA if room dropped below 4 players
      if (
        room.selectedGame === GAME_TYPES.RICOCHET_TANKS &&
        remainingPlayers.length < 4 &&
        room.settings?.[GAME_TYPES.RICOCHET_TANKS]?.teamMode === '2v2'
      ) {
        room.settings[GAME_TYPES.RICOCHET_TANKS] = {
          ...room.settings[GAME_TYPES.RICOCHET_TANKS],
          teamMode: 'ffa',
        };
        this.saveRoom(room);
        this.broadcast(EVENTS.SETTINGS_UPDATED, {
          gameType: GAME_TYPES.RICOCHET_TANKS,
          settings: room.settings[GAME_TYPES.RICOCHET_TANKS],
        });
      }
      if (room.selectedGame === GAME_TYPES.HEAD_SOCCER) this.publishSoccerPicks(room, refreshSoccerPicks(room));
      this.broadcast(EVENTS.READY_UPDATE, { readyStatus: room.readyStatus || {} });
      await this.maybeStartCountdown(room);
    } else if (room.status === 'playing' && room.selectedGame === GAME_TYPES.RICOCHET_TANKS) {
      await eliminateTankPlayer(this, room, leavingId, reason);
    } else if (room.status === 'playing' && room.selectedGame === GAME_TYPES.SUMO_ARENA) {
      await eliminateSumoPlayer(this, room, leavingId, reason);
    } else if (room.status === 'playing' && room.selectedGame === GAME_TYPES.BOMB_ARENA) {
      await eliminateBombPlayer(this, room, leavingId, reason);
    } else if (room.status === 'playing' && room.selectedGame === GAME_TYPES.HEAD_SOCCER) {
      await eliminateSoccerPlayer(this, room, leavingId, reason);
    } else if (room.status === 'playing' && room.selectedGame === GAME_TYPES.POOL) {
      await eliminatePoolPlayer(this, room, leavingId, reason);
    } else if (room.status === 'finished' && room.gameState) {
      if (room.gameState.rematchRequests) delete room.gameState.rematchRequests[leavingId];
      if (room.gameState.lobbyRequests) delete room.gameState.lobbyRequests[leavingId];
      const started = await this.broadcastVoteProgress(room, 'rematch', room.gameState.rematchRequests);
      if (!started && room.gameState) {
        await this.broadcastVoteProgress(room, 'lobby', room.gameState.lobbyRequests);
      }
    }
  }

  publishSoccerPicks(room, settings) {
    this.saveRoom(room);
    this.broadcast(EVENTS.SETTINGS_UPDATED, { gameType: GAME_TYPES.HEAD_SOCCER, settings });
  }

  // ── Durable Object Alarm Dispatcher ────────────────────────────
  async alarm() {
    const now = Date.now();
    const allTimers = this.loadTimers();
    const due = allTimers.filter((t) => t.runAt <= now + 35);
    const remaining = allTimers.filter((t) => t.runAt > now + 35);
    await this.saveTimers(remaining);

    for (const timer of due) {
      const room = this.loadRoom();
      if (!room) {
        await this.saveTimers([]);
        return;
      }

      if (timer.name.startsWith('reconnect:')) {
        const missingId = timer.meta?.clientId;
        if (missingId && room.disconnectedPlayers?.[missingId]) {
          await this.removePlayerFromRoom(room, missingId, 'timeout');
          if (!this.loadRoom()) return;
        }
        continue;
      }

      const meta = timer.meta || {};
      if (meta.type === 'start_game') {
        if (room.status === 'countdown') {
          await this.initializeSelectedGame(room);
        }
        continue;
      }

      if (room.selectedGame === GAME_TYPES.CARO) {
        await handleCaroAlarm(this, room, meta);
      } else if (room.selectedGame === GAME_TYPES.OTHELLO) {
        await handleOthelloAlarm(this, room, meta);
      } else if (room.selectedGame === GAME_TYPES.WORD_CHAIN) {
        await handleWordChainAlarm(this, room, meta);
      } else if (room.selectedGame === GAME_TYPES.ENGLISH_WORD_BUILDER) {
        await handleWordBuilderAlarm(this, room, meta);
      } else if (room.selectedGame === GAME_TYPES.RICOCHET_TANKS) {
        await handleRicochetTanksAlarm(this, room, meta);
      } else if (room.selectedGame === GAME_TYPES.SUMO_ARENA) {
        await handleSumoAlarm(this, room, meta);
      } else if (room.selectedGame === GAME_TYPES.BOMB_ARENA) {
        await handleBombAlarm(this, room, meta);
      } else if (room.selectedGame === GAME_TYPES.POOL) {
        await handlePoolAlarm(this, room, meta);
      }
    }
  }

  // ── WebSocket Hibernation Message Handler ──────────────────────
  async webSocketMessage(ws, rawMessage) {
    const att = ws.deserializeAttachment();
    if (!att) return;
    const { clientId, roomId, origin, connId } = att;

    let parsed;
    try {
      parsed = JSON.parse(
        typeof rawMessage === 'string' ? rawMessage : new TextDecoder().decode(rawMessage)
      );
    } catch {
      return;
    }

    const event = parsed?.event;
    const payload = parsed?.payload ?? {};
    if (event === EVENTS.PING) {
      this.sendWs(ws, EVENTS.PONG, { clientTime: payload?.t ?? null, serverTime: Date.now() });
      return;
    }

    const room = this.loadRoom();

    // ── CREATE ROOM ────────────────────────────────────────────
    if (event === EVENTS.CREATE_ROOM) {
      const v = validateCreateRoom(payload);
      if (!v.ok) {
        this.sendWs(ws, EVENTS.JOIN_ERROR, v.error);
        ws.close(1000, 'invalid_create');
        return;
      }
      if (
        room &&
        this.ctx.getWebSockets().some((s) => s !== ws && room.players[s.deserializeAttachment()?.clientId])
      ) {
        this.sendWs(ws, EVENTS.JOIN_ERROR, 'Phòng đã tồn tại, vui lòng thử lại!');
        ws.close(1000, 'room_exists');
        return;
      }

      const sessionToken = crypto.randomUUID();
      const newRoom = {
        id: roomId,
        status: 'waiting',
        selectedGame: null,
        settings: defaultAllSettings(),
        gameCounts: {},
        tokens: { [clientId]: sessionToken },
        disconnectedPlayers: {},
        players: {
          [clientId]: {
            id: clientId,
            name: v.playerName,
            role: 'host',
            slotIndex: 0,
            score: 0,
            avatar: v.avatar,
          },
        },
        gameState: null,
      };
      this.saveRoom(newRoom);
      this.sendWs(ws, EVENTS.ROOM_CREATED, {
        roomId,
        role: 'host',
        sessionToken,
        settings: newRoom.settings,
      });
      return;
    }

    // ── JOIN ROOM ──────────────────────────────────────────────
    if (event === EVENTS.JOIN_ROOM) {
      const v = validateJoinRoom(payload);
      if (!v.ok) {
        this.sendWs(ws, EVENTS.JOIN_ERROR, v.error);
        ws.close(1000, 'invalid_join');
        return;
      }

      if (!room) {
        this.sendWs(ws, EVENTS.JOIN_ERROR, 'Phòng không tồn tại hoặc đã đóng!');
        ws.close(1000, 'room_not_found');
        return;
      }
      if (room.status !== 'waiting' && room.status !== 'lobby') {
        this.sendWs(ws, EVENTS.JOIN_ERROR, 'Phòng đang trong trận! Nhờ bạn trong phòng quay về Sảnh rồi vào lại.');
        ws.close(1000, 'room_busy');
        return;
      }
      if (Object.keys(room.players).length >= MAX_PLAYERS) {
        this.sendWs(ws, EVENTS.JOIN_ERROR, `Phòng đã đủ ${MAX_PLAYERS} người chơi!`);
        ws.close(1000, 'room_full');
        return;
      }
      if (room.players[clientId]) {
        this.sendWs(ws, EVENTS.JOIN_ERROR, 'Bạn đã ở trong phòng này rồi!');
        ws.close(1000, 'duplicate_join');
        return;
      }

      const wasWaiting = room.status === 'waiting';
      const avatar = pickFreeAvatar(v.avatar, Object.values(room.players));
      const sessionToken = crypto.randomUUID();
      room.tokens = { ...(room.tokens || {}), [clientId]: sessionToken };
      room.players[clientId] = {
        id: clientId,
        name: v.playerName,
        role: 'guest',
        slotIndex: this.nextSlotIndex(room),
        score: 0,
        avatar,
      };
      room.status = 'lobby';
      this.saveRoom(room);

      const hostId = this.getHostId(room);
      if (wasWaiting) {
        for (const pid of Object.keys(room.players)) {
          this.sendTo(pid, EVENTS.ROOM_READY, {
            roomId: room.id,
            hostId,
            players: room.players,
            settings: room.settings,
            sessionToken: room.tokens[pid],
          });
        }
      } else {
        this.sendTo(clientId, EVENTS.ROOM_READY, {
          roomId: room.id,
          hostId,
          players: room.players,
          settings: room.settings,
          sessionToken,
        });
        this.broadcast(
          EVENTS.PLAYER_JOINED,
          {
            player: room.players[clientId],
            hostId,
            players: room.players,
          },
          clientId
        );
      }
      for (const [pid, deadline] of Object.entries(room.disconnectedPlayers || {})) {
        this.sendTo(clientId, EVENTS.OPPONENT_RECONNECTING, {
          clientId: pid,
          playerName: room.players[pid]?.name,
          timeoutMs: Math.max(0, deadline - Date.now()),
        });
      }
      const totalNow = Object.keys(room.players).length;
      this.broadcast(
        EVENTS.SYSTEM_MSG,
        this.sysMsg(`${v.playerName} đã tham gia phòng (${totalNow}/${MAX_PLAYERS}).`)
      );
      if (avatar.id !== v.avatar.id) {
        this.sendTo(
          clientId,
          EVENTS.SYSTEM_MSG,
          this.sysMsg(`${v.avatar.name} đã có người chọn, bạn chơi bằng ${avatar.name} nha.`)
        );
      }
      return;
    }

    // ── RESUME ROOM (Reconnect / F5 Recovery) ──────────────────
    if (event === EVENTS.RESUME_ROOM) {
      const token = typeof payload?.sessionToken === 'string' ? payload.sessionToken : '';
      if (!room || !room.players?.[clientId] || !token || room.tokens?.[clientId] !== token) {
        this.sendWs(ws, EVENTS.JOIN_ERROR, 'Phiên phòng cũ đã hết hạn.');
        ws.close(1000, 'resume_failed');
        return;
      }

      // Close any stale duplicate socket belonging to same clientId
      for (const other of this.ctx.getWebSockets()) {
        const oAtt = other.deserializeAttachment();
        if (oAtt && oAtt.clientId === clientId && oAtt.connId !== connId) {
          try {
            other.close(1000, 'replaced');
          } catch {
            // ignore
          }
        }
      }

      const wasDisconnected = Boolean(room.disconnectedPlayers?.[clientId]);
      if (room.disconnectedPlayers) delete room.disconnectedPlayers[clientId];
      await this.clearNamedTimer(`reconnect:${clientId}`);
      this.saveRoom(room);

      // The returning page starts with no key held, so the character must not keep its old steering
      const steered = this.tankRuntime?.tanks[clientId] ?? this.sumoRuntime?.players[clientId];
      if (steered) Object.assign(steered, { mx: 0, my: 0 });
      const bomber = this.bombRuntime?.players[clientId];
      if (bomber) Object.assign(bomber, { d: 0, d2: 0 });
      const footballer = this.soccerRuntime?.state.players[clientId];
      if (footballer) Object.assign(footballer, { held: 0, press: 0 });

      this.sendWs(ws, EVENTS.ROOM_STATE_SYNC, this.buildClientSnapshot(room, clientId));
      await this.restoreLostActionRound(room);

      if (wasDisconnected) {
        const playerName = room.players[clientId].name;
        this.broadcast(EVENTS.OPPONENT_RECONNECTED, { clientId, playerName }, clientId);
        this.broadcast(EVENTS.SYSTEM_MSG, this.sysMsg(`${playerName} đã kết nối lại.`), clientId);
      }
      return;
    }

    // Every subsequent event requires valid room membership
    if (!room || !room.players?.[clientId]) return;

    // ── UPDATE SETTINGS (All Players in Room) ──────────────────
    if (event === EVENTS.UPDATE_SETTINGS) {
      if (room.status !== 'lobby' && room.status !== 'rules_ready') return;
      const gameType = payload?.gameType || room.selectedGame;
      if (!validateGameType(gameType)) return;

      const sanitized = sanitizeSettings(gameType, payload?.settings);
      if (
        gameType === GAME_TYPES.RICOCHET_TANKS &&
        sanitized.teamMode === '2v2' &&
        Object.keys(room.players).length < 4
      ) {
        sanitized.teamMode = 'ffa';
      }
      // Teams and skills belong to each player and never travel with the shared settings
      if (gameType === GAME_TYPES.HEAD_SOCCER) sanitized.picks = refreshSoccerPicks(room).picks;
      room.settings = { ...(room.settings || defaultAllSettings()), [gameType]: sanitized };

      // Reset ready flags if settings changed during rules_ready so everyone confirms updated rules
      if (room.status === 'rules_ready' && room.selectedGame === gameType) {
        room.readyStatus = {};
        for (const id of Object.keys(room.players)) room.readyStatus[id] = false;
        this.broadcast(EVENTS.READY_UPDATE, { readyStatus: room.readyStatus });
      }
      this.saveRoom(room);
      this.broadcast(EVENTS.SETTINGS_UPDATED, { gameType, settings: sanitized });
      this.broadcast(
        EVENTS.SYSTEM_MSG,
        this.sysMsg(`${room.players[clientId].name} đã cập nhật cài đặt trận đấu.`)
      );
      return;
    }

    // ── HEAD SOCCER: pick my skill or change sides ─────────────
    if (event === EVENTS.SOCCER_PICK) {
      if (room.status !== 'rules_ready' || room.selectedGame !== GAME_TYPES.HEAD_SOCCER) return;
      const teamsChanged = applySoccerPick(room, clientId, payload);
      if (teamsChanged) {
        room.readyStatus = Object.fromEntries(Object.keys(room.players).map((id) => [id, false]));
        this.broadcast(EVENTS.READY_UPDATE, { readyStatus: room.readyStatus });
      }
      this.publishSoccerPicks(room, room.settings[GAME_TYPES.HEAD_SOCCER]);
      return;
    }

    // ── SELECT GAME ────────────────────────────────────────────
    if (event === EVENTS.SELECT_GAME) {
      const { gameType } = payload;
      if (room.status !== 'lobby' || !validateGameType(gameType)) return;

      const playerCount = Object.keys(room.players).length;
      const meta = GAME_META[gameType];
      const maxAllowed = meta?.maxPlayers ?? 2;
      if (playerCount > maxAllowed) {
        this.sendTo(
          clientId,
          EVENTS.SYSTEM_MSG,
          this.sysMsg(`${meta?.title || 'Trò chơi này'} chỉ hỗ trợ tối đa ${maxAllowed} người (phòng đang có ${playerCount} người).`)
        );
        return;
      }

      if (
        gameType === GAME_TYPES.RICOCHET_TANKS &&
        playerCount < 4 &&
        room.settings?.[GAME_TYPES.RICOCHET_TANKS]?.teamMode === '2v2'
      ) {
        room.settings[GAME_TYPES.RICOCHET_TANKS] = {
          ...room.settings[GAME_TYPES.RICOCHET_TANKS],
          teamMode: 'ffa',
        };
      }

      if (gameType === GAME_TYPES.HEAD_SOCCER) refreshSoccerPicks(room);
      room.selectedGame = gameType;
      room.status = 'rules_ready';
      room.readyStatus = {};
      for (const id of Object.keys(room.players)) room.readyStatus[id] = false;
      this.saveRoom(room);

      this.broadcast(EVENTS.GAME_SELECTED, {
        gameType,
        readyStatus: room.readyStatus,
        settings: room.settings?.[gameType] || DEFAULT_SETTINGS[gameType],
      });
      return;
    }

    // ── CANCEL GAME SELECT (Back to Lobby from RulesReady) ─────
    if (event === EVENTS.CANCEL_GAME_SELECT) {
      if (room.status !== 'rules_ready') return;
      room.status = 'lobby';
      room.selectedGame = null;
      room.readyStatus = {};
      this.saveRoom(room);

      this.broadcast(EVENTS.RETURNED_TO_LOBBY, {
        roomId: room.id,
        hostId: this.getHostId(room),
        players: room.players,
        settings: room.settings,
      });
      return;
    }

    // ── PLAYER READY / UNREADY ─────────────────────────────────
    if (event === EVENTS.PLAYER_READY || event === EVENTS.PLAYER_UNREADY) {
      if (room.status !== 'rules_ready') return;
      if (!room.readyStatus) room.readyStatus = {};
      room.readyStatus[clientId] = event === EVENTS.PLAYER_READY;

      this.broadcast(EVENTS.READY_UPDATE, { readyStatus: room.readyStatus });

      const started = await this.maybeStartCountdown(room);
      if (!started) {
        this.saveRoom(room);
      }
      return;
    }

    // ── FORFEIT GAME (Concede without destroying room) ─────────
    if (event === EVENTS.FORFEIT_GAME) {
      if (room.status !== 'playing') return;
      if (room.selectedGame === GAME_TYPES.RICOCHET_TANKS) {
        await forfeitRicochetTanks(this, room, clientId);
        return;
      }
      if (room.selectedGame === GAME_TYPES.SUMO_ARENA) {
        await forfeitSumoArena(this, room, clientId);
        return;
      }
      if (room.selectedGame === GAME_TYPES.BOMB_ARENA) {
        await forfeitBombArena(this, room, clientId);
        return;
      }
      if (room.selectedGame === GAME_TYPES.HEAD_SOCCER) {
        await forfeitHeadSoccer(this, room, clientId);
        return;
      }
      if (room.selectedGame === GAME_TYPES.POOL) {
        await forfeitPool(this, room, clientId);
        return;
      }
      await this.clearAlarm();
      if (room.selectedGame === GAME_TYPES.CARO) forfeitCaro(this, room, clientId);
      else if (room.selectedGame === GAME_TYPES.OTHELLO) forfeitOthello(this, room, clientId);
      else if (room.selectedGame === GAME_TYPES.SENTENCE_SCRAMBLE) forfeitSentenceScramble(this, room, clientId);
      else if (room.selectedGame === GAME_TYPES.WORD_CHAIN) await forfeitWordChain(this, room, clientId);
      else if (room.selectedGame === GAME_TYPES.ENGLISH_WORD_BUILDER) await forfeitWordBuilder(this, room, clientId);
      return;
    }

    // ── GAMEPLAY EVENTS (delegated to modular engines) ─────────
    if (room.status === 'playing') {
      if (room.selectedGame === GAME_TYPES.CARO) {
        if (await handleCaroEvent(this, room, clientId, event, payload)) return;
      } else if (room.selectedGame === GAME_TYPES.OTHELLO) {
        if (await handleOthelloEvent(this, room, clientId, event, payload)) return;
      } else if (room.selectedGame === GAME_TYPES.SENTENCE_SCRAMBLE) {
        if (await handleSentenceScrambleEvent(this, room, clientId, event, payload)) return;
      } else if (room.selectedGame === GAME_TYPES.WORD_CHAIN) {
        if (await handleWordChainEvent(this, room, clientId, event, payload, origin)) return;
      } else if (room.selectedGame === GAME_TYPES.ENGLISH_WORD_BUILDER) {
        if (await handleWordBuilderEvent(this, room, clientId, event, payload, origin)) return;
      } else if (room.selectedGame === GAME_TYPES.RICOCHET_TANKS) {
        if (await handleRicochetTanksEvent(this, room, clientId, event, payload)) return;
      } else if (room.selectedGame === GAME_TYPES.SUMO_ARENA) {
        if (await handleSumoEvent(this, room, clientId, event, payload)) return;
      } else if (room.selectedGame === GAME_TYPES.BOMB_ARENA) {
        if (await handleBombEvent(this, room, clientId, event, payload)) return;
      } else if (room.selectedGame === GAME_TYPES.HEAD_SOCCER) {
        if (await handleSoccerEvent(this, room, clientId, event, payload)) return;
      } else if (room.selectedGame === GAME_TYPES.POOL) {
        if (await handlePoolEvent(this, room, clientId, event, payload)) return;
      }
    }

    // ── REQUEST REMATCH ────────────────────────────────────────
    if (event === EVENTS.REQUEST_REMATCH) {
      if (room.status !== 'finished' || !room.gameState) return;
      if (!room.gameState.rematchRequests) room.gameState.rematchRequests = {};
      if (room.gameState.lobbyRequests?.[clientId]) {
        delete room.gameState.lobbyRequests[clientId];
        await this.broadcastVoteProgress(room, 'lobby', room.gameState.lobbyRequests);
      }
      room.gameState.rematchRequests[clientId] = true;
      await this.broadcastVoteProgress(room, 'rematch', room.gameState.rematchRequests, clientId);
      return;
    }

    // ── REQUEST LOBBY ──────────────────────────────────────────
    if (event === EVENTS.REQUEST_LOBBY) {
      if (room.status !== 'finished' || !room.gameState) return;
      if (!room.gameState.lobbyRequests) room.gameState.lobbyRequests = {};
      if (room.gameState.rematchRequests?.[clientId]) {
        delete room.gameState.rematchRequests[clientId];
        await this.broadcastVoteProgress(room, 'rematch', room.gameState.rematchRequests);
      }
      room.gameState.lobbyRequests[clientId] = true;
      await this.broadcastVoteProgress(room, 'lobby', room.gameState.lobbyRequests, clientId);
      return;
    }

    // ── CHAT ───────────────────────────────────────────────────
    if (event === EVENTS.CHAT_MSG) {
      const v = validateChat(payload);
      if (!v.ok) return;
      const player = room.players[clientId];
      this.broadcast(EVENTS.CHAT_MSG, {
        id: crypto.randomUUID(),
        sender: player.name,
        senderId: clientId,
        message: v.message,
        time: vnTime(),
      });
      return;
    }

    // ── LEAVE / CANCEL ROOM (Intentional Exit) ─────────────────
    if (event === EVENTS.LEAVE_ROOM) {
      await this.removePlayerFromRoom(room, clientId, 'left');
      ws.close(1000, 'left_room');
      return;
    }

    if (event === EVENTS.CANCEL_ROOM) {
      // A guest may have joined just before the host pressed cancel: they need to be told
      await this.removePlayerFromRoom(room, clientId, 'left');
      ws.close(1000, 'cancelled_room');
    }
  }

  // ── WebSocket Disconnect with Grace Window ─────────────────
  async handleUnexpectedDisconnect(ws) {
    const att = ws.deserializeAttachment();
    if (!att) return;
    const { clientId, connId } = att;
    const room = this.loadRoom();
    if (!room || !room.players?.[clientId]) return;

    // Ignore if player already opened a newer replacement WebSocket
    const hasNewerSocket = this.ctx.getWebSockets().some((other) => {
      if (other === ws) return false;
      const oAtt = other.deserializeAttachment();
      return oAtt && oAtt.clientId === clientId && oAtt.connId !== connId;
    });
    if (hasNewerSocket) return;

    // Start a grace period instead of instantly destroying the room!
    const graceMs = room.status === 'waiting' ? WAITING_GRACE_MS : RECONNECT_GRACE_MS;
    room.disconnectedPlayers = { ...(room.disconnectedPlayers || {}), [clientId]: Date.now() + graceMs };
    this.saveRoom(room);

    const playerName = room.players[clientId].name;
    this.broadcast(
      EVENTS.OPPONENT_RECONNECTING,
      { clientId, playerName, timeoutMs: graceMs },
      clientId
    );
    await this.scheduleNamedTimer(`reconnect:${clientId}`, graceMs, { clientId });
  }

  async webSocketClose(ws, code, reason) {
    // Only trigger grace disconnect if not an intentional leave/cancel/replacement
    if (reason !== 'left_room' && reason !== 'cancelled_room' && reason !== 'replaced') {
      await this.handleUnexpectedDisconnect(ws);
    }
    try {
      ws.close(1000, 'closed');
    } catch {
      // ignore
    }
  }

  async webSocketError(ws) {
    await this.handleUnexpectedDisconnect(ws);
    try {
      ws.close(1011, 'error');
    } catch {
      // ignore
    }
  }
}
