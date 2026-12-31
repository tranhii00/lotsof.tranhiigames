import { releaseInput } from '../shared/archerRules.js';
import { DurableObject } from 'cloudflare:workers';
import {
  COUNTDOWN_MS,
  DEFAULT_SETTINGS,
  EVENTS,
  GAME_META,
  GAME_TYPES,
  MAX_MEMBERS,
  MAX_PLAYERS,
  choiceMs,
  pickFreeAvatar,
  RECONNECT_GRACE_MS,
  resultDelayMs,
  soloGame,
  WAITING_GRACE_MS,
} from '../shared/protocol.js';
import { ALL_TEAMS, TEAM_MODE_GAMES, balanceTeams, pickTeam, shuffleTeams, sidesOf, teamCountOf, teamProblem } from '../shared/teams.js';
import { cleanVoiceState, meet, shareMics } from '../shared/voiceRules.js';
import {
  rememberedSettings,
  sanitizeSettings,
  validateChat,
  validateCreateRoom,
  validateGameType,
  validateJoinRoom,
  validateVoiceSignal,
} from './validators.js';
import { readTicket } from './account/crypto.js';
import { judge, noteAccounts, openLog, saveMatch } from './account/matches.js';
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
  applyTunnelPick,
  buildTunnelClientSnapshot,
  eliminateTunnel,
  forfeitLanternRun,
  handleTunnelEvent,
  initLanternRun,
  refreshTunnelPicks,
  releaseTunnel,
  startTunnelRace,
} from './games/lanternRun.js';
import {
  buildAlleyClientSnapshot,
  eliminateAlley,
  forfeitTrapAlley,
  handleAlleyEvent,
  initTrapAlley,
  releaseAlley,
  startAlleyMatch,
} from './games/trapAlley.js';
import {
  buildArcherClientSnapshot,
  eliminateArcher,
  forfeitPuppetArchers,
  handleArcherEvent,
  initPuppetArchers,
  startArcherMatch,
} from './games/puppetArchers.js';
import {
  buildPoolClientSnapshot,
  eliminatePoolPlayer,
  forfeitPool,
  handlePoolAlarm,
  handlePoolEvent,
  initPool,
} from './games/pool.js';
import {
  buildIceClientSnapshot,
  eliminateIcePlayer,
  forfeitIceCream,
  handleIceAlarm,
  handleIceEvent,
  initIceCream,
  startIceStage,
} from './games/iceCream.js';
import {
  buildMovingClientSnapshot,
  eliminateMover,
  forfeitMovingHouse,
  handleMovingAlarm,
  handleMovingEvent,
  initMovingHouse,
  releaseMoving,
  startMovingStage,
} from './games/movingHouse.js';
import { buildJungleClientSnapshot, eliminateJunglePlayer, forfeitJungle, handleJungleAlarm, handleJungleEvent, initJungle } from './games/jungle.js';
import { buildLudoClientSnapshot, eliminateLudoPlayer, forfeitLudo, handleLudoAlarm, handleLudoEvent, initLudo } from './games/ludo.js';
import { buildWallClientSnapshot, eliminateWallPlayer, forfeitWallChess, handleWallAlarm, handleWallEvent, initWallChess } from './games/wallChess.js';
import { buildUnoClientSnapshot, eliminateUnoPlayer, forfeitUno, handleUnoAlarm, handleUnoEvent, initUno, noteByHand, tuneUno } from './games/uno.js';

// Games where everybody picks something of their own on the rules screen
const REFRESH_PICKS = {
  [GAME_TYPES.HEAD_SOCCER]: refreshSoccerPicks,
  [GAME_TYPES.LANTERN_RUN]: refreshTunnelPicks,
};

