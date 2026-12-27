import { AVATARS, DEFAULT_SETTINGS, EVENTS, GAME_TYPES, ICE_CONFIG, PLAYER_COLORS, TEAM_LABELS } from '../../shared/protocol.js';
import { runBots } from '../../shared/iceBot.js';
import { createIceWorld, leaders, packIce, removePlayer, stageInfo, stepIce, useIce } from '../../shared/iceWorld.js';
import { TEAMS, balanceTeams } from '../../shared/teams.js';
import { validateBombInput, validateIceUse } from '../validators.js';

// Playing alone on a device uses this file too, with a clock that can be paused
const timeOf = (ctx) => ctx.now?.() ?? Date.now();

function seatOrder(room) {
  return Object.values(room.players)
    .sort((a, b) => (a.slotIndex ?? 0) - (b.slotIndex ?? 0))
    .map((p) => p.id);
}

/** People first; a hunt gets computer players until both teams have two (three people always need one). */
export function buildIceRoster(room, settings, rng = Math.random) {
  const ids = seatOrder(room);
  const hunt = settings.mode === 'hunt';
  const teams = hunt ? balanceTeams(ids, room.teams) : {};
  const roster = ids.map((id) => ({
    id,
    team: teams[id] || null,
    color: PLAYER_COLORS[(room.players[id].slotIndex ?? 0) % PLAYER_COLORS.length],
    name: room.players[id].name,
    avatar: room.players[id].avatar?.id || AVATARS[0].id,
    bot: false,
  }));
  if (!hunt || (settings.bots !== 'on' && ids.length !== 3)) return roster;
  const faces = AVATARS.map((a) => a.id).filter((id) => !roster.some((r) => r.avatar === id));
  const colors = PLAYER_COLORS.filter((color) => !roster.some((r) => r.color === color));
  for (let n = 1; roster.length < 4; n++) {
    const size = (team) => roster.filter((r) => r.team === team).length;
    roster.push({
      id: `bot${n}`,
      team: size('A') <= size('B') ? 'A' : 'B',
      color: colors.shift(),
      name: `Máy ${n}`,
      avatar: faces.splice(Math.floor(rng() * faces.length), 1)[0],
      bot: true,
    });
  }
  return roster;
}

export const stageCount = ({ mode, levels, turns }) => (mode === 'coop' ? levels : mode === 'hunt' ? turns : ICE_CONFIG.FFA_STAGES);

const otherTeam = (team) => (team === 'A' ? 'B' : 'A');
const collectTeamOf = (gs) => (gs.settings.mode !== 'hunt' ? null : gs.stage % 2 === 0 ? gs.firstTeam : otherTeam(gs.firstTeam));
const stillIn = (gs, room) => gs.roster.filter((r) => !gs.quit[r.id] && (r.bot || room.players[r.id]));

// ── Durable Object integration ──────────────────────────────────

function buildStagePayload(ctx, gs, world) {
  const { mode } = gs.settings;
  // During the break gs.stage is already the next one, but everybody still looks at the one that just ended
  const stage = gs.phase === 'stage_end' ? gs.stageEnd.stage : gs.stage;
  const info = stageInfo(mode, stage, gs.first);
  return {
    mode,
    stage,
    stages: stageCount(gs.settings),
    round: gs.round,
    hearts: gs.hearts,
    maxHearts: gs.settings.hearts,
    collectTeam: collectTeamOf({ ...gs, stage }),
    name: info.name,
    field: info.field,
    theme: info.theme,
    waves: world ? world.waves : [],
    scores: gs.scores,
    roster: gs.roster,
    quit: gs.quit,
    phase: gs.phase,
    fightAt: world ? world.fightAt : 0,
    world: world ? packIce(world, timeOf(ctx), true) : null,
    stageEnd: gs.phase === 'stage_end' ? gs.stageEnd : null,
  };
}

export function buildIceClientSnapshot(ctx, room) {
  return room.gameState ? buildStagePayload(ctx, room.gameState, ctx.iceRuntime?.world) : null;
}

