import {
  CROWD,
  DEFAULT_SETTINGS,
  EVENTS,
  GAME_TYPES,
  PLAYER_COLORS,
  SUMO_CONFIG,
  TEAM_COLORS,
  TEAM_LABELS,
} from '../../shared/protocol.js';
import { alternateTeams, balanceTeams, teamCountOf } from '../../shared/teams.js';
import { makeSumoBots } from '../../shared/sumoBot.js';
import { braceSumo, createSumoRuntime, crowdGains, dashSumo, pickRules, roundView, stepSumoRuntime, throwSnow, tickView } from '../../shared/sumoRound.js';
import { validateSumoDash, validateSumoInput, validateSumoThrow } from '../validators.js';

export { buildDropPlan, createSumoRuntime, crowdGains, stepSumoRuntime } from '../../shared/sumoRound.js';

// Absorbs network jitter between two dashes that were a full cooldown apart on the client
const DASH_LENIENCY_S = 0.1;

const nowOf = (ctx) => (ctx.now ? ctx.now() : Date.now());

function getOrderedPlayerIds(room) {
  return Object.values(room.players || {})
    .sort((a, b) => (a.slotIndex ?? 0) - (b.slotIndex ?? 0))
    .map((p) => p.id);
}

/** People first, then the computer players of this match. */
const rosterOf = (room) => [...getOrderedPlayerIds(room), ...Object.keys(room.gameState?.bots || {})];
const personOf = (room, id) => room.players[id] || room.gameState?.bots?.[id] || null;

// ── Durable Object Integration ──────────────────────────────────

function buildRoundPayload(gs, rt) {
  return {
    round: gs.round,
    targetScore: gs.targetScore,
    style: gs.style || 'classic',
    teamMap: gs.teamMap || null,
    kos: gs.kos || {},
    scores: gs.scores,
    eliminated: gs.eliminated || {},
    bots: gs.bots || {},
    ...(rt ? roundView(rt) : { players: {}, tiles: '', fightAt: 0, rules: gs.rules || null }),
  };
}

export function buildSumoClientSnapshot(ctx, room) {
  const gs = room.gameState;
  if (!gs) return null;
  return { ...buildRoundPayload(gs, ctx.sumoRuntime), phase: gs.phase || 'fighting' };
}

export async function initSumoArena(ctx, room) {
  ctx.stopTankLoop();
  await ctx.clearAlarm();

  const settings = {
    ...DEFAULT_SETTINGS.sumo_arena,
    ...(room.settings?.[GAME_TYPES.SUMO_ARENA] || {}),
  };
  const people = getOrderedPlayerIds(room);
  // Teams and the way to score depend on the people alone: that is what they saw while choosing
  const teamCount = teamCountOf(GAME_TYPES.SUMO_ARENA, settings, people.length);
  const extra = settings.play === 'classic' ? 0 : Math.max(0, Math.min(settings.bots, SUMO_CONFIG.MAX_TOTAL) - people.length);
  const used = new Set(people.map((id) => room.players[id].slotIndex ?? 0));
  const seats = PLAYER_COLORS.map((_, i) => i).filter((i) => !used.has(i));
  const bots = Object.fromEntries(
    makeSumoBots(extra, people.map((id) => room.players[id].avatar?.id)).map((bot, i) => [bot.id, { ...bot, slotIndex: seats[i] }])
  );
  const playerIds = [...people, ...Object.keys(bots)];
  const teamMap = teamCount ? balanceTeams(playerIds, room.teams, teamCount) : null;
  // 'classic': the last one gets a point. 'crowd': points by place and for everybody thrown off. 'teams': the last team gets a point
  const style = teamMap ? 'teams' : people.length >= CROWD && settings.crowdScore !== -1 ? 'crowd' : 'classic';
  const targetScore = style === 'crowd' ? settings.crowdScore : settings.targetScore;
  room.gameState = {
    round: 1,
    style,
    teamMap,
    targetScore,
    kos: {},
    lastKo: {}, // { [who was thrown off]: by whom }, for revenge
    scores: Object.fromEntries((teamMap ? [...new Set(Object.values(teamMap))].sort() : playerIds).map((id) => [id, 0])),
    eliminated: {},
    phase: 'fighting',
    settings,
    bots,
    rules: null,
    lastWinnerId: null,
    lastWinnerName: '',
    lastReason: null,
  };
  ctx.saveRoom(room);

  ctx.broadcast(EVENTS.GAME_STARTED, {
    gameType: GAME_TYPES.SUMO_ARENA,
    targetScore,
    scores: room.gameState.scores,
    settings,
  });
  ctx.broadcast(
    EVENTS.SYSTEM_MSG,
    ctx.sysMsg(`Bắt đầu Sumo Rớt Đài (${people.length} người${extra ? ` và ${extra} máy` : ''}) — ${targetScore ? `đạt ${targetScore} điểm để thắng!` : `${SUMO_CONFIG.CROWD_ROUNDS} round, ai nhiều điểm nhất thắng!`}`)
  );

  startSumoRound(ctx, room);
}

