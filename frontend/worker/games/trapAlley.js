// "Hẻm Lắm Bẫy" in a room. AlleyMatch keeps the rules; this file keeps the time, tells everybody and saves the coins.
import { AlleyMatch } from '../../shared/alleyMatch.js';
import { LEVELS } from '../../shared/alleyRules.js';
import { packRacer } from '../../shared/alleyRun.js';
import { ALLEY_PACE, AVATARS, DEFAULT_SETTINGS, EVENTS, GAME_TYPES } from '../../shared/protocol.js';
import { validateAlleyAction, validateAlleyInput } from '../validators.js';

const TYPE = GAME_TYPES.TRAP_ALLEY;
const TICK_MS = 33;
const READY_MS = 2800;
const LATE = 45; // Steps a page may be behind before its runner goes on without it
const EARLY = 12;
const NODES = 90; // How much of the search for a way through is done per step of the clock
const SILENT = new Set(['jump', 'land', 'wall']); // Every page works these out by itself

function seatOrder(room) {
  return Object.values(room.players)
    .sort((a, b) => (a.slotIndex ?? 0) - (b.slotIndex ?? 0))
    .map((p) => p.id);
}

const isPlaying = (gs, room, id) => !gs.quit[id] && Boolean(room.players[id]);
const tickNow = (rt) => (Date.now() - rt.startAt) * 0.06;
const packAll = (match) => Object.fromEntries(match.runners.map((r) => [r.id, packRacer(r)]));

/** Everything a page needs to go on from here, at any moment of the match. */
function buildPayload(gs, rt, events = []) {
  const match = rt?.match;
  const base = { level: gs.level, goal: gs.goal, roster: gs.roster, quit: gs.quit, phase: gs.phase, events };
  if (!match) return { ...base, stage: null, coins: gs.saved?.coins || {}, round: gs.saved?.round || 1 };
  const moving = match.phase === 'ready' || match.phase === 'run' || match.phase === 'score';
  return {
    ...base,
    stage: match.phase,
    round: match.round,
    coins: Object.fromEntries(match.players.map((p) => [p.id, p.coins])),
    order: match.order,
    each: match.each,
    took: match.took,
    pile: match.pile,
    hands: match.hands,
    half: Object.fromEntries(Object.entries(match.half).map(([id, piece]) => [id, piece.id])),
    pieces: match.pieces,
    msLeft: match.left === null ? null : Math.round(match.left * 1000),
    gain: match.phase === 'score' ? match.gain : {},
    winner: match.winner,
    limit: match.run.limit,
    racers: moving ? packAll(match) : {},
    fell: moving ? match.run.fell : [],
    startIn: match.phase === 'ready' || match.phase === 'run' ? rt.startAt - Date.now() : 0,
  };
}

export function buildAlleyClientSnapshot(ctx, room) {
  return room.gameState ? buildPayload(room.gameState, ctx.alleyRuntime) : null;
}

export async function initTrapAlley(ctx, room) {
  ctx.stopTankLoop();
  await ctx.clearAlarm();
  const settings = { ...DEFAULT_SETTINGS[TYPE], ...(room.settings?.[TYPE] || {}) };
  const roster = seatOrder(room).map((id) => ({
    id,
    name: room.players[id].name,
    avatar: room.players[id].avatar?.id || AVATARS[0].id,
    slot: room.players[id].slotIndex ?? 0,
  }));
  room.gameState = {
    level: LEVELS[settings.level] ? settings.level : Math.floor(Math.random() * LEVELS.length),
    goal: settings.targetScore,
    pace: settings.pace,
    roster,
    quit: {},
    saved: null, // What AlleyMatch.save() gave at the last change of phase
    phase: 'fighting',
    lastWinnerId: null,
    lastWinnerName: '',
    lastReason: null,
  };
  ctx.saveRoom(room);
  ctx.broadcast(EVENTS.GAME_STARTED, { gameType: TYPE, targetScore: settings.targetScore });
  ctx.broadcast(EVENTS.SYSTEM_MSG, ctx.sysMsg(`Bắt đầu Hẻm Lắm Bẫy: ai gom đủ ${settings.targetScore} xu trước là thắng!`));
  startAlleyMatch(ctx, room);
}

