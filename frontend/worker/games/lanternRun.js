import { AVATARS, CROWD, DEFAULT_SETTINGS, EVENTS, GAME_TYPES, TEAM_LABELS } from '../../shared/protocol.js';
import { balanceTeams, teamCountOf } from '../../shared/teams.js';
import { SHAPES, createRace, isOver, normalizeShoes, packRunner, pointsFor, ranking, stepRace, teamPoints } from '../../shared/tunnelRules.js';
import { validateTunnelInput } from '../validators.js';

const TICK_MS = 33;
const READY_MS = 3600;
const BREAK_MS = 6500;
const LATE = 45; // Steps a page may be behind before its runner goes on without it
const EARLY = 12;
const HARD = [0.12, 0.34, 0.62];
const TYPE = GAME_TYPES.LANTERN_RUN;

function seatOrder(room) {
  return Object.values(room.players)
    .sort((a, b) => (a.slotIndex ?? 0) - (b.slotIndex ?? 0))
    .map((p) => p.id);
}

/** Settings with a pair of shoes for exactly the people in the room. */
export function refreshTunnelPicks(room) {
  const settings = { ...DEFAULT_SETTINGS[TYPE], ...(room.settings?.[TYPE] || {}) };
  settings.picks = normalizeShoes(seatOrder(room), settings.picks);
  room.settings = { ...room.settings, [TYPE]: settings };
  return settings;
}

export function applyTunnelPick(room, clientId, payload) {
  const settings = refreshTunnelPicks(room);
  settings.picks = normalizeShoes(seatOrder(room), { ...settings.picks, [clientId]: { ...settings.picks[clientId], ...payload } });
}

const isPlaying = (gs, room, id) => !gs.quit[id] && Boolean(room.players[id]);
const tickNow = (rt) => (Date.now() - rt.startAt) * 0.06;

function buildPayload(gs, rt) {
  return {
    mode: gs.settings.mode,
    rounds: gs.rounds,
    round: gs.round,
    scores: gs.scores,
    teamMap: gs.teamMap || null,
    teamScores: gs.teamScores || null,
    roster: gs.roster,
    quit: gs.quit,
    phase: gs.phase,
    standing: rt?.standing || null,
    options: rt?.race.options || null,
    runners: rt ? rt.race.runners.map((r) => r.id) : [],
    startIn: rt ? rt.startAt - Date.now() : 0,
    packs: rt ? packAll(rt.race) : {},
    cracks: rt ? [...rt.race.world.cracks].filter(([, t]) => t > tickNow(rt) - 400) : [],
    fx: rt ? rt.race.world.fx.slice(-12) : [],
  };
}

const packAll = (race) => Object.fromEntries(race.runners.filter((r) => !race.gone[r.id]).map((r) => [r.id, packRunner(r)]));

export function buildTunnelClientSnapshot(ctx, room) {
  return room.gameState ? buildPayload(room.gameState, ctx.tunnelRuntime) : null;
}

export async function initLanternRun(ctx, room) {
  ctx.stopTankLoop();
  await ctx.clearAlarm();
  const settings = refreshTunnelPicks(room);
  const roster = seatOrder(room).map((id) => ({
    id,
    name: room.players[id].name,
    avatar: room.players[id].avatar?.id || AVATARS[0].id,
    slot: room.players[id].slotIndex ?? 0,
    ...settings.picks[id],
  }));
  const ids = roster.map((r) => r.id);
  const teamCount = teamCountOf(TYPE, settings, ids.length);
  const teamMap = teamCount ? balanceTeams(ids, room.teams, teamCount) : null;
  room.gameState = {
    rounds: settings.targetScore,
    round: 1,
    scores: {},
    teamMap,
    teamScores: teamMap ? teamPoints({}, teamMap) : null,
    roster,
    quit: {},
    firstShape: Math.floor(Math.random() * SHAPES.length),
    phase: 'fighting',
    settings,
    lastWinnerId: null,
    lastWinnerName: '',
    lastReason: null,
  };
  ctx.saveRoom(room);
  ctx.broadcast(EVENTS.GAME_STARTED, { gameType: TYPE, targetScore: settings.targetScore });
  ctx.broadcast(EVENTS.SYSTEM_MSG, ctx.sysMsg(`Bắt đầu Đèn Kéo Quân: ${settings.targetScore} đường đua, ${teamMap ? 'đội' : 'ai'} nhiều điểm nhất là vô địch!`));
  startTunnelRace(ctx, room);
}