export async function initIceCream(ctx, room) {
  ctx.stopTankLoop();
  await ctx.clearAlarm();

  const settings = { ...DEFAULT_SETTINGS.ice_cream, ...(room.settings?.[GAME_TYPES.ICE_CREAM] || {}) };
  const roster = buildIceRoster(room, settings);
  const hunt = settings.mode === 'hunt';
  room.gameState = {
    settings,
    roster,
    teamMap: hunt ? Object.fromEntries(roster.filter((r) => !r.bot).map((r) => [r.id, r.team])) : null,
    stage: settings.from || 0, // Only playing alone can start at a later level
    round: 1, // Counts replays of a level too
    first: Math.floor(Math.random() * 6),
    firstTeam: Math.random() < 0.5 ? 'A' : 'B',
    hearts: settings.hearts,
    scores: hunt ? { A: 0, B: 0 } : Object.fromEntries(roster.map((r) => [r.id, 0])),
    catches: { A: 0, B: 0 },
    quit: {},
    phase: 'fighting',
    stageEnd: null,
    lastWinnerId: null,
    lastWinnerTeam: null,
    lastWinnerName: '',
    lastReason: null,
  };
  ctx.saveRoom(room);

  ctx.broadcast(EVENTS.GAME_STARTED, { gameType: GAME_TYPES.ICE_CREAM });
  const title = { coop: 'Vượt Ải', hunt: 'Hái & Bắt', ffa: 'Tranh Trái Cây' }[settings.mode];
  ctx.broadcast(EVENTS.SYSTEM_MSG, ctx.sysMsg(`Bắt đầu Kem Băng — ${title}!`));
  startIceStage(ctx, room);
}

/** Also replays the stage when the server lost its memory: everything it needs is in gameState. */
export function startIceStage(ctx, room) {
  ctx.stopTankLoop();
  const gs = room.gameState;
  if (!gs || room.status !== 'playing') return;
  const { mode } = gs.settings;
  const last = gs.stage === stageCount(gs.settings) - 1;
  const collectTeam = collectTeamOf(gs);
  const world = createIceWorld({
    mode,
    stage: gs.stage,
    first: gs.first,
    roster: mode === 'hunt' ? gs.roster : stillIn(gs, room),
    collectTeam,
    scores: mode === 'hunt' ? {} : gs.scores,
    last,
    now: timeOf(ctx),
    stopAt: mode === 'hunt' && last ? gs.scores[otherTeam(collectTeam)] - gs.scores[collectTeam] : null,
  });
  ctx.iceRuntime = { world, memos: {}, auto: {}, queue: [] };
  gs.phase = 'fighting';
  gs.stageEnd = null;
  ctx.saveRoom(room);
  ctx.broadcast(EVENTS.ICE_STAGE_STARTED, buildStagePayload(ctx, gs, world));
  // The room keeps a single realtime loop shared by every action game
  ctx.startTankLoop(() => runIceTick(ctx), ICE_CONFIG.TICK_MS);
}

/** winners: ids of the people who won. Co-op has a result but no winner of the evening. */
function finishIceMatch(ctx, room, { winnerId = null, winnerTeam = null, won = null, reason = 'win' }) {
  const gs = room.gameState;
  if (!gs || room.status !== 'playing') return;
  ctx.stopTankLoop();
  ctx.iceRuntime = null;
  room.status = 'finished';

  const { mode } = gs.settings;
  const winners = winnerTeam
    ? stillIn(gs, room).filter((r) => r.team === winnerTeam && !r.bot)
    : gs.roster.filter((r) => r.id === winnerId);
  if (mode !== 'coop') for (const w of winners) ctx.recordWin(room, w.id);
  gs.phase = 'game_over';
  gs.lastWinnerId = winnerId;
  gs.lastWinnerTeam = winnerTeam;
  gs.lastWinnerName = winners.map((w) => w.name).join(' & ') || (winnerTeam ? TEAM_LABELS[winnerTeam] : '');
  gs.lastReason = reason;
  gs.lastStats = { mode, won, stage: gs.stage + 1, stages: stageCount(gs.settings), quit: gs.quit, catches: gs.catches };
  ctx.saveRoom(room);

  ctx.broadcast(EVENTS.ICE_GAME_OVER, {
    winnerId,
    winnerTeam,
    winnerName: gs.lastWinnerName,
    scores: gs.scores,
    teamMap: gs.teamMap,
    stats: gs.lastStats,
    reason,
    players: room.players,
  });
  const text =
    mode === 'coop'
      ? won
        ? `Cả nhóm đã qua hết ${stageCount(gs.settings)} ải Kem Băng!`
        : `Kem tan hết ở ải ${gs.stage + 1}.`
      : gs.lastWinnerName
        ? `${gs.lastWinnerName} thắng trận Kem Băng!`
        : 'Trận Kem Băng kết thúc hòa.';
  ctx.broadcast(EVENTS.SYSTEM_MSG, ctx.sysMsg(text));
}