const CHOICE_LATE_MS = 400; // A tap in the last moment may still be on its way
const MATCH_TRIES = 9; // 30 s, 2 min, 8 min... about a day in all, enough to get past a used-up daily quota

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
    [GAME_TYPES.ICE_CREAM]: { ...DEFAULT_SETTINGS.ice_cream },
    [GAME_TYPES.HEAD_SOCCER]: { ...DEFAULT_SETTINGS.head_soccer },
    [GAME_TYPES.PUPPET_ARCHERS]: { ...DEFAULT_SETTINGS.puppet_archers },
    [GAME_TYPES.LANTERN_RUN]: { ...DEFAULT_SETTINGS.lantern_run },
    [GAME_TYPES.POOL]: { ...DEFAULT_SETTINGS.pool },
    [GAME_TYPES.UNO]: { ...DEFAULT_SETTINGS.uno },
    [GAME_TYPES.LUDO]: { ...DEFAULT_SETTINGS.ludo },
    [GAME_TYPES.JUNGLE]: { ...DEFAULT_SETTINGS.jungle },
    [GAME_TYPES.WALL_CHESS]: { ...DEFAULT_SETTINGS.wall_chess },
    [GAME_TYPES.TRAP_ALLEY]: { ...DEFAULT_SETTINGS.trap_alley },
    [GAME_TYPES.MOVING_HOUSE]: { ...DEFAULT_SETTINGS.moving_house },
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
    this.iceRuntime = null;
    this.archerRuntime = null;
    this.tunnelRuntime = null;
    this.alleyRuntime = null;
    this.movingRuntime = null;
    this.tankTickInterval = null;
    this.matchesDue = false;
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
    this.tankTickInterval = setInterval(async () => {
      await fn();
      await this.openChoice();
    }, intervalMs);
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

  stopRuntimes() {
    this.stopTankLoop();
    this.tankRuntime = null;
    this.sumoRuntime = null;
    this.bombRuntime = null;
    this.soccerRuntime = null;
    this.iceRuntime = null;
    this.archerRuntime = null;
    this.tunnelRuntime = null;
    this.alleyRuntime = null;
    this.movingRuntime = null;
  }

  async cleanupRoom() {
    this.stopRuntimes();
    this.saveRoom(null);
    await this.keepOnlyMatchTimer();
  }

  // ── Match history ──────────────────────────────────────────────
  // A finished match first goes into this room's own storage and from there to the accounts database, so a hiccup of that
  // database loses nothing. The room itself may close meanwhile.
  loadOutbox() {
    const rows = this.ctx.storage.sql.exec("SELECT value FROM state WHERE key = 'outbox'").toArray();
    return rows.length > 0 ? JSON.parse(rows[0].value) : [];
  }

  saveOutbox(matches) {
    if (matches.length === 0) this.ctx.storage.sql.exec("DELETE FROM state WHERE key = 'outbox'");
    else this.ctx.storage.sql.exec("INSERT OR REPLACE INTO state (key, value) VALUES ('outbox', ?)", JSON.stringify(matches));
  }

  async keepOnlyMatchTimer() {
    await this.saveTimers(this.loadTimers().filter((t) => t.name === 'matches'));
  }

  /** Somebody gave up or went away while the match was on. */
  noteQuit(room, id, reason) {
    if (!room.matchLog || room.status !== 'playing' || !room.players[id]) return;
    noteAccounts(room.matchLog, room.accounts);
    room.matchLog.quit[id] ||= reason;
  }

  async finishMatch(room) {
    const log = room.matchLog;
    if (!log) return;
    room.matchLog = null;
    this.saveRoom(room);
    noteAccounts(log, room.accounts);
    const match = judge(log);
    if (!match) return;
    this.saveOutbox([...this.loadOutbox(), { match, tries: 0 }]);
    await this.scheduleNamedTimer('matches', 50);
  }

  async sendMatches() {
    const left = [];
    for (const item of this.loadOutbox()) {
      let answer = 'later';
      try {
        answer = await saveMatch(this.env, item.match);
      } catch (err) {
        console.error('match not saved yet:', err?.message);
      }
      if (answer === 'later' && item.tries + 1 < MATCH_TRIES) left.push({ ...item, tries: item.tries + 1 });
      // Read again: another match may have ended while this one was on its way
      this.saveOutbox([...left, ...this.loadOutbox().filter((o) => o.match.id !== item.match.id && !left.some((l) => l.match.id === o.match.id))]);
    }
    if (left.length === 0 || this.loadTimers().some((t) => t.name === 'matches')) return;
    const tries = Math.min(...left.map((l) => l.tries));
    await this.scheduleNamedTimer('matches', Math.min(6 * 3_600_000, 30_000 * 4 ** (tries - 1)));
  }

  recordWin(room, winnerId) {
    if (winnerId && room.players[winnerId]) {
      room.players[winnerId].score = (room.players[winnerId].score || 0) + 1;
      room.matchLog?.winners.push(winnerId);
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

  /** Player ids in seat order. */
  seatIds(room) {
    return Object.values(room.players)
      .sort((a, b) => (a.slotIndex ?? 0) - (b.slotIndex ?? 0))
      .map((p) => p.id);
  }

  /** How many people the selected game can take. */
  seatLimit(room) {
    return Math.min(MAX_PLAYERS, GAME_META[room.selectedGame]?.maxPlayers ?? MAX_PLAYERS);
  }

  /** How many teams the selected game has with the people who sit now; 0 without teams. */
  teamCount(room) {
    return teamCountOf(room.selectedGame, room.settings?.[room.selectedGame], Object.keys(room.players).length);
  }

  balance(room) {
    room.teams = balanceTeams(this.seatIds(room), room.teams, this.teamCount(room) || 2);
  }

  /** A room is alive while somebody is connected or may still come back. */
  isAlive() {
    return (
      this.ctx.getWebSockets().length > 0 ||
      this.loadTimers().some((t) => t.name.startsWith('reconnect:'))
    );
  }

  // RPC method called by Worker entrypoint to avoid room ID collisions
  async isAvailable() {
    if (!this.loadRoom()) return true;
    if (this.isAlive()) return false;
    await this.cleanupRoom();
    return true;
  }

  // RPC method for the list of recent rooms: null when there is nothing to come back to
  async describe() {
    const room = this.loadRoom();
    if (!room || !this.isAlive()) return null;
    return {
      players: Object.keys(room.players).length,
      spectators: Object.keys(room.spectators || {}).length,
      status: room.status,
      game: room.selectedGame,
      locked: Boolean(room.locked),
    };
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
      if (room.players?.[att.clientId] || room.spectators?.[att.clientId]) {
        this.sendWs(ws, event, payload);
      }
    }
  }

  memberInfo(room) {
    room.voice = shareMics(room.voice, room.players, room.spectators, room.voiceOk);
    return {
      hostId: this.getHostId(room),
      players: room.players,
      spectators: room.spectators || {},
      teams: room.teams || {},
      locked: Boolean(room.locked),
      voice: room.voice || {},
      sides: this.sidesNow(room),
      wishes: room.wishes || {},
    };
  }

  /**
   * The teams that voices and messages may be limited to. From the countdown on they stay as they were at the start:
   * when somebody leaves a 2v2, the others must not suddenly be heard by the other side.
   */
  sidesNow(room) {
    if (room.status === 'rules_ready') return sidesOf(room.selectedGame, room.settings?.[room.selectedGame], this.seatIds(room), room.teams);
    return ['countdown', 'playing'].includes(room.status) ? room.sides || null : null;
  }

  publishMembers(room) {
    const info = this.memberInfo(room);
    this.saveRoom(room);
    this.broadcast(EVENTS.ROOM_MEMBERS, info);
  }

  // Build client-safe snapshot for ROOM_STATE_SYNC on reconnect / F5 resume
  buildClientSnapshot(room, clientId) {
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
        words: cur && gs.playersState?.[clientId] ? cur.words : [], // Nothing to solve for spectators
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
        myLetter:
          { [gs.firstLetterPlayerId]: gs.firstLetter, [gs.lastLetterPlayerId]: gs.lastLetter }[clientId] || '',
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
    } else if (gs && room.selectedGame === GAME_TYPES.ICE_CREAM) {
      gameSnapshot = buildIceClientSnapshot(this, room);
    } else if (gs && room.selectedGame === GAME_TYPES.PUPPET_ARCHERS) {
      gameSnapshot = buildArcherClientSnapshot(this, room);
    } else if (gs && room.selectedGame === GAME_TYPES.LANTERN_RUN) {
      gameSnapshot = buildTunnelClientSnapshot(this, room);
    } else if (gs && room.selectedGame === GAME_TYPES.TRAP_ALLEY) {
      gameSnapshot = buildAlleyClientSnapshot(this, room);
    } else if (gs && room.selectedGame === GAME_TYPES.MOVING_HOUSE) {
      gameSnapshot = buildMovingClientSnapshot(this, room);
    } else if (gs && room.selectedGame === GAME_TYPES.POOL) {
      gameSnapshot = buildPoolClientSnapshot(room, clientId);
    } else if (gs && room.selectedGame === GAME_TYPES.UNO) {
      gameSnapshot = buildUnoClientSnapshot(room, clientId);
    } else if (gs && room.selectedGame === GAME_TYPES.LUDO) {
      gameSnapshot = buildLudoClientSnapshot(room);
    } else if (gs && room.selectedGame === GAME_TYPES.JUNGLE) {
      gameSnapshot = buildJungleClientSnapshot(room);
    } else if (gs && room.selectedGame === GAME_TYPES.WALL_CHESS) {
      gameSnapshot = buildWallClientSnapshot(room);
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
      ...this.memberInfo(room),
      settings: room.settings,
      readyStatus: room.readyStatus || {},
      reconnectingPlayers,
      gameSnapshot,
      finishedInfo,
      choice: this.choicePayload(room),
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
    room.matchLog = this.env?.DB ? openLog(room, this.seatIds(room)) : null;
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
    } else if (room.selectedGame === GAME_TYPES.ICE_CREAM) {
      await initIceCream(this, room);
    } else if (room.selectedGame === GAME_TYPES.PUPPET_ARCHERS) {
      await initPuppetArchers(this, room);
    } else if (room.selectedGame === GAME_TYPES.LANTERN_RUN) {
      await initLanternRun(this, room);
    } else if (room.selectedGame === GAME_TYPES.TRAP_ALLEY) {
      await initTrapAlley(this, room);
    } else if (room.selectedGame === GAME_TYPES.MOVING_HOUSE) {
      await initMovingHouse(this, room);
    } else if (room.selectedGame === GAME_TYPES.POOL) {
      await initPool(this, room);
    } else if (room.selectedGame === GAME_TYPES.UNO) {
      await initUno(this, room);
    } else if (room.selectedGame === GAME_TYPES.LUDO) {
      await initLudo(this, room);
    } else if (room.selectedGame === GAME_TYPES.JUNGLE) {
      await initJungle(this, room);
    } else if (room.selectedGame === GAME_TYPES.WALL_CHESS) {
      await initWallChess(this, room);
    }
  }

  async startCountdown(room, isRematch = false) {
    this.stopRuntimes();
    await this.clearNamedTimer('choice');
    room.sides = sidesOf(room.selectedGame, room.settings?.[room.selectedGame], this.seatIds(room), room.teams);
    room.status = 'countdown';
    room.gameState = null;
    room.choice = null;
    this.publishMembers(room);
    this.broadcast(EVENTS.START_COUNTDOWN, {
      gameType: room.selectedGame,
      durationMs: COUNTDOWN_MS,
      isRematch,
    });
    await this.scheduleAlarm(COUNTDOWN_MS, { type: 'start_game' });
  }

  /** Why the teams on the rules screen cannot play yet, or null. */
  teamProblem(room) {
    const teamCount = this.teamCount(room);
    return teamCount ? teamProblem(this.seatIds(room), room.teams, teamCount) : null;
  }

  async maybeStartCountdown(room) {
    if (room.status !== 'rules_ready' || this.teamProblem(room)) return false;
    const playerIds = Object.keys(room.players);
    const allReady = playerIds.length >= 2 && playerIds.every((id) => room.readyStatus?.[id] === true);
    if (!allReady) return false;
    await this.startCountdown(room);
    return true;
  }

  askEverybodyAgain(room) {
    room.readyStatus = Object.fromEntries(Object.keys(room.players).map((id) => [id, false]));
    this.broadcast(EVENTS.READY_UPDATE, { readyStatus: room.readyStatus });
  }

  /** 2v2 needs exactly four people, the big games at least four. Returns true when the setting of the chosen game had to change. */
  fixTeamModes(room) {
    const count = Object.keys(room.players).length;
    let changed = false;
    for (const type of TEAM_MODE_GAMES) {
      const settings = room.settings?.[type];
      if (!['2v2', 'teams'].includes(settings?.teamMode) || teamCountOf(type, settings, count) > 0) continue;
      room.settings[type] = { ...settings, teamMode: 'ffa' };
      changed ||= type === room.selectedGame;
    }
    return changed;
  }

  /** More people than this game has seats: the host and whoever sat down first stay, the others are the first to get a free seat. */
  benchExtras(room) {
    const limit = this.seatLimit(room);
    const ids = this.seatIds(room);
    if (ids.length <= limit) return;
    const rank = (id) => (room.players[id].role === 'host' ? 0 : room.disconnectedPlayers?.[id] ? 2 : 1);
    const extra = [...ids].sort((a, b) => rank(a) - rank(b)).slice(limit);
    const names = extra.map((id) => room.players[id].name).join(', ');
    for (const id of extra) this.standUp(room, id, { wantsSeat: true });
    this.broadcast(EVENTS.SYSTEM_MSG, this.sysMsg(`${GAME_META[room.selectedGame].title} tối đa ${limit} người nên ${names} ngồi xem trước, có ghế trống là vào.`));
  }

  /** Games up to four people know four places; somebody who sat further back in the lobby moves up. */
  closeUpSeats(room) {
    const last = Math.max(4, this.seatLimit(room));
    const ids = this.seatIds(room);
    if (ids.every((id) => room.players[id].slotIndex < last)) return;
    ids.forEach((id, i) => {
      room.players[id].slotIndex = i;
    });
  }

  /** Opens the rules screen, where people pick teams and get ready. */
  async openRules(room, gameType) {
    this.stopRuntimes();
    await this.clearAlarm();
    await this.clearNamedTimer('choice');
    room.selectedGame = gameType;
    this.benchExtras(room);
    this.closeUpSeats(room);
    room.status = 'rules_ready';
    room.gameState = null;
    room.choice = null;
    room.wishes = {};
    this.fixTeamModes(room);
    tuneUno(room);
    REFRESH_PICKS[gameType]?.(room);
    this.balance(room);
    room.readyStatus = Object.fromEntries(Object.keys(room.players).map((id) => [id, false]));
    this.publishMembers(room);
    this.broadcast(EVENTS.GAME_SELECTED, {
      gameType,
      readyStatus: room.readyStatus,
      settings: room.settings?.[gameType] || DEFAULT_SETTINGS[gameType],
    });
  }

  /** Ends whatever is running and shows the game menu, or the waiting screen to somebody left alone. */
  async backToLobby(room, notice = '') {
    this.stopRuntimes();
    await this.clearAlarm();
    await this.clearNamedTimer('choice');
    room.selectedGame = null;
    room.gameState = null;
    room.matchLog = null;
    room.readyStatus = {};
    room.choice = null;
    this.seatSpectators(room, MAX_PLAYERS);
    this.balance(room);
    const playerCount = Object.keys(room.players).length;
    room.status = playerCount < 2 ? 'waiting' : 'lobby';
    if (playerCount === 0) room.locked = false; // Nobody is left who could open it again
    this.saveRoom(room);
    this.broadcast(EVENTS.RETURNED_TO_LOBBY, {
      roomId: room.id,
      ...this.memberInfo(room),
      settings: room.settings,
      alone: room.status === 'waiting',
      notice,
    });
    if (notice) this.broadcast(EVENTS.SYSTEM_MSG, this.sysMsg(notice));
  }

  // ── What comes after a match: a few seconds to choose ──────────
  choicePayload(room) {
    if (room.status !== 'finished' || !room.choice) return null;
    return { votes: room.choice.votes, msLeft: Math.max(0, room.choice.endsAt - Date.now()), totalMs: room.choice.totalMs };
  }

  /** Runs after every message, timer and tick, because any of them can end a match. */
  async openChoice() {
    const room = this.loadRoom();
    if (room?.status !== 'finished' || room.choice) return;
    const totalMs = choiceMs(Object.keys(room.players).length);
    const ms = resultDelayMs(room.selectedGame, room.gameState?.lastReason) + totalMs;
    room.choice = { endsAt: Date.now() + ms, votes: {}, totalMs };
    this.saveRoom(room);
    await this.finishMatch(room);
    if (room.sides) this.broadcast(EVENTS.ROOM_MEMBERS, this.memberInfo(room)); // The match is over: everybody talks to everybody again
    this.broadcast(EVENTS.CHOICE_UPDATE, this.choicePayload(room));
    await this.scheduleNamedTimer('choice', ms + CHOICE_LATE_MS, { type: 'choice' });
  }

  async vote(room, clientId, choice) {
    if (room.status !== 'finished') return;
    await this.openChoice();
    room.choice.votes[clientId] = choice;
    this.saveRoom(room);
    this.broadcast(EVENTS.CHOICE_UPDATE, this.choicePayload(room));
    await this.maybeEndChoice(room);
  }

  /** Nobody has to wait once everybody wants the same. */
  async maybeEndChoice(room) {
    if (room.status !== 'finished' || !room.choice) return;
    const votes = Object.keys(room.players).map((id) => room.choice.votes[id]);
    if (votes[0] && votes.every((v) => v === votes[0])) await this.endChoice(room);
  }

  async endChoice(room) {
    const { votes } = room.choice;
    const late = this.seatIds(room).filter((id) => !votes[id]);
    const ids = this.seatIds(room).filter((id) => votes[id]);
    // The room must not wait for a host who is not looking: somebody who did choose takes over
    const heir = ids.find((id) => !room.disconnectedPlayers?.[id]);
    if (heir && late.includes(this.getHostId(room))) {
      room.players[this.getHostId(room)].role = 'guest';
      room.players[heir].role = 'host';
      this.broadcast(EVENTS.SYSTEM_MSG, this.sysMsg(`${room.players[heir].name} là chủ phòng mới.`));
    }

    const again = ids.filter((id) => votes[id] === 'rematch').length;
    if (ids.length < 2 || again * 2 <= ids.length) {
      await this.backToLobby(room, ids.length < 2 ? 'Hết giờ chọn nên cả phòng về Menu game.' : 'Mọi người đã quay về Menu game.');
      return;
    }
    if (late.length > 0) {
      const names = late.map((id) => room.players[id].name).join(', ');
      for (const id of late) this.standUp(room, id);
      this.broadcast(EVENTS.SYSTEM_MSG, this.sysMsg(`${names} chưa chọn nên ván này ngồi xem.`));
    }
    const joined = this.seatSpectators(room, this.seatLimit(room), true);
    this.balance(room);
    if (joined.length > 0) {
      // Somebody new plays: let them read the rules and let everybody sort out the teams
      await this.openRules(room, room.selectedGame);
      this.broadcast(EVENTS.SYSTEM_MSG, this.sysMsg(`${joined.join(', ')} vào chơi ván này.`));
      return;
    }
    this.publishMembers(room);
    await this.startCountdown(room, true);
  }

  // ── Members ────────────────────────────────────────────────────
  addPlayer(room, { id, name, avatar }) {
    if (room.spectators) delete room.spectators[id];
    room.players[id] = {
      id,
      name,
      role: this.getHostId(room) ? 'guest' : 'host',
      slotIndex: this.nextSlotIndex(room),
      score: room.pastScores?.[id] || 0,
      avatar,
      acc: room.accounts?.[id]?.p, // The public code of the account, if any
    };
    if (room.readyStatus) room.readyStatus[id] = false;
  }

  /** Gives free seats to spectators, first come first served, but not to those who stood up to watch. Returns the names of those who sat down. */
  seatSpectators(room, limit, onlyWilling = false) {
    const names = [];
    for (const s of Object.values(room.spectators || {})) {
      if (Object.keys(room.players).length >= limit) break;
      if ((onlyWilling && !s.wantsSeat) || s.resting || room.disconnectedPlayers?.[s.id]) continue;
      this.addPlayer(room, s);
      names.push(s.name);
    }
    return names;
  }

  /** Without a host the next one takes over, somebody who is connected if possible. */
  passHostOn(room) {
    const ids = this.seatIds(room);
    if (this.getHostId(room) || ids.length === 0) return;
    room.players[ids.find((id) => !room.disconnectedPlayers?.[id]) || ids[0]].role = 'host';
  }

  /** From a seat to the spectators. resting: by choice, so a free seat is not given back without asking. */
  standUp(room, id, { wantsSeat = false, resting } = {}) {
    const { name, avatar, score, acc } = room.players[id];
    if (score) room.pastScores = { ...room.pastScores, [id]: score };
    delete room.players[id];
    if (room.wishes) delete room.wishes[id];
    if (room.readyStatus) delete room.readyStatus[id];
    room.spectators = { ...room.spectators, [id]: { id, name, avatar, wantsSeat, resting, acc } };
    // Nobody waits for a spectator whose connection is gone, so the others need not hear about it any more
    if (room.disconnectedPlayers?.[id]) this.broadcast(EVENTS.OPPONENT_RECONNECTED, { clientId: id, playerName: name });
  }

  /** Somebody gave up a seat before a match: whoever waits for one gets it, and teams and settings must fit again. */
  async afterFreeSeat(room) {
    if (room.status === 'lobby') {
      if (this.seatSpectators(room, MAX_PLAYERS).length > 0) this.publishMembers(room);
      return;
    }
    const joined = this.seatSpectators(room, this.seatLimit(room), true);
    const fixed = this.fixTeamModes(room);
    if (tuneUno(room) || fixed) {
      this.broadcast(EVENTS.SETTINGS_UPDATED, { gameType: room.selectedGame, settings: room.settings[room.selectedGame] });
    }
    this.balance(room);
    this.publishMembers(room);
    this.publishPicks(room);
    if (joined.length > 0) {
      this.askEverybodyAgain(room);
      this.saveRoom(room);
      this.broadcast(EVENTS.SYSTEM_MSG, this.sysMsg(`${joined.join(', ')} vào chơi.`));
      return;
    }
    this.broadcast(EVENTS.READY_UPDATE, { readyStatus: room.readyStatus || {} });
    await this.maybeStartCountdown(room);
  }

  /** A player sat down while the rules screen was open. */
  announceSeat(room, id) {
    if (room.status === 'rules_ready' && tuneUno(room)) {
      this.broadcast(EVENTS.SETTINGS_UPDATED, { gameType: room.selectedGame, settings: room.settings[room.selectedGame] });
    }
    this.balance(room);
    this.saveRoom(room);
    this.broadcast(EVENTS.PLAYER_JOINED, { player: room.players[id], ...this.memberInfo(room) }, id);
    this.sendTo(id, EVENTS.ROOM_MEMBERS, this.memberInfo(room));
    if (room.status !== 'rules_ready') return;
    this.publishPicks(room);
    this.askEverybodyAgain(room);
    this.saveRoom(room);
  }

  /** Takes somebody off the lists. Whoever did not leave by themselves is told why and disconnected. */
  async forgetMember(room, id, reason) {
    const player = room.players[id];
    if (player?.score) room.pastScores = { ...room.pastScores, [id]: player.score };
    delete room.players[id];
    if (room.spectators) delete room.spectators[id];
    if (room.tokens) delete room.tokens[id];
    if (room.readyStatus) delete room.readyStatus[id];
    if (room.disconnectedPlayers) delete room.disconnectedPlayers[id];
    if (room.choice) delete room.choice.votes[id];
    if (room.voice) delete room.voice[id];
    if (room.sides) delete room.sides[id];
    if (room.wishes) delete room.wishes[id];
    if (room.voiceOk) delete room.voiceOk[id];
    if (room.accounts) delete room.accounts[id];
    if (room.wantedAvatars) delete room.wantedAvatars[id];
    if (room.heldNotes) delete room.heldNotes[id];
    await this.clearNamedTimer(`reconnect:${id}`);

    this.passHostOn(room);
    this.saveRoom(room);

    if (reason !== 'kicked') return;
    this.sendTo(id, EVENTS.REMOVED_FROM_ROOM, { reason, roomId: room.id });
    for (const ws of this.ctx.getWebSockets()) {
      if (ws.deserializeAttachment()?.clientId !== id) continue;
      try {
        ws.close(1000, 'left_room');
      } catch {
        // ignore
      }
    }
  }

  /**
   * Somebody closed the tab and came back in a new one, while the seat of the old tab still waits for its connection.
   * One account, one seat: the new tab takes over place, points and host powers. Never during a match, whose state
   * belongs to the old seat; that one runs out as before. Returns whether anything changed.
   */
  async takeOldSeats(room, id) {
    if (!['waiting', 'lobby', 'rules_ready'].includes(room.status)) return false;
    const user = room.accounts?.[id]?.u;
    const olds = Object.keys(room.accounts || {}).filter((o) => o !== id && room.accounts[o]?.u === user && room.disconnectedPlayers?.[o]);
    if (!user || olds.length === 0) return false;

    for (const old of olds) {
      const seat = room.players[old];
      if (seat) {
        const wanted = room.wantedAvatars?.[id];
        if (!room.players[id]) {
          this.addPlayer(room, room.spectators[id]); // The room was full, because of the old seat
        }
        const mine = room.players[id];
        mine.slotIndex = seat.slotIndex;
        mine.score = Math.max(mine.score, seat.score);
        if (wanted && wanted === seat.avatar?.id) mine.avatar = seat.avatar; // Only the old seat was in the way
        if (seat.role === 'host') {
          mine.role = 'host';
          seat.role = 'guest'; // Or forgetMember() would look for another heir
        }
        if (room.teams?.[old]) room.teams = { ...room.teams, [id]: room.teams[old] };
      }
      await this.forgetMember(room, old, 'returned');
    }
    this.broadcast(EVENTS.SYSTEM_MSG, this.sysMsg(`${room.players[id]?.name || room.spectators[id].name} đã vào lại phòng.`));

    if (Object.keys(room.players).length < 2) await this.backToLobby(room);
    else if (room.status === 'rules_ready') this.refreshRules(room);
    else {
      this.seatSpectators(room, MAX_PLAYERS);
      this.publishMembers(room);
    }
    return true;
  }

  /** Somebody is gone while the rules screen is open. */
  refreshRules(room) {
    const fixed = this.fixTeamModes(room);
    if (tuneUno(room) || fixed) {
      this.broadcast(EVENTS.SETTINGS_UPDATED, { gameType: room.selectedGame, settings: room.settings[room.selectedGame] });
    }
    this.balance(room);
    this.publishMembers(room);
    this.publishPicks(room);
    this.broadcast(EVENTS.READY_UPDATE, { readyStatus: room.readyStatus || {} });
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
    } else if (room.selectedGame === GAME_TYPES.ICE_CREAM && !this.iceRuntime) {
      startIceStage(this, room);
    } else if (room.selectedGame === GAME_TYPES.PUPPET_ARCHERS && !this.archerRuntime) {
      startArcherMatch(this, room);
    } else if (room.selectedGame === GAME_TYPES.LANTERN_RUN && !this.tunnelRuntime) {
      startTunnelRace(this, room);
    } else if (room.selectedGame === GAME_TYPES.TRAP_ALLEY && !this.alleyRuntime) {
      startAlleyMatch(this, room);
    } else if (room.selectedGame === GAME_TYPES.MOVING_HOUSE && !this.movingRuntime) {
      startMovingStage(this, room);
    } else if (room.selectedGame === GAME_TYPES.RICOCHET_TANKS && !this.tankRuntime) {
      await startTankRound(this, room);
    }
  }

  async removeMember(room, leavingId, reason = 'left') {
    const wasPlayer = Boolean(room.players?.[leavingId]);
    const leaver = room.players?.[leavingId] || room.spectators?.[leavingId];
    if (!leaver) return;
    this.noteQuit(room, leavingId, reason);
    await this.forgetMember(room, leavingId, reason);

    const leaveMsg =
      reason === 'timeout'
        ? `${leaver.name} không kết nối lại kịp nên đã ra khỏi phòng.`
        : reason === 'kicked'
          ? `Chủ phòng đã mời ${leaver.name} ra khỏi phòng.`
          : `${leaver.name} đã rời phòng.`;

    const playerCount = Object.keys(room.players).length;
    if (playerCount === 0 && Object.keys(room.spectators || {}).length === 0) {
      await this.cleanupRoom();
      return;
    }
    if (!wasPlayer) {
      this.publishMembers(room);
      this.broadcast(EVENTS.SYSTEM_MSG, this.sysMsg(leaveMsg));
      return;
    }

    if (playerCount < 2) {
      // Whoever stays has won, though no game engine gets to say so
      if (room.status === 'playing' && room.matchLog) {
        room.matchLog.winners = Object.keys(room.players);
        await this.finishMatch(room);
      }
      await this.backToLobby(room, leaveMsg);
      return;
    }

    this.broadcast(EVENTS.PLAYER_LEFT, {
      clientId: leavingId,
      playerName: leaver.name,
      reason,
      ...this.memberInfo(room),
    });
    this.broadcast(EVENTS.SYSTEM_MSG, this.sysMsg(leaveMsg));

    if (room.status === 'lobby' || room.status === 'rules_ready') {
      await this.afterFreeSeat(room);
    } else if (room.status === 'playing') {
      const eliminate = {
        [GAME_TYPES.RICOCHET_TANKS]: eliminateTankPlayer,
        [GAME_TYPES.SUMO_ARENA]: eliminateSumoPlayer,
        [GAME_TYPES.BOMB_ARENA]: eliminateBombPlayer,
        [GAME_TYPES.HEAD_SOCCER]: eliminateSoccerPlayer,
        [GAME_TYPES.ICE_CREAM]: eliminateIcePlayer,
        [GAME_TYPES.PUPPET_ARCHERS]: eliminateArcher,
        [GAME_TYPES.LANTERN_RUN]: eliminateTunnel,
        [GAME_TYPES.TRAP_ALLEY]: eliminateAlley,
        [GAME_TYPES.MOVING_HOUSE]: eliminateMover,
        [GAME_TYPES.POOL]: eliminatePoolPlayer,
        [GAME_TYPES.UNO]: eliminateUnoPlayer,
        [GAME_TYPES.LUDO]: eliminateLudoPlayer,
        [GAME_TYPES.JUNGLE]: eliminateJunglePlayer,
        [GAME_TYPES.WALL_CHESS]: eliminateWallPlayer,
      }[room.selectedGame];
      await eliminate?.(this, room, leavingId, reason === 'timeout' ? 'timeout' : 'left');
    } else if (room.status === 'finished') {
      await this.maybeEndChoice(room);
    }
  }

  /** Tells everybody who picked what, for games that have such picks. */
  publishPicks(room) {
    const gameType = room.selectedGame;
    const settings = REFRESH_PICKS[gameType]?.(room);
    if (!settings) return;
    this.saveRoom(room);
    this.broadcast(EVENTS.SETTINGS_UPDATED, { gameType, settings });
  }

  // ── Durable Object Alarm Dispatcher ────────────────────────────
  async alarm() {
    await this.runDueTimers();
    await this.openChoice();
    if (!this.matchesDue) return;
    this.matchesDue = false;
    await this.sendMatches(); // Last: it waits for another server
  }

  async runDueTimers() {
    const now = Date.now();
    const allTimers = this.loadTimers();
    const due = allTimers.filter((t) => t.runAt <= now + 35);
    const remaining = allTimers.filter((t) => t.runAt > now + 35);
    await this.saveTimers(remaining);
    if (due.some((t) => t.name === 'matches')) this.matchesDue = true; // See alarm()

    for (const timer of due) {
      const room = this.loadRoom();
      if (timer.name === 'matches') continue;
      if (!room) {
        await this.keepOnlyMatchTimer();
        return;
      }

      if (timer.name.startsWith('reconnect:')) {
        const missingId = timer.meta?.clientId;
        if (missingId && room.disconnectedPlayers?.[missingId]) {
          await this.removeMember(room, missingId, 'timeout');
          if (!this.loadRoom()) return;
        }
        continue;
      }

      const meta = timer.meta || {};
      if (meta.type === 'choice') {
        if (room.status === 'finished' && room.choice) await this.endChoice(room);
        continue;
      }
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
      } else if (room.selectedGame === GAME_TYPES.ICE_CREAM) {
        await handleIceAlarm(this, room, meta);
      } else if (room.selectedGame === GAME_TYPES.MOVING_HOUSE) {
        await handleMovingAlarm(this, room, meta);
      } else if (room.selectedGame === GAME_TYPES.POOL) {
        await handlePoolAlarm(this, room, meta);
      } else if (room.selectedGame === GAME_TYPES.UNO) {
        await handleUnoAlarm(this, room, meta);
      } else if (room.selectedGame === GAME_TYPES.LUDO) {
        await handleLudoAlarm(this, room, meta);
      } else if (room.selectedGame === GAME_TYPES.JUNGLE) {
        await handleJungleAlarm(this, room, meta);
      } else if (room.selectedGame === GAME_TYPES.WALL_CHESS) {
        await handleWallAlarm(this, room, meta);
      }
    }
  }

  // ── WebSocket Hibernation Message Handler ──────────────────────
  async webSocketMessage(ws, rawMessage) {
    await this.handleMessage(ws, rawMessage);
    await this.openChoice();
  }

  async handleMessage(ws, rawMessage) {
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
        settings: rememberedSettings(payload.settings),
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
      this.fixTeamModes(newRoom); // The host is still alone
      this.saveRoom(newRoom);
      this.sendWs(ws, EVENTS.ROOM_CREATED, {
        roomId,
        role: 'host',
        sessionToken,
        ...this.memberInfo(newRoom),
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
      if (room.players[clientId] || room.spectators?.[clientId]) {
        this.sendWs(ws, EVENTS.JOIN_ERROR, 'Bạn đã ở trong phòng này rồi!');
        ws.close(1000, 'duplicate_join');
        return;
      }
      if (room.locked) {
        this.sendWs(ws, EVENTS.JOIN_ERROR, 'Phòng đang khóa. Nhờ chủ phòng mở khóa rồi vào lại nha.');
        ws.close(1000, 'room_locked');
        return;
      }
      const inside = [...Object.values(room.players), ...Object.values(room.spectators || {})];
      const canPlay =
        ['waiting', 'lobby', 'rules_ready'].includes(room.status) &&
        Object.keys(room.players).length < this.seatLimit(room);
      if (inside.length >= MAX_MEMBERS) {
        this.sendWs(ws, EVENTS.JOIN_ERROR, `Phòng đã đủ ${MAX_MEMBERS} người!`);
        ws.close(1000, 'room_full');
        return;
      }

      const wasWaiting = room.status === 'waiting';
      // A new tab is a stranger until LINK_ACCOUNT proves the account. While a signed-in seat of the same name waits
      // for its connection, what would be said about a newcomer is held back, see takeOldSeats()
      const maybeBack =
        ['waiting', 'lobby', 'rules_ready'].includes(room.status) &&
        Object.keys(room.disconnectedPlayers || {}).some((o) => room.accounts?.[o] && room.players[o]?.name === v.playerName);
      const avatar = pickFreeAvatar(v.avatar, inside);
      const sessionToken = crypto.randomUUID();
      room.tokens = { ...(room.tokens || {}), [clientId]: sessionToken };
      if (avatar.id !== v.avatar.id) room.wantedAvatars = { ...room.wantedAvatars, [clientId]: v.avatar.id }; // See takeOldSeats()

      if (!canPlay) {
        room.spectators = {
          ...room.spectators,
          [clientId]: { id: clientId, name: v.playerName, avatar, wantsSeat: false },
        };
        this.sendTo(clientId, EVENTS.ROOM_STATE_SYNC, {
          ...this.buildClientSnapshot(room, clientId),
          sessionToken,
          joined: true,
        });
        this.publishMembers(room);
        await this.restoreLostActionRound(room);
      } else {
        this.addPlayer(room, { id: clientId, name: v.playerName, avatar });
        if (wasWaiting && Object.keys(room.players).length >= 2) room.status = 'lobby';
        this.balance(room);
        this.saveRoom(room);
        if (room.status === 'lobby') {
          // Somebody who waited alone moves on to the game menu together with the newcomer
          for (const pid of wasWaiting ? Object.keys(room.players) : [clientId]) {
            this.sendTo(pid, EVENTS.ROOM_READY, {
              roomId: room.id,
              ...this.memberInfo(room),
              settings: room.settings,
              sessionToken: room.tokens[pid],
            });
          }
        } else {
          this.sendTo(clientId, EVENTS.ROOM_STATE_SYNC, {
            ...this.buildClientSnapshot(room, clientId),
            sessionToken,
            joined: true,
          });
        }
        if (!wasWaiting) this.announceSeat(room, clientId);
      }
      for (const [pid, deadline] of Object.entries(room.disconnectedPlayers || {})) {
        if (!room.players[pid]) continue;
        this.sendTo(clientId, EVENTS.OPPONENT_RECONNECTING, {
          clientId: pid,
          playerName: room.players[pid].name,
          timeoutMs: Math.max(0, deadline - Date.now()),
        });
      }
      const notes = {
        joined: canPlay
          ? `${v.playerName} đã tham gia phòng (${Object.keys(room.players).length}/${this.seatLimit(room)}).`
          : `${v.playerName} vào xem.`,
        taken: avatar.id !== v.avatar.id ? `${v.avatar.name} đã có người chọn, bạn chơi bằng ${avatar.name} nha.` : null,
      };
      if (maybeBack) {
        room.heldNotes = { ...room.heldNotes, [clientId]: notes };
        this.saveRoom(room);
        return;
      }
      this.broadcast(EVENTS.SYSTEM_MSG, this.sysMsg(notes.joined));
      if (notes.taken) this.sendTo(clientId, EVENTS.SYSTEM_MSG, this.sysMsg(notes.taken));
      return;
    }

    // ── RESUME ROOM (Reconnect / F5 Recovery) ──────────────────
    if (event === EVENTS.RESUME_ROOM) {
      const token = typeof payload?.sessionToken === 'string' ? payload.sessionToken : '';
      if (!room || !(room.players?.[clientId] || room.spectators?.[clientId]) || !token || room.tokens?.[clientId] !== token) {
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
      // The match a spectator was watching may have ended while they were away
      const seatFree = Object.keys(room.players).length < MAX_PLAYERS;
      if (!room.players[clientId] && !room.spectators[clientId].resting && seatFree && (room.status === 'lobby' || room.status === 'waiting')) {
        await this.backToLobby(room);
      }

      // The returning page starts with no key held, so the character must not keep its old steering
      const steered = this.tankRuntime?.tanks[clientId] ?? this.sumoRuntime?.players[clientId];
      if (steered) Object.assign(steered, { mx: 0, my: 0, ...(steered.ch ? { ch: false } : null) });
      const bomber = this.bombRuntime?.players[clientId] ?? this.iceRuntime?.world.players[clientId];
      if (bomber) Object.assign(bomber, { d: 0, d2: 0 });
      const footballer = this.soccerRuntime?.state.players[clientId];
      if (footballer) Object.assign(footballer, { held: 0, press: 0 });
      if (this.archerRuntime) releaseInput(this.archerRuntime.state, clientId);
      releaseTunnel(this, clientId);
      releaseAlley(this, clientId);
      releaseMoving(this, clientId);

      this.sendWs(ws, EVENTS.ROOM_STATE_SYNC, this.buildClientSnapshot(room, clientId));
      await this.restoreLostActionRound(room);

      if (wasDisconnected && room.players[clientId]) {
        const playerName = room.players[clientId].name;
        this.broadcast(EVENTS.OPPONENT_RECONNECTED, { clientId, playerName }, clientId);
        this.broadcast(EVENTS.SYSTEM_MSG, this.sysMsg(`${playerName} đã kết nối lại.`), clientId);
      }
      return;
    }

    // Every subsequent event requires valid room membership
    const member = room?.players?.[clientId] || room?.spectators?.[clientId];
    if (!member) return;

    // ── CHAT ───────────────────────────────────────────────────
    if (event === EVENTS.CHAT_MSG) {
      const v = validateChat(payload);
      if (!v.ok) return;
      const chat = { id: crypto.randomUUID(), sender: member.name, senderId: clientId, message: v.message, time: vnTime() };
      if (!v.team) {
        this.broadcast(EVENTS.CHAT_MSG, chat);
        return;
      }
      // Only teammates get it at all, so nobody else can find it in what their page received
      const sides = this.sidesNow(room);
      if (!sides?.[clientId]) {
        this.sendTo(clientId, EVENTS.SYSTEM_MSG, this.sysMsg('Lúc này không còn chia đội nên tin riêng đó chưa gửi. Bạn nhắn lại cho cả phòng nha.'));
        return;
      }
      for (const id of Object.keys(sides)) if (sides[id] === sides[clientId]) this.sendTo(id, EVENTS.CHAT_MSG, { ...chat, team: sides[id] });
      return;
    }

    // ── LEAVE / CANCEL ROOM (Intentional Exit) ─────────────────
    if (event === EVENTS.LEAVE_ROOM || event === EVENTS.CANCEL_ROOM) {
      await this.removeMember(room, clientId, 'left');
      ws.close(1000, 'left_room');
      return;
    }

    // ── ACCOUNT: who this is, proved by a ticket from the page's own address ──
    if (event === EVENTS.LINK_ACCOUNT) {
      const account = payload.ticket ? await readTicket(this.env, payload.ticket, { room: room.id, client: clientId }) : null;
      if (payload.ticket && !account) return;
      const now = this.loadRoom(); // Checking took a moment, and the person may have left
      const person = now?.players?.[clientId] || now?.spectators?.[clientId];
      if (!person || person.acc === account?.p) return;
      now.accounts = { ...now.accounts, [clientId]: account };
      if (account) person.acc = account.p;
      else {
        delete now.accounts[clientId];
        delete person.acc;
      }
      const held = now.heldNotes?.[clientId];
      if (held) delete now.heldNotes[clientId];
      const back = Boolean(account && (await this.takeOldSeats(now, clientId)));
      if (!back) this.publishMembers(now);
      if (!held) return;
      this.saveRoom(now);
      if (!back) this.broadcast(EVENTS.SYSTEM_MSG, this.sysMsg(held.joined));
      // Back in their own seat they may have their own character again; if not, they are still told why
      const me = now.players[clientId] || now.spectators[clientId];
      if (held.taken && (!back || me.avatar.id !== now.wantedAvatars?.[clientId])) {
        this.sendTo(clientId, EVENTS.SYSTEM_MSG, this.sysMsg(held.taken));
      }
      return;
    }

    // ── NAME AND CHARACTER, changed in the profile. During a match everybody stays who they are ──
    if (event === EVENTS.SET_PROFILE) {
      const v = validateCreateRoom(payload);
      if (!v.ok || !['waiting', 'lobby', 'rules_ready'].includes(room.status)) return;
      const others = [...Object.values(room.players), ...Object.values(room.spectators || {})].filter((p) => p.id !== clientId);
      const before = { name: member.name, avatar: member.avatar?.id };
      const taken = others.some((p) => p.avatar?.id === v.avatar.id);
      const tellTaken = taken && room.wantedAvatars?.[clientId] !== v.avatar.id;
      member.name = v.playerName;
      if (taken) room.wantedAvatars = { ...room.wantedAvatars, [clientId]: v.avatar.id };
      else {
        member.avatar = v.avatar;
        if (room.wantedAvatars) delete room.wantedAvatars[clientId];
      }
      if (member.name !== before.name || member.avatar?.id !== before.avatar) this.publishMembers(room);
      else this.saveRoom(room);
      if (member.name !== before.name) this.broadcast(EVENTS.SYSTEM_MSG, this.sysMsg(`${before.name} đổi tên thành ${member.name}.`));
      if (tellTaken) this.sendTo(clientId, EVENTS.SYSTEM_MSG, this.sysMsg(`${v.avatar.name} đã có người chọn, trong phòng này bạn vẫn là ${member.avatar.name} nha.`));
      return;
    }

    // ── VOICE CHAT: who talks and listens; the sound itself never comes through here ──
    if (event === EVENTS.VOICE_STATE) {
      const state = cleanVoiceState(payload);
      room.voice = { ...room.voice };
      // Whether the microphone may open right now is up to shareMics; until then it is a raised hand
      if (state) room.voice[clientId] = state.mic && !room.voice[clientId]?.mic ? { ...state, mic: false, hand: true } : state;
      else delete room.voice[clientId];
      this.publishMembers(room);
      return;
    }
    if (event === EVENTS.VOICE_ALLOW) {
      const id = String(payload.id || '');
      if (room.players[clientId]?.role !== 'host' || !Object.hasOwn(room.spectators || {}, id)) return;
      room.voiceOk = { ...room.voiceOk, [id]: payload.on === true };
      this.publishMembers(room);
      return;
    }
    if (event === EVENTS.VOICE_SIGNAL) {
      const to = String(payload.to || '');
      const data = validateVoiceSignal(payload.data);
      if (data && to !== clientId && room.voice?.[clientId] && Object.hasOwn(room.voice, to) && meet(room.voice, this.sidesNow(room), clientId, to)) {
        this.sendTo(to, EVENTS.VOICE_SIGNAL, { from: clientId, data });
      }
      return;
    }

    // ── TAKE A SEAT (Spectator -> player, now or after this match) ──
    if (event === EVENTS.TAKE_SEAT) {
      const spectator = room.spectators?.[clientId];
      if (!spectator) return;
      const free = Object.keys(room.players).length < this.seatLimit(room);
      if (free && (room.status === 'rules_ready' || room.status === 'lobby')) {
        this.addPlayer(room, spectator);
        this.announceSeat(room, clientId);
        this.broadcast(EVENTS.SYSTEM_MSG, this.sysMsg(`${spectator.name} vào chơi.`));
        return;
      }
      spectator.wantsSeat = payload.wants !== false;
      if (spectator.wantsSeat) delete spectator.resting;
      this.publishMembers(room);
      return;
    }

    if (!room.players[clientId]) return;

    // ── STAND UP AND WATCH (before a match; the host may also make room for somebody who waits) ──
    if (event === EVENTS.STAND_UP) {
      if (!['lobby', 'rules_ready'].includes(room.status) || Object.keys(room.players).length <= 2) return;
      const asked = String(payload.id || clientId);
      if (!Object.hasOwn(room.players, asked) || (asked !== clientId && room.players[clientId].role !== 'host')) return;
      const { name } = room.players[asked];
      this.standUp(room, asked, { resting: true });
      this.passHostOn(room);
      this.publishMembers(room);
      this.broadcast(EVENTS.SYSTEM_MSG, this.sysMsg(`${name} ngồi xem.`));
      await this.afterFreeSeat(room);
      return;
    }

    // ── HOST ONLY: remove somebody, hand over, lock the door ────
    if (event === EVENTS.KICK_MEMBER || event === EVENTS.TRANSFER_HOST || event === EVENTS.LOCK_ROOM) {
      if (room.players[clientId].role !== 'host') return;
      if (event === EVENTS.LOCK_ROOM) {
        room.locked = payload.locked === true;
        this.publishMembers(room);
        this.broadcast(
          EVENTS.SYSTEM_MSG,
          this.sysMsg(room.locked ? 'Chủ phòng đã khóa phòng, người mới không vào được.' : 'Chủ phòng đã mở khóa phòng.')
        );
        return;
      }
      const targetId = String(payload.id || '');
      if (targetId === clientId) return;
      if (event === EVENTS.KICK_MEMBER) {
        await this.removeMember(room, targetId, 'kicked');
        return;
      }
      if (!Object.hasOwn(room.players, targetId) || room.disconnectedPlayers?.[targetId]) return;
      room.players[clientId].role = 'guest';
      room.players[targetId].role = 'host';
      this.publishMembers(room);
      this.broadcast(EVENTS.SYSTEM_MSG, this.sysMsg(`${room.players[targetId].name} là chủ phòng mới.`));
      return;
    }

    // ── TEAMS: everybody moves freely, the host may also move others ──
    if (event === EVENTS.PICK_TEAM) {
      const ids = this.seatIds(room);
      const teamCount = this.teamCount(room);
      if (room.status !== 'rules_ready' || !ALL_TEAMS.slice(0, teamCount).includes(payload.team)) return;
      const isHost = room.players[clientId].role === 'host';
      const targetId = isHost && ids.includes(payload.id) ? payload.id : clientId;
      if (room.teams?.[targetId] === payload.team) return;
      room.teams = pickTeam(ids, room.teams, targetId, payload.team, teamCount);
      this.askEverybodyAgain(room);
      this.publishMembers(room);
      return;
    }

    // ── SHUFFLE TEAMS (host only) ──────────────────────────────
    if (event === EVENTS.SHUFFLE_TEAMS) {
      const ids = this.seatIds(room);
      if (room.status !== 'rules_ready' || room.players[clientId].role !== 'host' || ids.length < 3) return;
      const teamCount = this.teamCount(room);
      if (!teamCount) return;
      room.teams = shuffleTeams(ids, room.teams, teamCount);
      this.askEverybodyAgain(room);
      this.publishMembers(room);
      this.broadcast(EVENTS.SYSTEM_MSG, this.sysMsg('Chủ phòng vừa xáo lại đội.'));
      return;
    }

    // ── A GUEST ASKS FOR A GAME: the host still decides ────────
    if (event === EVENTS.WISH_GAME) {
      const { gameType } = payload;
      if (room.status !== 'lobby' || room.players[clientId].role === 'host' || !validateGameType(gameType)) return;
      room.wishes = { ...room.wishes };
      if (room.wishes[clientId] === gameType) delete room.wishes[clientId];
      else room.wishes[clientId] = gameType;
      this.publishMembers(room);
      return;
    }

    // ── UPDATE SETTINGS (All Players in Room) ──────────────────
    if (event === EVENTS.UPDATE_SETTINGS) {
      if (room.status !== 'lobby' && room.status !== 'rules_ready') return;
      const gameType = payload?.gameType || room.selectedGame;
      if (!validateGameType(gameType)) return;

      const sanitized = sanitizeSettings(gameType, payload?.settings);
      if (
        TEAM_MODE_GAMES.includes(gameType) &&
        ['2v2', 'teams'].includes(sanitized.teamMode) &&
        Object.keys(room.players).length < 4
      ) {
        sanitized.teamMode = 'ffa';
      }
      // Skills belong to each player and never travel with the shared settings
      if (REFRESH_PICKS[gameType]) sanitized.picks = REFRESH_PICKS[gameType](room).picks;
      if (gameType === GAME_TYPES.UNO) noteByHand(room.settings?.[gameType], sanitized);
      const sidesBefore = JSON.stringify(this.sidesNow(room));
      const teamsBefore = this.teamCount(room);
      room.settings = { ...(room.settings || defaultAllSettings()), [gameType]: sanitized };
      if (this.teamCount(room) !== teamsBefore) this.balance(room);

      // Reset ready flags if settings changed during rules_ready so everyone confirms updated rules
      if (room.status === 'rules_ready' && room.selectedGame === gameType) {
        this.askEverybodyAgain(room);
      }
      this.saveRoom(room);
      this.broadcast(EVENTS.SETTINGS_UPDATED, { gameType, settings: sanitized });
      if (JSON.stringify(this.sidesNow(room)) !== sidesBefore) this.publishMembers(room);
      this.broadcast(
        EVENTS.SYSTEM_MSG,
        this.sysMsg(`${room.players[clientId].name} đã cập nhật cài đặt trận đấu.`)
      );
      return;
    }

    // ── HEAD SOCCER: pick my skill ─────────────────────────────
    if (event === EVENTS.SOCCER_PICK) {
      if (room.status !== 'rules_ready' || room.selectedGame !== GAME_TYPES.HEAD_SOCCER) return;
      applySoccerPick(room, clientId, payload);
      this.publishPicks(room);
      return;
    }

    // ── LANTERN RUN: pick my shoes ─────────────────────────────
    if (event === EVENTS.TUNNEL_PICK) {
      if (room.status !== 'rules_ready' || room.selectedGame !== GAME_TYPES.LANTERN_RUN || !room.players[clientId]) return;
      applyTunnelPick(room, clientId, payload);
      this.publishPicks(room);
      return;
    }

    // ── PLAYING ALONE while the room stays open ────────────────
    if (event === EVENTS.SOLO_PLAY) {
      const player = room.players[clientId];
      const solo = soloGame(payload?.game)?.id;
      if (!player || player.solo === solo) return;
      if (solo) player.solo = solo;
      else delete player.solo;
      this.publishMembers(room);
      return;
    }

    // ── SELECT GAME (host only) ────────────────────────────────
    if (event === EVENTS.SELECT_GAME) {
      const { gameType } = payload;
      if (room.players[clientId].role !== 'host') return;
      // Somebody still alone may choose too: whoever opens the invite link then lands right in that game
      if (!['waiting', 'lobby'].includes(room.status) || !validateGameType(gameType)) return;

      await this.openRules(room, gameType);
      return;
    }

    // ── CANCEL GAME SELECT (host only, back to the menu from the rules) ──
    if (event === EVENTS.CANCEL_GAME_SELECT) {
      if (room.status !== 'rules_ready' || room.players[clientId].role !== 'host') return;
      await this.backToLobby(room);
      return;
    }

    // ── PLAYER READY / UNREADY ─────────────────────────────────
    if (event === EVENTS.PLAYER_READY || event === EVENTS.PLAYER_UNREADY) {
      if (room.status !== 'rules_ready') return;
      if (!room.readyStatus) room.readyStatus = {};
      room.readyStatus[clientId] = event === EVENTS.PLAYER_READY && !this.teamProblem(room);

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
      this.noteQuit(room, clientId, 'forfeit');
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
      if (room.selectedGame === GAME_TYPES.ICE_CREAM) {
        await forfeitIceCream(this, room, clientId);
        return;
      }
      if (room.selectedGame === GAME_TYPES.PUPPET_ARCHERS) {
        await forfeitPuppetArchers(this, room, clientId);
        return;
      }
      if (room.selectedGame === GAME_TYPES.LANTERN_RUN) {
        await forfeitLanternRun(this, room, clientId);
        return;
      }
      if (room.selectedGame === GAME_TYPES.TRAP_ALLEY) {
        await forfeitTrapAlley(this, room, clientId);
        return;
      }
      if (room.selectedGame === GAME_TYPES.MOVING_HOUSE) {
        await forfeitMovingHouse(this, room, clientId);
        return;
      }
      if (room.selectedGame === GAME_TYPES.POOL) {
        await forfeitPool(this, room, clientId);
        return;
      }
      if (room.selectedGame === GAME_TYPES.UNO) {
        await forfeitUno(this, room, clientId);
        return;
      }
      if (room.selectedGame === GAME_TYPES.JUNGLE) {
        await forfeitJungle(this, room, clientId);
        return;
      }
      if (room.selectedGame === GAME_TYPES.LUDO) {
        await forfeitLudo(this, room, clientId);
        return;
      }
      if (room.selectedGame === GAME_TYPES.WALL_CHESS) {
        await forfeitWallChess(this, room, clientId);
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
      } else if (room.selectedGame === GAME_TYPES.ICE_CREAM) {
        if (await handleIceEvent(this, room, clientId, event, payload)) return;
      } else if (room.selectedGame === GAME_TYPES.PUPPET_ARCHERS) {
        if (await handleArcherEvent(this, room, clientId, event, payload)) return;
      } else if (room.selectedGame === GAME_TYPES.LANTERN_RUN) {
        if (await handleTunnelEvent(this, room, clientId, event, payload)) return;
      } else if (room.selectedGame === GAME_TYPES.TRAP_ALLEY) {
        if (await handleAlleyEvent(this, room, clientId, event, payload)) return;
      } else if (room.selectedGame === GAME_TYPES.MOVING_HOUSE) {
        if (await handleMovingEvent(this, room, clientId, event, payload)) return;
      } else if (room.selectedGame === GAME_TYPES.POOL) {
        if (await handlePoolEvent(this, room, clientId, event, payload)) return;
      } else if (room.selectedGame === GAME_TYPES.UNO) {
        if (await handleUnoEvent(this, room, clientId, event, payload)) return;
      } else if (room.selectedGame === GAME_TYPES.LUDO) {
        if (await handleLudoEvent(this, room, clientId, event, payload)) return;
      } else if (room.selectedGame === GAME_TYPES.JUNGLE) {
        if (await handleJungleEvent(this, room, clientId, event, payload)) return;
      } else if (room.selectedGame === GAME_TYPES.WALL_CHESS) {
        if (await handleWallEvent(this, room, clientId, event, payload)) return;
      }
    }

    // ── WHAT NEXT (after a match) ──────────────────────────────
    if (event === EVENTS.REQUEST_REMATCH) await this.vote(room, clientId, 'rematch');
    if (event === EVENTS.REQUEST_LOBBY) await this.vote(room, clientId, 'lobby');
  }

  // ── WebSocket Disconnect with Grace Window ─────────────────
  async handleUnexpectedDisconnect(ws) {
    const att = ws.deserializeAttachment();
    if (!att) return;
    const { clientId, connId } = att;
    const room = this.loadRoom();
    if (!room?.players?.[clientId] && !room?.spectators?.[clientId]) return;

    // Ignore if player already opened a newer replacement WebSocket
    const hasNewerSocket = this.ctx.getWebSockets().some((other) => {
      if (other === ws) return false;
      const oAtt = other.deserializeAttachment();
      return oAtt && oAtt.clientId === clientId && oAtt.connId !== connId;
    });
    if (hasNewerSocket) return;

    // Start a grace period instead of instantly destroying the room!
    const alone = Object.keys(room.players).length < 2;
    const graceMs = alone ? WAITING_GRACE_MS : RECONNECT_GRACE_MS;
    room.disconnectedPlayers = { ...(room.disconnectedPlayers || {}), [clientId]: Date.now() + graceMs };
    if (room.voice?.[clientId]) {
      delete room.voice[clientId];
      this.publishMembers(room);
    }
    this.saveRoom(room);

    if (room.players[clientId]) {
      this.broadcast(
        EVENTS.OPPONENT_RECONNECTING,
        { clientId, playerName: room.players[clientId].name, timeoutMs: graceMs },
        clientId
      );
    }
    await this.scheduleNamedTimer(`reconnect:${clientId}`, graceMs, { clientId });
  }

  async webSocketClose(ws, code, reason) {
    // Only trigger grace disconnect if not an intentional leave/cancel/replacement
    if (reason !== 'left_room' && reason !== 'replaced') {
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
