import { AVATARS, DEFAULT_SETTINGS, EVENTS, GAME_TYPES } from '../../shared/protocol.js';
import { MAPS, normalizeArcherPicks } from '../../shared/archerData.js';
import {
  STEP_S,
  createArcherState,
  offersOf,
  packArchers,
  pickBlessing,
  releaseInput,
  removeArcher,
  saveHeroes,
  setInput,
  setupOf,
  shoot,
  stepArchers,
} from '../../shared/archerRules.js';
import { playBot } from '../../shared/archerBot.js';
import { balanceTeams } from '../../shared/teams.js';
import { validateArcherInput, validateArcherShot } from '../validators.js';

const TICK_MS = 33;
const TYPE = GAME_TYPES.PUPPET_ARCHERS;

function seatOrder(room) {
  return Object.values(room.players)
    .sort((a, b) => (a.slotIndex ?? 0) - (b.slotIndex ?? 0))
    .map((p) => p.id);
}

/** Settings with a stance and a special arrow for exactly the people in the room. */
export function refreshArcherPicks(room) {
  const settings = { ...DEFAULT_SETTINGS[TYPE], ...(room.settings?.[TYPE] || {}) };
  settings.picks = normalizeArcherPicks(seatOrder(room), settings.picks);
  room.settings = { ...room.settings, [TYPE]: settings };
  return settings;
}

export function applyArcherPick(room, clientId, payload) {
  const settings = refreshArcherPicks(room);
  settings.picks = normalizeArcherPicks(seatOrder(room), { ...settings.picks, [clientId]: { ...settings.picks[clientId], ...payload } });
}

const isCoop = (gs) => gs.settings.teamMode === 'coop';
const isPlaying = (gs, room, id) => !gs.quit[id] && Boolean(room.players[id]);

function buildMatchPayload(gs, rt) {
  return {
    mode: gs.settings.teamMode,
    targetScore: gs.targetScore,
    scores: gs.scores,
    roster: gs.roster,
    quit: gs.quit,
    phase: gs.phase,
    setup: rt ? setupOf(rt.state) : null,
    state: rt ? packArchers(rt.state) : null,
    offers: rt?.state.phase === 'bless' ? offersOf(rt.state) : null,
  };
}

export function buildArcherClientSnapshot(ctx, room) {
  return room.gameState ? buildMatchPayload(room.gameState, ctx.archerRuntime) : null;
}

export async function initPuppetArchers(ctx, room) {
  ctx.stopTankLoop();
  await ctx.clearAlarm();

  const settings = refreshArcherPicks(room);
  const ids = seatOrder(room);
  if (settings.teamMode === '2v2' && ids.length !== 4) settings.teamMode = 'ffa';
  const sides = settings.teamMode === '2v2' ? balanceTeams(ids, room.teams) : null;
  const roster = ids.map((id) => ({
    id,
    team: settings.teamMode === 'coop' ? 'P' : sides ? sides[id] : id,
    name: room.players[id].name,
    avatar: room.players[id].avatar?.id || AVATARS[0].id,
    slot: room.players[id].slotIndex ?? 0,
    ...settings.picks[id],
  }));
  room.gameState = {
    targetScore: settings.targetScore,
    scores: {},
    roster,
    teamMap: sides,
    quit: {},
    map: Math.floor(Math.random() * MAPS.length),
    wave: 1,
    points: 0,
    saved: null,
    phase: 'fighting',
    settings,
    lastWinnerId: null,
    lastWinnerTeam: null,
    lastWinnerName: '',
    lastReason: null,
  };
  ctx.saveRoom(room);

  ctx.broadcast(EVENTS.GAME_STARTED, { gameType: TYPE, targetScore: settings.targetScore });
  ctx.broadcast(EVENTS.SYSTEM_MSG, ctx.sysMsg(isCoop(room.gameState) ? 'Bắt đầu Rối Gỗ Bắn Cung: cả nhóm cùng vượt đợt!' : `Bắt đầu Rối Gỗ Bắn Cung: thắng ${settings.targetScore} round trước là vô địch!`));
  startArcherMatch(ctx, room);
}

/** Also used after the server lost its memory: scores are saved every round, blessings and points every wave. */
export function startArcherMatch(ctx, room) {
  ctx.stopTankLoop();
  const gs = room.gameState;
  if (!gs || room.status !== 'playing') return;
  const coop = isCoop(gs);
  // A wave that opens a new landscape moves on by itself, also when it is played again
  const movesOn = coop && gs.wave > 1 && gs.wave % 5 === 1;
  const state = createArcherState({
    mode: coop ? 'waves' : 'duel',
    seed: Math.floor(Math.random() * 2 ** 32),
    roster: gs.roster.filter((r) => isPlaying(gs, room, r.id)),
    target: gs.targetScore,
    scores: gs.scores,
    map: movesOn ? (gs.map + MAPS.length - 1) % MAPS.length : gs.map,
    perch: gs.settings.perch,
    wind: gs.settings.wind,
    gifts: gs.settings.gifts,
    wave: coop ? gs.wave - 1 : 0,
    saved: gs.saved,
  });
  state.events = []; // The message below already tells everything
  ctx.archerRuntime = { state, lastAt: Date.now(), spare: 0 };
  ctx.broadcast(EVENTS.ARCHER_MATCH, buildMatchPayload(gs, ctx.archerRuntime));
  ctx.startTankLoop(() => runArcherTick(ctx), TICK_MS);
}