export function startSumoRound(ctx, room) {
  ctx.stopTankLoop();
  const gs = room.gameState;
  if (!gs || room.status !== 'playing') return;

  const activeIds = rosterOf(room).filter((id) => !gs.eliminated?.[id]);
  const teams = gs.teamMap || null;
  const colors = Object.fromEntries(
    activeIds.map((id) => [id, teams ? TEAM_COLORS[teams[id]] : PLAYER_COLORS[(personOf(room, id).slotIndex ?? 0) % PLAYER_COLORS.length]])
  );
  // A round that has to be played again (the server lost its memory) keeps its arena
  if (gs.rules?.round !== gs.round) gs.rules = { ...pickRules(gs.settings || {}, gs.round, gs.rules || {}), round: gs.round };
  ctx.sumoRuntime = createSumoRuntime(alternateTeams(activeIds, teams), {
    round: gs.round,
    now: nowOf(ctx),
    colors,
    teams,
    spare: !gs.settings?.friendlyFire,
    rules: gs.rules,
    bots: Object.fromEntries(activeIds.filter((id) => gs.bots?.[id]).map((id) => [id, gs.bots[id]])),
  });
  gs.phase = 'fighting';
  ctx.saveRoom(room);

  ctx.broadcast(EVENTS.SUMO_ROUND_STARTED, buildRoundPayload(gs, ctx.sumoRuntime));
  // The room keeps a single realtime loop shared by every action game
  ctx.startTankLoop(() => runSumoTick(ctx), SUMO_CONFIG.TICK_MS);
}

/** Whoever leads alone once the goal is reached, or null while the match goes on. */
export function crowdWinner(gs) {
  const ranked = Object.keys(gs.scores)
    .filter((id) => !gs.eliminated?.[id])
    .sort((a, b) => gs.scores[b] - gs.scores[a]);
  const best = gs.scores[ranked[0]] || 0;
  const reached = gs.targetScore ? best >= gs.targetScore : gs.round >= SUMO_CONFIG.CROWD_ROUNDS;
  return reached && best > (gs.scores[ranked[1]] || 0) ? ranked[0] : null; // Level at the top: one more round
}

/** winner: { id } or { team } */
function finishSumoMatch(ctx, room, { id: winnerId = null, team: winnerTeam = null }, reason) {
  ctx.stopTankLoop();
  ctx.sumoRuntime = null;
  room.status = 'finished';

  const gs = room.gameState;
  const winnerName = winnerTeam ? TEAM_LABELS[winnerTeam] : personOf(room, winnerId)?.name || '';
  const winners = winnerTeam ? getOrderedPlayerIds(room).filter((id) => gs.teamMap[id] === winnerTeam && !gs.eliminated?.[id]) : room.players[winnerId] ? [winnerId] : [];
  for (const id of winners) ctx.recordWin(room, id);
  gs.phase = 'game_over';
  gs.lastWinnerId = winnerId;
  gs.lastWinnerTeam = winnerTeam;
  gs.lastWinnerName = winnerName;
  gs.lastReason = reason;
  const [best] = rosterOf(room)
    .map((id) => ({ name: personOf(room, id).name, kos: gs.kos?.[id] || 0 }))
    .sort((a, b) => b.kos - a.kos);
  gs.lastStats = { style: gs.style, kos: gs.kos || {}, quit: gs.eliminated || {}, best: best?.kos > 0 ? best : null };
  ctx.saveRoom(room);

  ctx.broadcast(EVENTS.SUMO_GAME_OVER, {
    winnerId,
    winnerTeam,
    winnerName,
    teamMap: gs.teamMap || null,
    stats: gs.lastStats,
    scores: gs.scores,
    reason,
    players: room.players,
  });
  ctx.broadcast(
    EVENTS.SYSTEM_MSG,
    ctx.sysMsg(winnerName ? `${winnerName} đã vô địch Sumo Rớt Đài!` : 'Trận Sumo Rớt Đài kết thúc hòa.')
  );
}