/** Also used after the server lost its memory: points are saved after every race, so only the running race is repeated. */
export function startTunnelRace(ctx, room) {
  ctx.stopTankLoop();
  const gs = room.gameState;
  if (!gs || room.status !== 'playing') return;
  const { settings, round } = gs;
  if (round > gs.rounds) {
    finishTunnelMatch(ctx, room, champion(gs, room), 'win'); // Lost between the last race and the prize
    return;
  }
  const last = settings.mode === 'last';
  const race = createRace({
    roster: gs.roster.filter((r) => isPlaying(gs, room, r.id)).map(({ id, shoe }) => ({ id, shoe })),
    seed: 1 + Math.floor(Math.random() * 1e9),
    shape: settings.shape === 'random' ? (gs.firstShape + round - 1) % SHAPES.length : settings.shape,
    sections: settings.length,
    hard: Math.min(0.8, HARD[settings.level] + (round - 1) * 0.04),
    slope: last ? 0.045 : 0.025,
    last,
    items: settings.items,
    crowd: gs.roster.length >= CROWD,
    wide: gs.roster.length > CROWD,
    teams: gs.teamMap || null,
  });
  ctx.tunnelRuntime = {
    race,
    startAt: Date.now() + READY_MS,
    seats: Object.fromEntries(race.runners.map((r) => [r.id, { queue: [], keys: 0, upTo: 0, alone: false, forced: 0 }])),
    standing: null,
    nextAt: 0,
  };
  ctx.broadcast(EVENTS.TUNNEL_RACE, buildPayload(gs, ctx.tunnelRuntime));
  ctx.startTankLoop(() => runTunnelTick(ctx), TICK_MS);
}

/** Every runner moves by exactly the steps its page has reported, so nobody pays for a slow connection. */
function advance(rt, r, now, away, out) {
  const seat = rt.seats[r.id];
  const alone = away || seat.alone;
  if (away) {
    seat.queue.length = 0;
    seat.keys = 0;
    seat.alone = true;
  }
  const to = Math.floor(alone ? now : Math.max(now - LATE, Math.min(seat.upTo, now + EARLY)));
  while (r.tick < to) {
    const n = r.tick + 1;
    while (seat.queue.length && seat.queue[0][0] <= n) seat.keys = seat.queue.shift()[1];
    if (n > seat.upTo) {
      if (++seat.forced > 60) seat.keys = 0;
    } else seat.forced = 0;
    stepRace(rt.race, r, seat.keys, out);
  }
}

const SILENT = new Set(['land', 'jump', 'flap', 'turn', 'section']);

function runTunnelTick(ctx) {
  const room = ctx.loadRoom();
  const rt = ctx.tunnelRuntime;
  if (!rt || room?.status !== 'playing' || room.selectedGame !== TYPE) {
    ctx.stopTankLoop();
    return;
  }
  if (rt.standing) {
    if (Date.now() < rt.nextAt) return;
    const gs = room.gameState;
    if (gs.round > gs.rounds) finishTunnelMatch(ctx, room, champion(gs, room, rt), 'win');
    else startTunnelRace(ctx, room);
    return;
  }
  const { race } = rt;
  const now = tickNow(rt);
  if (now < 1) return;
  const events = [];
  for (const r of race.runners) if (!race.gone[r.id]) advance(rt, r, now, Boolean(room.disconnectedPlayers?.[r.id]), events);
  ctx.broadcast(EVENTS.TUNNEL_STATE, { r: packAll(race), e: events.filter((e) => !SILENT.has(e.k)) });
  if (isOver(race)) endRace(ctx, room);
}

function endRace(ctx, room) {
  const gs = room.gameState;
  const rt = ctx.tunnelRuntime;
  const { race } = rt;
  const order = ranking(race);
  const points = pointsFor(gs.roster.length);
  rt.standing = order.map((r, i) => ({ id: r.id, points: points[i] || 0, time: race.world.last || !r.finish ? 0 : r.finish, meters: Math.round(r.s), falls: r.falls }));
  rt.nextAt = Date.now() + BREAK_MS;
  gs.scores = { ...gs.scores };
  for (const s of rt.standing) gs.scores[s.id] = (gs.scores[s.id] || 0) + s.points;
  if (gs.teamMap) gs.teamScores = teamPoints(gs.scores, gs.teamMap);
  gs.lastRaceWinner = rt.standing[0]?.id || null;
  gs.round += 1;
  ctx.saveRoom(room);
  ctx.broadcast(EVENTS.TUNNEL_RACE_END, { standing: rt.standing, scores: gs.scores, teamScores: gs.teamScores || null, round: gs.round, rounds: gs.rounds, nextIn: BREAK_MS });
}