function finishArcherMatch(ctx, room, winner, reason) {
  const gs = room.gameState;
  if (!gs || room.status !== 'playing') return;
  const state = ctx.archerRuntime?.state;
  ctx.stopTankLoop();
  ctx.archerRuntime = null;
  room.status = 'finished';

  const coop = isCoop(gs);
  const winners = coop ? [] : gs.roster.filter((r) => r.team === winner && isPlaying(gs, room, r.id));
  for (const w of winners) ctx.recordWin(room, w.id);
  gs.phase = 'game_over';
  gs.lastWinnerId = !gs.teamMap && winners[0] ? winners[0].id : null;
  gs.lastWinnerTeam = gs.teamMap ? winner : null;
  gs.lastWinnerName = winners.map((w) => w.name).join(' & ');
  gs.lastReason = reason;
  gs.lastStats = { quit: gs.quit, coop, waves: coop ? Math.max(0, (state?.wave ?? gs.wave) - 1) : 0, points: state?.points ?? gs.points };
  ctx.saveRoom(room);

  ctx.broadcast(EVENTS.ARCHER_GAME_OVER, {
    winnerId: gs.lastWinnerId,
    winnerTeam: gs.lastWinnerTeam,
    winnerName: gs.lastWinnerName,
    scores: gs.scores,
    teamMap: gs.teamMap,
    stats: gs.lastStats,
    reason,
    players: room.players,
  });
  const { waves, points } = gs.lastStats;
  ctx.broadcast(EVENTS.SYSTEM_MSG, ctx.sysMsg(coop ? `Cả nhóm qua được ${waves} đợt, ${points} điểm.` : winners.length ? `${gs.lastWinnerName} thắng trận bắn cung!` : 'Trận bắn cung kết thúc.'));
}

const short = (v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v);

/** What happened, ready to send. */
function tidy(state, e) {
  if (e.k === 'setup') return { k: 'setup', setup: setupOf(state) };
  return Object.fromEntries(Object.entries(e).map(([key, v]) => [key, short(v)]));
}

function runArcherTick(ctx) {
  const room = ctx.loadRoom();
  const rt = ctx.archerRuntime;
  if (!rt || room?.status !== 'playing' || room.selectedGame !== TYPE) {
    ctx.stopTankLoop();
    return;
  }
  const gs = room.gameState;
  const { state } = rt;
  for (const p of state.puppets) if ((p.keys || p.drawing) && room.disconnectedPlayers?.[p.id]) releaseInput(state, p.id);

  const now = Date.now();
  rt.spare = Math.min(0.2, rt.spare + Math.max(0, now - rt.lastAt) / 1000);
  rt.lastAt = now;
  const events = [];
  while (rt.spare >= STEP_S && state.phase !== 'over') {
    rt.spare -= STEP_S;
    for (const p of state.puppets) if (p.bot) playBot(state, p);
    for (const e of stepArchers(state)) events.push(tidy(state, e));
  }
  ctx.broadcast(EVENTS.ARCHER_STATE, { s: packArchers(state), e: events });

  if (events.some((e) => e.k === 'setup' || e.k === 'roundEnd')) {
    gs.scores = { ...state.scores };
    gs.map = state.map;
    gs.points = state.points;
    if (isCoop(gs)) {
      gs.wave = state.wave;
      gs.saved = saveHeroes(state);
    }
    ctx.saveRoom(room);
  }
  if (state.phase === 'over') finishArcherMatch(ctx, room, state.winner, 'win');
}

export async function handleArcherEvent(ctx, room, clientId, event, payload) {
  if (![EVENTS.ARCHER_INPUT, EVENTS.ARCHER_SHOOT, EVENTS.ARCHER_BLESS].includes(event)) return false;
  const rt = ctx.archerRuntime;
  if (!rt) {
    startArcherMatch(ctx, room); // The Durable Object was evicted and lost the running match
    return true;
  }
  if (room.gameState.quit[clientId]) return true;
  if (event === EVENTS.ARCHER_BLESS) {
    pickBlessing(rt.state, clientId, payload?.id);
  } else if (event === EVENTS.ARCHER_INPUT) {
    const v = validateArcherInput(payload);
    if (v.ok) setInput(rt.state, clientId, v.input);
  } else {
    const v = validateArcherShot(payload);
    if (!v.ok) return true;
    shoot(rt.state, clientId, v.a, v.p);
    setInput(rt.state, clientId, { d: false, p: 0 }); // The page has let go, whether an arrow left or not
  }
  return true;
}

/** A player forfeited, left or timed out. */
export async function eliminateArcher(ctx, room, removedId, reason = 'forfeit') {
  const gs = room.gameState;
  if (!gs || room.status !== 'playing' || gs.quit[removedId]) return;
  gs.quit = { ...gs.quit, [removedId]: true };
  if (ctx.archerRuntime) removeArcher(ctx.archerRuntime.state, removedId);
  const left = [...new Set(gs.roster.filter((r) => isPlaying(gs, room, r.id)).map((r) => r.team))];
  if (left.length < (isCoop(gs) ? 1 : 2)) {
    finishArcherMatch(ctx, room, left[0] || null, reason);
    return;
  }
  ctx.saveRoom(room);
  ctx.broadcast(EVENTS.ARCHER_QUIT, { quit: gs.quit });
}

export async function forfeitPuppetArchers(ctx, room, forfeiterId) {
  if (!room.gameState || room.gameState.quit[forfeiterId]) return;
  const name = room.players[forfeiterId]?.name || 'Người chơi';
  ctx.broadcast(EVENTS.SYSTEM_MSG, ctx.sysMsg(`${name} đã bỏ cuộc trận bắn cung.`));
  await eliminateArcher(ctx, room, forfeiterId, 'forfeit');
}
