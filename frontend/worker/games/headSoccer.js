import { AVATARS, DEFAULT_SETTINGS, EVENTS, GAME_TYPES, SOCCER_CONFIG, TEAM_LABELS } from '../../shared/protocol.js';
import {
  SKILL_IDS,
  TEAMS,
  createSoccerState,
  normalizePicks,
  packSoccer,
  setKeys,
  stepSoccer,
  switchTeam,
  usesBots,
} from '../../shared/soccerRules.js';
import { botKeys } from '../../shared/soccerBot.js';
import { validateSoccerInput } from '../validators.js';

const STEP_S = 1 / SOCCER_CONFIG.STEPS_PER_S;
const SAVE_CLOCK_S = 10; // A restarted server loses at most this much of the match

function seatOrder(room) {
  return Object.values(room.players)
    .sort((a, b) => (a.slotIndex ?? 0) - (b.slotIndex ?? 0))
    .map((p) => p.id);
}

const settingsOf = (room) => ({ ...DEFAULT_SETTINGS.head_soccer, ...(room.settings?.[GAME_TYPES.HEAD_SOCCER] || {}) });

// ── Teams and skills (rules screen) ─────────────────────────────

/** Settings with complete picks for exactly the people in the room. */
export function refreshSoccerPicks(room) {
  const settings = settingsOf(room);
  settings.picks = normalizePicks(seatOrder(room), settings.picks);
  room.settings = { ...room.settings, [GAME_TYPES.HEAD_SOCCER]: settings };
  return settings;
}

/** Returns true when the teams changed, so everybody has to confirm again. */
export function applySoccerPick(room, clientId, payload) {
  const settings = refreshSoccerPicks(room);
  if (payload?.switchTeam === true) {
    settings.picks = switchTeam(seatOrder(room), settings.picks, clientId);
    return true;
  }
  if (SKILL_IDS.includes(payload?.skill)) settings.picks[clientId].skill = payload.skill;
  return false;
}

/** People first, then computer players until both teams are complete. */
export function buildRoster(room, settings, rng = Math.random) {
  const ids = seatOrder(room);
  const picks = normalizePicks(ids, settings.picks);
  const roster = ids.map((id) => ({
    id,
    team: picks[id].team,
    skill: picks[id].skill,
    name: room.players[id].name,
    avatar: room.players[id].avatar?.id || AVATARS[0].id,
    bot: false,
  }));
  if (!usesBots(settings.bots, ids.length)) return roster;

  const taken = new Set(roster.map((r) => r.avatar));
  const faces = AVATARS.map((a) => a.id).filter((id) => !taken.has(id));
  for (let n = 1; roster.length < 4; n++) {
    const size = (team) => roster.filter((r) => r.team === team).length;
    roster.push({
      id: `bot${n}`,
      team: size('A') <= size('B') ? 'A' : 'B',
      skill: SKILL_IDS[Math.floor(rng() * SKILL_IDS.length)],
      name: `Máy ${n}`,
      avatar: faces.splice(Math.floor(rng() * faces.length), 1)[0],
      bot: true,
    });
  }
  return roster;
}

// ── Durable Object integration ──────────────────────────────────

function buildMatchPayload(gs, rt) {
  return {
    targetScore: gs.targetScore,
    matchS: gs.settings.matchS,
    scores: gs.scores,
    roster: gs.roster,
    quit: gs.quit,
    goals: gs.goals,
    phase: gs.phase,
    theme: gs.theme,
    state: rt ? packSoccer(rt.state) : null,
  };
}

export function buildSoccerClientSnapshot(ctx, room) {
  return room.gameState ? buildMatchPayload(room.gameState, ctx.soccerRuntime) : null;
}