/** Most points; with equal points the better one in the last race. A team is returned as { team, name }. */
function champion(gs, room, rt) {
  const place = (id) => {
    if (!rt?.standing) return id === gs.lastRaceWinner ? 0 : 99;
    const i = rt.standing.findIndex((s) => s.id === id);
    return i < 0 ? 99 : i;
  };
  const playing = gs.roster.filter((r) => isPlaying(gs, room, r.id));
  if (gs.teamMap) {
    const best = (team) => Math.min(...playing.filter((r) => gs.teamMap[r.id] === team).map((r) => place(r.id)));
    const [team] = [...new Set(playing.map((r) => gs.teamMap[r.id]))].sort((a, b) => gs.teamScores[b] - gs.teamScores[a] || best(a) - best(b));
    return team ? { team, name: TEAM_LABELS[team] } : undefined;
  }
  return playing
    .sort((a, b) => (gs.scores[b.id] || 0) - (gs.scores[a.id] || 0) || place(a.id) - place(b.id))[0];
}

function finishTunnelMatch(ctx, room, winner, reason) {
  const gs = room.gameState;
  if (!gs || room.status !== 'playing') return;
  ctx.stopTankLoop();
  ctx.tunnelRuntime = null;
  room.status = 'finished';
  const winners = winner?.team ? gs.roster.filter((r) => gs.teamMap[r.id] === winner.team && isPlaying(gs, room, r.id)) : winner ? [winner] : [];
  for (const w of winners) ctx.recordWin(room, w.id);
  gs.phase = 'game_over';
  gs.lastWinnerId = winner?.id || null;
  gs.lastWinnerTeam = winner?.team || null;
  gs.lastWinnerName = winner?.name || '';
  gs.lastReason = reason;
  gs.lastStats = { quit: gs.quit, teamScores: gs.teamScores || null };
  ctx.saveRoom(room);
  ctx.broadcast(EVENTS.TUNNEL_GAME_OVER, {
    winnerId: gs.lastWinnerId,
    winnerTeam: gs.lastWinnerTeam,
    teamMap: gs.teamMap || null,
    winnerName: gs.lastWinnerName,
    scores: gs.scores,
    stats: gs.lastStats,
    reason,
    players: room.players,
  });
  ctx.broadcast(EVENTS.SYSTEM_MSG, ctx.sysMsg(winner ? `${winner.name} vô địch Đèn Kéo Quân!` : 'Cuộc đua Đèn Kéo Quân kết thúc.'));
}

export async function handleTunnelEvent(ctx, room, clientId, event, payload) {
  if (event !== EVENTS.TUNNEL_INPUT) return false;
  const rt = ctx.tunnelRuntime;
  if (!rt) {
    startTunnelRace(ctx, room); // The Durable Object was evicted and lost the running race
    return true;
  }
  const seat = rt.seats[clientId];
  if (!seat || room.gameState.quit[clientId] || rt.standing) return true;
  const v = validateTunnelInput(payload);
  if (!v.ok || v.n > tickNow(rt) + 240) return true;
  if (v.race !== null && v.race !== rt.race.options.seed) return true; // Still on its way when the last race ended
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
export function releaseTunnel(ctx, clientId) {
  const seat = ctx.tunnelRuntime?.seats[clientId];
  if (seat) Object.assign(seat, { queue: [], keys: 0, alone: true });
}

/** A player forfeited, left or timed out. */
export async function eliminateTunnel(ctx, room, removedId, reason = 'forfeit') {
  const gs = room.gameState;
  if (!gs || room.status !== 'playing' || gs.quit[removedId]) return;
  gs.quit = { ...gs.quit, [removedId]: true };
  if (ctx.tunnelRuntime) ctx.tunnelRuntime.race.gone[removedId] = true;
  const left = gs.roster.filter((r) => isPlaying(gs, room, r.id));
  const sides = gs.teamMap ? [...new Set(left.map((r) => gs.teamMap[r.id]))] : left;
  if (sides.length < 2) {
    finishTunnelMatch(ctx, room, gs.teamMap && sides[0] ? { team: sides[0], name: TEAM_LABELS[sides[0]] } : left[0] || null, reason);
    return;
  }
  ctx.saveRoom(room);
  ctx.broadcast(EVENTS.TUNNEL_QUIT, { quit: gs.quit });
}

export async function forfeitLanternRun(ctx, room, forfeiterId) {
  if (!room.gameState || room.gameState.quit[forfeiterId]) return;
  const name = room.players[forfeiterId]?.name || 'Người chơi';
  ctx.broadcast(EVENTS.SYSTEM_MSG, ctx.sysMsg(`${name} đã bỏ cuộc đua Đèn Kéo Quân.`));
  await eliminateTunnel(ctx, room, forfeiterId, 'forfeit');
}