async function concludeSumoRound(ctx, room, { winnerId, winnerTeam }) {
  const rt = ctx.sumoRuntime;
  ctx.stopTankLoop();
  const gs = room.gameState;
  if (!gs || room.status !== 'playing' || gs.phase !== 'fighting') return;

  gs.phase = 'round_end';
  const winnerName = winnerTeam ? TEAM_LABELS[winnerTeam] : winnerId ? personOf(room, winnerId)?.name || '' : '';
  const crowd = gs.style === 'crowd';
  let gains = null;
  if (crowd) {
    gains = crowdGains(rt);
    for (const [id, { points }] of Object.entries(gains)) if (!gs.eliminated?.[id]) gs.scores[id] = (gs.scores[id] || 0) + points;
    const champion = crowdWinner(gs);
    if (champion) {
      finishSumoMatch(ctx, room, { id: champion }, 'win');
      return;
    }
  } else if (winnerId || winnerTeam) {
    const side = winnerTeam || winnerId;
    gs.scores[side] = (gs.scores[side] || 0) + 1;
    if (gs.scores[side] >= gs.targetScore) {
      finishSumoMatch(ctx, room, { id: winnerId, team: winnerTeam }, 'win');
      return;
    }
  }

  ctx.broadcast(EVENTS.SUMO_ROUND_END, {
    round: gs.round,
    winnerId,
    winnerTeam,
    winnerName,
    teamMap: gs.teamMap || null,
    gains,
    kos: gs.kos,
    scores: gs.scores,
  });
  if (!crowd) {
    ctx.broadcast(
      EVENTS.SYSTEM_MSG,
      ctx.sysMsg(winnerName ? `Round ${gs.round}: ${winnerName} ghi +1 điểm!` : `Round ${gs.round}: Hòa! Không ai ghi điểm.`)
    );
  }

  gs.round += 1;
  ctx.saveRoom(room);
  await ctx.scheduleAlarm(crowd ? SUMO_CONFIG.CROWD_PAUSE_MS : SUMO_CONFIG.ROUND_PAUSE_MS, { type: 'sumo_next_round' });
}

function runSumoTick(ctx) {
  const room = ctx.loadRoom();
  const rt = ctx.sumoRuntime;
  if (
    !rt ||
    room?.status !== 'playing' ||
    room.selectedGame !== GAME_TYPES.SUMO_ARENA ||
    room.gameState?.phase !== 'fighting'
  ) {
    ctx.stopTankLoop();
    return;
  }

  // Someone who lost connection stops steering instead of running off with their last input
  for (const id of Object.keys(room.disconnectedPlayers || {})) {
    if (rt.players[id]) Object.assign(rt.players[id], { mx: 0, my: 0, ch: false });
  }

  const now = nowOf(ctx);
  const dtSec = Math.min(0.1, Math.max(0.001, (now - rt.lastTickAt) / 1000));
  rt.lastTickAt = now;
  const { events, roundDone, winnerId, winnerTeam } = stepSumoRuntime(rt, now, dtSec);

  for (const evt of events) {
    if (evt.type === 'fall' && evt.by) noteKo(room.gameState, evt);
    ctx.broadcast(EVENTS.SUMO_EVENT, evt);
  }
  ctx.broadcast(EVENTS.SUMO_STATE, tickView(rt, now));

  if (roundDone) void concludeSumoRound(ctx, room, { winnerId, winnerTeam });
}

/** Who threw whom off, over the whole match. */
function noteKo(gs, evt) {
  if (gs.teamMap && gs.teamMap[evt.by] === gs.teamMap[evt.playerId]) return;
  gs.kos = { ...gs.kos, [evt.by]: (gs.kos?.[evt.by] || 0) + 1 };
  if (gs.style !== 'classic' && gs.lastKo?.[evt.by] === evt.playerId) evt.revenge = true;
  gs.lastKo = { ...gs.lastKo, [evt.playerId]: evt.by };
}