/** The hunt goes to more fruit, then to more catches. */
export function huntWinner(gs) {
  const { scores, catches } = gs;
  if (scores.A !== scores.B) return scores.A > scores.B ? 'A' : 'B';
  if (catches.A !== catches.B) return catches.A > catches.B ? 'A' : 'B';
  return null;
}

async function concludeIceStage(ctx, room, world) {
  ctx.stopTankLoop();
  const gs = room.gameState;
  if (!gs || room.status !== 'playing' || gs.phase !== 'fighting') return;
  const { mode } = gs.settings;
  const last = gs.stage === stageCount(gs.settings) - 1;
  const collectTeam = collectTeamOf(gs);

  if (mode === 'hunt') {
    gs.scores = { ...gs.scores, [collectTeam]: gs.scores[collectTeam] + world.points };
    const hunters = otherTeam(collectTeam);
    gs.catches = { ...gs.catches, [hunters]: gs.catches[hunters] + world.catches };
  } else if (mode === 'ffa' || world.done === 'clear') {
    gs.scores = { ...gs.scores, ...world.scores }; // A failed level is played again, so its fruit does not count
  }

  const failed = mode === 'coop' && world.done !== 'clear';
  if (failed) gs.hearts -= 1;
  if (failed && gs.hearts <= 0) {
    finishIceMatch(ctx, room, { won: false, reason: world.done });
    return;
  }
  // The team that collects last is already ahead: nothing left to play for
  const settled =
    mode === 'hunt' && gs.stage === stageCount(gs.settings) - 2 && gs.scores[otherTeam(collectTeam)] > gs.scores[collectTeam];
  if ((last && !failed) || settled) {
    if (mode === 'coop') finishIceMatch(ctx, room, { won: true });
    else if (mode === 'hunt') finishIceMatch(ctx, room, { winnerTeam: huntWinner(gs) });
    else {
      const top = leaders(gs.scores, stillIn(gs, room).map((r) => r.id));
      finishIceMatch(ctx, room, { winnerId: top.length === 1 ? top[0] : null });
    }
    return;
  }

  gs.phase = 'stage_end';
  gs.stageEnd = { stage: gs.stage, result: world.done, points: world.points, catches: world.catches, team: collectTeam };
  if (!failed) gs.stage += 1;
  gs.round += 1;
  ctx.iceRuntime = null;
  ctx.saveRoom(room);
  ctx.broadcast(EVENTS.ICE_STAGE_END, { ...gs.stageEnd, scores: gs.scores, hearts: gs.hearts, nextStage: gs.stage });
  await ctx.scheduleAlarm(ICE_CONFIG.STAGE_PAUSE_MS, { type: 'ice_next_stage' });
}