export async function initHeadSoccer(ctx, room) {
  ctx.stopTankLoop();
  await ctx.clearAlarm();

  const settings = refreshSoccerPicks(room);
  const roster = buildRoster(room, settings);
  room.gameState = {
    targetScore: settings.targetScore,
    scores: { A: 0, B: 0 },
    clock: settings.matchS,
    golden: false,
    roster,
    teamMap: Object.fromEntries(roster.filter((r) => !r.bot).map((r) => [r.id, r.team])),
    quit: {},
    goals: {},
    theme: Math.floor(Math.random() * 3),
    phase: 'fighting',
    settings,
    lastWinnerId: null,
    lastWinnerTeam: null,
    lastWinnerName: '',
    lastReason: null,
    rematchRequests: {},
    lobbyRequests: {},
  };
  ctx.saveRoom(room);

  ctx.broadcast(EVENTS.GAME_STARTED, { gameType: GAME_TYPES.HEAD_SOCCER, targetScore: settings.targetScore });
  ctx.broadcast(
    EVENTS.SYSTEM_MSG,
    ctx.sysMsg(`Bắt đầu Bóng Đá Đầu To — ${settings.targetScore} bàn hoặc hết giờ thì phân thắng bại!`)
  );
  startSoccerMatch(ctx, room);
}

/** Also used to continue a match after the server lost its memory: the score is saved at every goal, the clock every few seconds. */
export function startSoccerMatch(ctx, room) {
  ctx.stopTankLoop();
  const gs = room.gameState;
  if (!gs || room.status !== 'playing') return;
  ctx.soccerRuntime = {
    state: createSoccerState(gs.roster, { scores: gs.scores, clock: gs.clock, golden: gs.golden }),
    lastAt: Date.now(),
    spare: 0,
    memos: {},
    auto: {},
  };
  ctx.broadcast(EVENTS.SOCCER_MATCH, buildMatchPayload(gs, ctx.soccerRuntime));
  // The room keeps a single realtime loop shared by every action game
  ctx.startTankLoop(() => runSoccerTick(ctx), SOCCER_CONFIG.TICK_MS);
}

function finishSoccerMatch(ctx, room, winnerTeam, reason) {
  const gs = room.gameState;
  if (!gs || room.status !== 'playing') return;
  ctx.stopTankLoop();
  ctx.soccerRuntime = null;
  room.status = 'finished';

  const winners = gs.roster.filter((r) => r.team === winnerTeam && !r.bot && !gs.quit[r.id] && room.players[r.id]);
  for (const w of winners) ctx.recordWin(room, w.id);
  gs.phase = 'game_over';
  gs.lastWinnerTeam = winnerTeam;
  gs.lastWinnerName = winners.map((w) => w.name).join(' & ') || (winnerTeam ? TEAM_LABELS[winnerTeam] : '');
  gs.lastReason = reason;
  gs.lastStats = { quit: gs.quit };
  ctx.saveRoom(room);

  ctx.broadcast(EVENTS.SOCCER_GAME_OVER, {
    winnerTeam,
    winnerName: gs.lastWinnerName,
    scores: gs.scores,
    teamMap: gs.teamMap,
    stats: gs.lastStats,
    reason,
    players: room.players,
  });
  ctx.broadcast(
    EVENTS.SYSTEM_MSG,
    ctx.sysMsg(
      winnerTeam
        ? `${gs.lastWinnerName} thắng trận bóng ${Math.max(gs.scores.A, gs.scores.B)}–${Math.min(gs.scores.A, gs.scores.B)}!`
        : `Trận bóng kết thúc hòa ${gs.scores.A}–${gs.scores.B}.`
    )
  );
}

function announceGoal(ctx, room, evt) {
  const gs = room.gameState;
  const { state } = ctx.soccerRuntime;
  gs.scores = { ...state.scores };
  gs.clock = state.clock;
  if (evt.by && !evt.own) gs.goals = { ...gs.goals, [evt.by]: (gs.goals[evt.by] || 0) + 1 };
  ctx.saveRoom(room);

  const nameOf = (id) => gs.roster.find((r) => r.id === id)?.name || '';
  ctx.broadcast(EVENTS.SOCCER_GOAL, { ...evt, scores: gs.scores, goals: gs.goals });
  const who = !evt.by
    ? `${TEAM_LABELS[evt.team]} ghi bàn`
    : evt.own
      ? `${nameOf(evt.by)} đá phản lưới nhà`
      : `${nameOf(evt.by)} ghi bàn${evt.assist ? ` (${nameOf(evt.assist)} kiến tạo)` : ''}`;
  ctx.broadcast(EVENTS.SYSTEM_MSG, ctx.sysMsg(`${who}! Tỉ số ${gs.scores.A}–${gs.scores.B}.`));
}