export async function handleSumoEvent(ctx, room, clientId, event, payload) {
  if (![EVENTS.SUMO_INPUT, EVENTS.SUMO_DASH, EVENTS.SUMO_BRACE, EVENTS.SUMO_THROW].includes(event)) return false;
  if (room.status !== 'playing' || room.gameState?.phase !== 'fighting') return true;

  const rt = ctx.sumoRuntime;
  if (!rt) {
    // The Durable Object was evicted mid-round and lost its in-memory runtime: replay this round
    startSumoRound(ctx, room);
    return true;
  }
  const player = rt.players[clientId];
  if (!player) return true;
  const now = nowOf(ctx);

  if (event === EVENTS.SUMO_THROW) {
    const v = validateSumoThrow(payload);
    if (v.ok) throwSnow(rt, clientId, v.x, v.y, now);
    return true;
  }
  // While waiting to come back the steering is kept, so a held key works at once
  if (event === EVENTS.SUMO_INPUT) {
    const v = validateSumoInput(payload);
    if (!v.ok || player.out) return true;
    Object.assign(player, { mx: v.mx, my: v.my, seq: v.seq });
    if (rt.rules.skills) player.ch = v.ch;
    return true;
  }

  const v = validateSumoDash(payload);
  if (!v.ok || !player.alive) return true;
  player.seq = v.seq;
  if (event === EVENTS.SUMO_BRACE) braceSumo(rt, clientId, { now, lenient: DASH_LENIENCY_S });
  else {
    dashSumo(rt, clientId, v.dx, v.dy, { k: v.k, now, lenient: DASH_LENIENCY_S });
    player.ch = false;
  }
  return true;
}

export async function handleSumoAlarm(ctx, room, meta) {
  if (meta.type !== 'sumo_next_round') return false;
  startSumoRound(ctx, room);
  return true;
}

/** A player forfeited, left or timed out: the others keep playing unless only one remains. */
export async function eliminateSumoPlayer(ctx, room, removedId, reason = 'forfeit') {
  const gs = room.gameState;
  if (!gs || room.status !== 'playing') return;
  gs.eliminated = { ...(gs.eliminated || {}), [removedId]: true };

  const rt = ctx.sumoRuntime;
  const gone = rt?.players[removedId];
  if (gone) {
    gone.out = true; // Neither snowballs nor a way back
    if (gone.crown) Object.assign(rt.crown, { by: null, safeUntil: 0 });
    gone.crown = 0;
    if (gone.alive) {
      gone.alive = false; // Not among the falls: nobody gets points for giving up
      ctx.broadcast(EVENTS.SUMO_EVENT, { type: 'fall', playerId: removedId, by: null });
    }
  }

  // The last person has won, whatever the computer players are doing; with nobody left it is over too
  const people = Object.keys(room.players).filter((id) => !gs.eliminated[id]);
  // So has a side when the last person of the other one leaves. People who play together against computers go on
  const emptied = gs.teamMap && !people.some((id) => gs.teamMap[id] === gs.teamMap[removedId]);
  const remaining = people.length > 1 && !emptied ? [...people, ...Object.keys(gs.bots || {})] : people;
  const sides = gs.teamMap ? [...new Set(remaining.map((id) => gs.teamMap[id]))] : remaining;
  if (sides.length <= 1) {
    await ctx.clearAlarm();
    finishSumoMatch(ctx, room, gs.teamMap ? { team: sides[0] || null } : { id: sides[0] || null }, reason);
    return;
  }
  ctx.saveRoom(room); // The running tick notices if this left a single survivor in the round
}

export async function forfeitSumoArena(ctx, room, forfeiterId) {
  if (room.gameState?.eliminated?.[forfeiterId]) return;
  const name = room.players[forfeiterId]?.name || 'Người chơi';
  ctx.broadcast(EVENTS.SYSTEM_MSG, ctx.sysMsg(`${name} đã đầu hàng trận Sumo Rớt Đài.`));
  await eliminateSumoPlayer(ctx, room, forfeiterId, 'forfeit');
}