async function runIceTick(ctx) {
  const room = ctx.loadRoom();
  const rt = ctx.iceRuntime;
  if (!rt || room?.status !== 'playing' || room.selectedGame !== GAME_TYPES.ICE_CREAM || room.gameState?.phase !== 'fighting') {
    ctx.stopTankLoop();
    return;
  }
  const gs = room.gameState;
  const { world } = rt;
  const now = timeOf(ctx);

  // In a hunt the computer plays for empty seats, for people who gave up and for those who lost connection.
  // Elsewhere somebody without connection simply stands still.
  const bots = [];
  for (const r of gs.roster) {
    const p = world.players[r.id];
    if (!p) continue;
    const away = Boolean(gs.quit[r.id] || room.disconnectedPlayers?.[r.id]);
    const auto = gs.settings.mode === 'hunt' && (r.bot || away);
    if (auto) bots.push(r.id);
    else if (away || rt.auto[r.id]) Object.assign(p, { d: 0, d2: 0 });
    rt.auto[r.id] = auto;
  }

  const dtSec = Math.min(0.1, Math.max(0.001, (now - world.lastTickAt) / 1000));
  world.lastTickAt = now;
  const events = [...rt.queue.splice(0), ...runBots(world, bots, rt.memos, now), ...stepIce(world, now, dtSec)];
  ctx.broadcast(EVENTS.ICE_STATE, events.length > 0 ? { ...packIce(world, now), e: events } : packIce(world, now));
  if (world.done) await concludeIceStage(ctx, room, world);
}

export async function handleIceEvent(ctx, room, clientId, event, payload) {
  if (event !== EVENTS.ICE_INPUT && event !== EVENTS.ICE_USE) return false;
  if (room.status !== 'playing' || room.gameState?.phase !== 'fighting') return true;
  const rt = ctx.iceRuntime;
  if (!rt) {
    startIceStage(ctx, room); // The Durable Object was evicted and lost the running stage
    return true;
  }
  const player = rt.world.players[clientId];
  if (!player || room.gameState.quit[clientId]) return true;

  if (event === EVENTS.ICE_INPUT) {
    const v = validateBombInput(payload);
    if (v.ok) Object.assign(player, { d: v.d, d2: v.d2, seq: v.seq });
    return true;
  }
  const v = validateIceUse(payload);
  if (!v.ok) return true;
  player.seq = v.seq;
  const evt = useIce(rt.world, clientId, timeOf(ctx), v);
  if (evt) rt.queue.push(evt);
  return true;
}

export async function handleIceAlarm(ctx, room, meta) {
  if (meta.type !== 'ice_next_stage') return false;
  startIceStage(ctx, room);
  return true;
}

/** A player forfeited, left or timed out. */
export async function eliminateIcePlayer(ctx, room, removedId, reason = 'forfeit') {
  const gs = room.gameState;
  if (!gs || room.status !== 'playing' || gs.quit[removedId]) return;
  gs.quit = { ...gs.quit, [removedId]: true };
  const people = stillIn(gs, room).filter((r) => !r.bot);
  const { mode } = gs.settings;

  let over = null;
  if (mode === 'hunt') {
    const alive = TEAMS.filter((team) => people.some((r) => r.team === team));
    if (alive.length < 2) over = { winnerTeam: alive[0] || null, reason };
  } else if (mode === 'ffa' && people.length < 2) {
    over = { winnerId: people[0]?.id || null, reason };
  } else if (people.length === 0) {
    over = { won: false, reason };
  }
  if (over) {
    await ctx.clearAlarm();
    finishIceMatch(ctx, room, over);
    return;
  }
  if (mode !== 'hunt' && ctx.iceRuntime) removePlayer(ctx.iceRuntime.world, removedId);
  ctx.saveRoom(room);
  ctx.broadcast(EVENTS.ICE_QUIT, { quit: gs.quit });
}

export async function forfeitIceCream(ctx, room, forfeiterId) {
  if (room.gameState?.quit?.[forfeiterId]) return;
  const name = room.players[forfeiterId]?.name || 'Người chơi';
  ctx.broadcast(EVENTS.SYSTEM_MSG, ctx.sysMsg(`${name} đã bỏ cuộc trận Kem Băng.`));
  await eliminateIcePlayer(ctx, room, forfeiterId, 'forfeit');
}