function runSoccerTick(ctx) {
  const room = ctx.loadRoom();
  const rt = ctx.soccerRuntime;
  if (!rt || room?.status !== 'playing' || room.selectedGame !== GAME_TYPES.HEAD_SOCCER) {
    ctx.stopTankLoop();
    return;
  }
  const gs = room.gameState;
  const { state } = rt;

  // The computer plays for empty seats, for people who gave up and for those who lost connection
  for (const p of Object.values(state.players)) {
    const auto = p.bot || Boolean(gs.quit[p.id]) || Boolean(room.disconnectedPlayers?.[p.id]);
    if (rt.auto[p.id] && !auto) p.held = 0;
    rt.auto[p.id] = auto;
  }

  const now = Date.now();
  rt.spare = Math.min(0.2, rt.spare + Math.max(0, now - rt.lastAt) / 1000);
  rt.lastAt = now;
  const events = [];
  while (rt.spare >= STEP_S && state.phase !== 'over') {
    rt.spare -= STEP_S;
    for (const p of Object.values(state.players)) {
      if (rt.auto[p.id]) setKeys(p, botKeys(state, p, (rt.memos[p.id] ??= {})));
    }
    for (const evt of stepSoccer(state, { targetScore: gs.targetScore })) events.push({ ...evt, tick: state.tick });
  }

  ctx.broadcast(EVENTS.SOCCER_STATE, { s: packSoccer(state), e: events });
  for (const evt of events) {
    if (evt.type === 'goal') announceGoal(ctx, room, evt);
    if (evt.type === 'golden') {
      gs.golden = true;
      gs.clock = state.clock;
      ctx.saveRoom(room);
    }
  }
  if (state.phase === 'play' && gs.clock - state.clock >= SAVE_CLOCK_S) {
    gs.clock = state.clock;
    ctx.saveRoom(room);
  }
  if (state.phase === 'over') {
    const { A, B } = state.scores;
    finishSoccerMatch(ctx, room, A === B ? null : A > B ? 'A' : 'B', 'win');
  }
}

export async function handleSoccerEvent(ctx, room, clientId, event, payload) {
  if (event !== EVENTS.SOCCER_INPUT) return false;
  const rt = ctx.soccerRuntime;
  if (!rt) {
    startSoccerMatch(ctx, room); // The Durable Object was evicted and lost the running match
    return true;
  }
  const v = validateSoccerInput(payload);
  const player = rt.state.players[clientId];
  if (v.ok && player && !room.gameState.quit[clientId]) setKeys(player, v.k);
  return true;
}

/** A player forfeited, left or timed out: the computer takes over unless the whole team is gone. */
export async function eliminateSoccerPlayer(ctx, room, removedId, reason = 'forfeit') {
  const gs = room.gameState;
  if (!gs || room.status !== 'playing' || gs.quit[removedId]) return;
  gs.quit = { ...gs.quit, [removedId]: true };
  const alive = TEAMS.filter((team) =>
    gs.roster.some((r) => r.team === team && !r.bot && !gs.quit[r.id] && room.players[r.id])
  );
  if (alive.length < 2) {
    finishSoccerMatch(ctx, room, alive[0] || null, reason);
    return;
  }
  ctx.saveRoom(room);
  ctx.broadcast(EVENTS.SOCCER_QUIT, { quit: gs.quit });
}

export async function forfeitHeadSoccer(ctx, room, forfeiterId) {
  if (room.gameState?.quit?.[forfeiterId]) return;
  const name = room.players[forfeiterId]?.name || 'Người chơi';
  ctx.broadcast(EVENTS.SYSTEM_MSG, ctx.sysMsg(`${name} đã đầu hàng trận bóng.`));
  await eliminateSoccerPlayer(ctx, room, forfeiterId, 'forfeit');
}