/** Also used after the server lost its memory: the coins and the alley are saved, only the phase that was on is repeated. */
export function startAlleyMatch(ctx, room) {
  ctx.stopTankLoop();
  const gs = room.gameState;
  if (!gs || room.status !== 'playing') return;
  const match = new AlleyMatch({
    seed: 1 + Math.floor(Math.random() * 1e9),
    level: gs.level,
    goal: gs.goal,
    limits: ALLEY_PACE[gs.pace] || ALLEY_PACE.normal,
    together: true,
    nodes: NODES,
    saved: gs.saved,
    players: gs.roster.map(({ id, name }) => ({ id, name, bot: false, out: !isPlaying(gs, room, id) })),
  });
  ctx.alleyRuntime = { match, last: Date.now(), owed: 0, startAt: 0, seats: {}, phase: '' };
  afterChange(ctx, room);
  if (ctx.alleyRuntime) ctx.startTankLoop(() => runAlleyTick(ctx), TICK_MS);
}

/** Something other than the running itself has changed: everybody hears about it, and a new phase is saved. */
function afterChange(ctx, room) {
  const gs = room.gameState;
  const rt = ctx.alleyRuntime;
  const { match } = rt;
  if (rt.phase !== match.phase) {
    rt.phase = match.phase;
    if (match.phase === 'ready') {
      rt.startAt = Date.now() + READY_MS;
      rt.seats = Object.fromEntries(match.runners.map((r) => [r.id, { queue: [], keys: 0, upTo: 0, alone: false, forced: 0 }]));
    }
    // Not while placing: what is half built would be built twice
    if (match.phase !== 'place') {
      gs.saved = match.save();
      ctx.saveRoom(room);
    }
  }
  ctx.broadcast(EVENTS.ALLEY_VIEW, buildPayload(gs, rt, match.drain()));
  if (match.phase === 'over') finishAlleyMatch(ctx, room, gs.roster.find((r) => r.id === match.winner) || null, 'win');
}

/** Every runner moves by exactly the steps its page has reported, so nobody pays for a slow connection. */
function advance(rt, r, now, away) {
  const seat = rt.seats[r.id];
  if (away) Object.assign(seat, { queue: [], keys: 0, alone: true });
  const to = Math.floor(seat.alone ? now : Math.max(now - LATE, Math.min(seat.upTo, now + EARLY)));
  while (r.tick < to) {
    const n = r.tick + 1;
    while (seat.queue.length && seat.queue[0][0] <= n) seat.keys = seat.queue.shift()[1];
    if (n > seat.upTo) {
      if (++seat.forced > 60) seat.keys = 0;
    } else seat.forced = 0;
    rt.match.stepRunner(r, seat.keys);
  }
}

function runAlleyTick(ctx) {
  const room = ctx.loadRoom();
  const rt = ctx.alleyRuntime;
  if (!rt || room?.status !== 'playing' || room.selectedGame !== TYPE) {
    ctx.stopTankLoop();
    return;
  }
  const { match } = rt;
  const at = Date.now();
  const passed = Math.min(500, at - rt.last);
  rt.last = at;
  rt.owed += passed * 0.06;
  match.away = room.disconnectedPlayers || {};
  while (rt.owed >= 1) {
    rt.owed -= 1;
    if (rt.phase === match.phase) match.tickClock();
  }
  if (match.phase === 'ready' && rt.phase === 'ready' && at >= rt.startAt) match.go();
  if (match.phase === 'run') {
    if (rt.phase !== 'run') {
      afterChange(ctx, room);
      return;
    }
    const now = tickNow(rt);
    for (const r of match.runners) if (!match.player(r.id).out) advance(rt, r, now, Boolean(match.away[r.id]));
    if (!match.watch(passed / 1000)) {
      const e = match.drain().filter((o) => !SILENT.has(o.k));
      ctx.broadcast(EVENTS.ALLEY_STATE, { s: match.round, n: Math.floor(now), r: packAll(match), f: match.run.fell, e });
      return;
    }
  }
  if (rt.phase !== match.phase || match.events.length) afterChange(ctx, room);
}

function finishAlleyMatch(ctx, room, winner, reason) {
  const gs = room.gameState;
  if (!gs || room.status !== 'playing') return;
  const match = ctx.alleyRuntime?.match;
  const coins = match ? Object.fromEntries(match.players.map((p) => [p.id, p.coins])) : gs.saved?.coins || {};
  ctx.stopTankLoop();
  ctx.alleyRuntime = null;
  room.status = 'finished';
  if (winner) ctx.recordWin(room, winner.id);
  Object.assign(gs, { phase: 'game_over', scores: coins, lastWinnerId: winner?.id || null, lastWinnerName: winner?.name || '', lastReason: reason, lastStats: { quit: gs.quit } });
  ctx.saveRoom(room);
  ctx.broadcast(EVENTS.ALLEY_GAME_OVER, {
    winnerId: gs.lastWinnerId,
    winnerName: gs.lastWinnerName,
    scores: coins,
    stats: gs.lastStats,
    reason,
    players: room.players,
  });
  ctx.broadcast(EVENTS.SYSTEM_MSG, ctx.sysMsg(winner ? `${winner.name} thắng Hẻm Lắm Bẫy với ${coins[winner.id] || 0} xu!` : 'Hẻm Lắm Bẫy kết thúc với tỉ số hòa.'));
}

function act(match, clientId, v) {
  if (v.a === 'pick') return match.pick(clientId, v.slot) ? '' : 'Món này vừa có người lấy';
  if (v.a === 'skip') return match.skip(clientId) ? '' : 'late';
  if (!match.holding(clientId)) return 'late';
  const problem = match.problem(clientId, v.x, v.y, v.rot);
  if (problem) return problem;
  match.place(clientId, v.x, v.y, v.rot);
  return '';
}

export async function handleAlleyEvent(ctx, room, clientId, event, payload) {
  if (event !== EVENTS.ALLEY_INPUT && event !== EVENTS.ALLEY_ACTION) return false;
  const gs = room.gameState;
  if (!isPlaying(gs, room, clientId)) return true;
  if (!ctx.alleyRuntime) startAlleyMatch(ctx, room); // The Durable Object was evicted and lost the running match
  const rt = ctx.alleyRuntime;
  if (!rt) return true;
  const { match } = rt;

  if (event === EVENTS.ALLEY_ACTION) {
    const v = validateAlleyAction(payload);
    if (!v.ok || v.round !== match.round) return true;
    const problem = act(match, clientId, v);
    if (!problem) afterChange(ctx, room);
    else ctx.sendTo(clientId, EVENTS.ALLEY_VIEW, { ...buildPayload(gs, rt), refused: problem === 'late' ? '' : problem });
    return true;
  }

  const seat = rt.seats[clientId];
  if (!seat || (match.phase !== 'ready' && match.phase !== 'run')) return true;
  const v = validateAlleyInput(payload);
  if (!v.ok || v.race !== match.round || v.n > tickNow(rt) + 240) return true;
  let tick = seat.queue.length ? seat.queue[seat.queue.length - 1][0] : 0;
  for (const [t, keys] of v.keys) {
    tick = Math.max(tick, t);
    if (seat.queue.length < 120) seat.queue.push([tick, keys]);
  }
  seat.upTo = Math.max(seat.upTo, v.n);
  seat.alone = false;
  return true;
}

/** Somebody reloaded the page: nothing is held any more. */
export function releaseAlley(ctx, clientId) {
  const seat = ctx.alleyRuntime?.seats[clientId];
  if (seat) Object.assign(seat, { queue: [], keys: 0, alone: true });
}

/** A player forfeited, left or timed out. */
export async function eliminateAlley(ctx, room, removedId, reason = 'forfeit') {
  const gs = room.gameState;
  if (!gs || room.status !== 'playing' || gs.quit[removedId]) return;
  gs.quit = { ...gs.quit, [removedId]: true };
  const left = gs.roster.filter((r) => isPlaying(gs, room, r.id));
  if (left.length < 2) {
    finishAlleyMatch(ctx, room, left[0] || null, reason);
    return;
  }
  ctx.saveRoom(room);
  if (!ctx.alleyRuntime) return;
  ctx.alleyRuntime.match.quit(removedId);
  afterChange(ctx, room);
}

export async function forfeitTrapAlley(ctx, room, forfeiterId) {
  if (!room.gameState || room.gameState.quit[forfeiterId] || !room.players[forfeiterId]) return;
  ctx.broadcast(EVENTS.SYSTEM_MSG, ctx.sysMsg(`${room.players[forfeiterId].name} đã bỏ cuộc trong Hẻm Lắm Bẫy.`));
  await eliminateAlley(ctx, room, forfeiterId, 'forfeit');
}
