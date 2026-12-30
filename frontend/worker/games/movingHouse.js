// "Chuyển Nhà Náo Loạn" in a room: one house after another, everybody together. The rules are in shared/movingWorld.js.
import { AVATARS, DEFAULT_SETTINGS, EVENTS, GAME_TYPES, PLAYER_COLORS } from '../../shared/protocol.js';
import { HOUSES } from '../../shared/movingHouses.js';
import { MOVING, createMovingWorld, houseSeconds, letGo, packMoving, removeMover, setHeave, slap, starsOf, stepMoving, takeThing, throwThing } from '../../shared/movingWorld.js';
import { validateMovingAct, validateMovingInput } from '../validators.js';

const TYPE = GAME_TYPES.MOVING_HOUSE;

// Playing alone on a device uses this file too, with a clock that can be paused
const timeOf = (ctx) => ctx.now?.() ?? Date.now();

export const stageCount = (settings) => Math.max(1, Math.min(settings.houses, HOUSES.length - settings.start));

const stillIn = (gs, room) => gs.roster.filter((r) => !gs.quit[r.id] && room.players[r.id]).map((r) => r.id);

function buildStagePayload(gs, world) {
  // During the break gs.stage is already the next one, but everybody still looks at the house that is done
  const stage = gs.phase === 'stage_end' ? gs.stageEnd.stage : gs.stage;
  return {
    house: gs.settings.start + stage,
    stage,
    stages: stageCount(gs.settings),
    round: gs.round,
    tries: gs.tries,
    maxTries: gs.maxTries,
    stars: gs.stars,
    scores: gs.scores,
    roster: gs.roster,
    quit: gs.quit,
    phase: gs.phase,
    fightAt: world ? world.fightAt : 0,
    world: world ? packMoving(world, true) : null,
    stageEnd: gs.phase === 'stage_end' ? gs.stageEnd : null,
  };
}

export function buildMovingClientSnapshot(ctx, room) {
  return room.gameState ? buildStagePayload(room.gameState, ctx.movingRuntime?.world) : null;
}

export async function initMovingHouse(ctx, room) {
  ctx.stopTankLoop();
  await ctx.clearAlarm();
  const settings = { ...DEFAULT_SETTINGS[TYPE], ...(room.settings?.[TYPE] || {}) };
  const roster = Object.values(room.players)
    .sort((a, b) => (a.slotIndex ?? 0) - (b.slotIndex ?? 0))
    .map((p) => ({
      id: p.id,
      name: p.name,
      avatar: p.avatar?.id || AVATARS[0].id,
      color: PLAYER_COLORS[(p.slotIndex ?? 0) % PLAYER_COLORS.length],
    }));
  const tries = settings.tries || MOVING.TRIES; // Only playing alone brings its own number
  room.gameState = {
    settings,
    roster,
    stage: 0,
    round: 1, // Counts repeated houses too
    tries,
    maxTries: tries,
    stars: [], // One entry per finished house
    broken: 0,
    goals: 0, // Secret goals reached in the finished houses
    scores: Object.fromEntries(roster.map((r) => [r.id, 0])), // Things brought to the truck
    quit: {},
    phase: 'fighting',
    stageEnd: null,
    lastWinnerId: null,
    lastWinnerName: '',
    lastReason: null,
  };
  ctx.saveRoom(room);
  ctx.broadcast(EVENTS.GAME_STARTED, { gameType: TYPE });
  ctx.broadcast(EVENTS.SYSTEM_MSG, ctx.sysMsg('Bắt đầu Chuyển Nhà Náo Loạn!'));
  startMovingStage(ctx, room);
}

/** Also starts the house again when the server lost its memory: everything it needs is in gameState. */
export function startMovingStage(ctx, room) {
  ctx.stopTankLoop();
  const gs = room.gameState;
  if (!gs || room.status !== 'playing') return;
  const ids = stillIn(gs, room);
  const house = gs.settings.start + gs.stage;
  const world = createMovingWorld({ house, ids, seconds: houseSeconds(HOUSES[house], ids.length, gs.settings.pace), fightAt: timeOf(ctx) + MOVING.READY_MS });
  ctx.movingRuntime = { world, lastTickAt: timeOf(ctx) };
  gs.phase = 'fighting';
  gs.stageEnd = null;
  ctx.saveRoom(room);
  ctx.broadcast(EVENTS.MOVING_STAGE_STARTED, buildStagePayload(gs, world));
  ctx.startTankLoop(() => runMovingTick(ctx), MOVING.TICK_MS);
}

const withHouse = (scores, world) => Object.fromEntries(Object.entries(scores).map(([id, n]) => [id, n + (world.score[id] || 0)]));

function finishMoving(ctx, room, { won, reason = 'win' }) {
  const gs = room.gameState;
  if (!gs || room.status !== 'playing') return;
  // The evening ends in the middle of a house: what is on the truck by now still counts
  if (!won && gs.phase === 'fighting' && ctx.movingRuntime) gs.scores = withHouse(gs.scores, ctx.movingRuntime.world);
  ctx.stopTankLoop();
  ctx.movingRuntime = null;
  room.status = 'finished';
  gs.phase = 'game_over';
  gs.lastReason = reason;
  gs.lastStats = {
    mode: 'coop',
    coop: true,
    won,
    stage: gs.stage + 1,
    stages: stageCount(gs.settings),
    stars: gs.stars,
    broken: gs.broken,
    goals: gs.goals || 0,
    lastGoals: won ? gs.lastGoals || [] : [], // Of the last house, one 0 or 1 for each
    house: gs.settings.start + gs.stage,
    quit: gs.quit,
  };
  ctx.saveRoom(room);
  ctx.broadcast(EVENTS.MOVING_GAME_OVER, { winnerId: null, winnerTeam: null, winnerName: '', scores: gs.scores, stats: gs.lastStats, reason, players: room.players });
  const total = gs.stars.reduce((a, b) => a + b, 0);
  ctx.broadcast(EVENTS.SYSTEM_MSG, ctx.sysMsg(won ? `Cả nhóm dọn xong ${gs.stars.length} căn nhà, được ${total} sao!` : `Chuyến dọn nhà dừng ở căn số ${gs.stage + 1}.`));
}

async function concludeStage(ctx, room, world, now) {
  ctx.stopTankLoop();
  const gs = room.gameState;
  if (!gs || room.status !== 'playing' || gs.phase !== 'fighting') return;
  const clear = world.done === 'clear';
  const stars = starsOf(world, now);
  if (clear) {
    gs.stars = [...gs.stars, stars];
    gs.broken += world.broken;
    gs.goals = (gs.goals || 0) + world.goals.filter(Boolean).length;
    gs.lastGoals = [...world.goals];
    // A house that is started again does not count twice
    gs.scores = withHouse(gs.scores, world);
  } else {
    gs.tries -= 1;
    if (gs.tries <= 0) {
      finishMoving(ctx, room, { won: false, reason: 'timeout' });
      return;
    }
  }
  if (clear && gs.stage === stageCount(gs.settings) - 1) {
    finishMoving(ctx, room, { won: true });
    return;
  }
  gs.phase = 'stage_end';
  gs.stageEnd = { stage: gs.stage, clear, stars, broken: world.broken, goals: clear ? [...world.goals] : null, loaded: world.loaded, total: world.things.length, secondsLeft: Math.max(0, Math.round((world.endAt - now) / 1000)) };
  if (clear) gs.stage += 1;
  gs.round += 1;
  ctx.movingRuntime = null;
  ctx.saveRoom(room);
  ctx.broadcast(EVENTS.MOVING_STAGE_END, { ...gs.stageEnd, scores: gs.scores, tries: gs.tries, allStars: gs.stars });
  await ctx.scheduleAlarm(MOVING.PAUSE_MS, { type: 'moving_next_stage' });
}

async function runMovingTick(ctx) {
  const room = ctx.loadRoom();
  const rt = ctx.movingRuntime;
  if (!rt || room?.status !== 'playing' || room.selectedGame !== TYPE || room.gameState?.phase !== 'fighting') {
    ctx.stopTankLoop();
    return;
  }
  const { world } = rt;
  const now = timeOf(ctx);
  // Somebody without connection stands still and leaves the sofa to the others
  for (const id of Object.keys(world.players)) {
    if (!room.disconnectedPlayers?.[id]) continue;
    Object.assign(world.players[id], { mx: 0, my: 0 });
    letGo(world, id);
  }
  const dt = Math.min(0.1, Math.max(0.001, (now - rt.lastTickAt) / 1000));
  rt.lastTickAt = now;
  const events = stepMoving(world, now, dt);
  const packet = packMoving(world);
  ctx.broadcast(EVENTS.MOVING_STATE, events.length > 0 ? { ...packet, e: events } : packet);
  if (world.done) await concludeStage(ctx, room, world, now);
}

export async function handleMovingEvent(ctx, room, clientId, event, payload) {
  if (event !== EVENTS.MOVING_INPUT && event !== EVENTS.MOVING_ACT) return false;
  if (room.status !== 'playing' || room.gameState?.phase !== 'fighting') return true;
  const rt = ctx.movingRuntime;
  if (!rt) {
    startMovingStage(ctx, room); // The Durable Object was evicted and lost the running house
    return true;
  }
  const { world } = rt;
  const player = world.players[clientId];
  if (!player || room.gameState.quit[clientId]) return true;

  if (event === EVENTS.MOVING_INPUT) {
    const v = validateMovingInput(payload);
    if (v.ok) Object.assign(player, { mx: v.mx, my: v.my, seq: v.seq });
    return true;
  }
  const v = validateMovingAct(payload);
  if (!v.ok) return true;
  if (v.a === 'heave' && !v.on) {
    setHeave(world, clientId, false); // Letting go always counts, dizzy or not
    return true;
  }
  if (world.done || timeOf(ctx) < world.fightAt || player.stun > 0) return true;
  if (v.a === 'take') takeThing(world, clientId);
  else if (v.a === 'drop') letGo(world, clientId);
  else if (v.a === 'heave') setHeave(world, clientId, true);
  else if (v.a === 'slap') slap(world, clientId, v.dx, v.dy);
  else throwThing(world, clientId, v.dx, v.dy, v.p);
  return true;
}

/** The page of this person has just been opened again: no key is held there. */
export function releaseMoving(ctx, id) {
  const player = ctx.movingRuntime?.world.players[id];
  if (player) Object.assign(player, { mx: 0, my: 0, heave: 0 });
}

export async function handleMovingAlarm(ctx, room, meta) {
  if (meta.type !== 'moving_next_stage') return false;
  startMovingStage(ctx, room);
  return true;
}

/** Somebody gave up, left or timed out. The others go on. */
export async function eliminateMover(ctx, room, removedId, reason = 'forfeit') {
  const gs = room.gameState;
  if (!gs || room.status !== 'playing' || gs.quit[removedId]) return;
  gs.quit = { ...gs.quit, [removedId]: true };
  if (stillIn(gs, room).length === 0) {
    await ctx.clearAlarm();
    finishMoving(ctx, room, { won: false, reason });
    return;
  }
  if (ctx.movingRuntime) removeMover(ctx.movingRuntime.world, removedId, timeOf(ctx));
  ctx.saveRoom(room);
  ctx.broadcast(EVENTS.MOVING_QUIT, { quit: gs.quit });
}

export async function forfeitMovingHouse(ctx, room, forfeiterId) {
  if (room.gameState?.quit?.[forfeiterId]) return;
  const name = room.players[forfeiterId]?.name || 'Người chơi';
  ctx.broadcast(EVENTS.SYSTEM_MSG, ctx.sysMsg(`${name} đã nghỉ khiêng đồ ván này.`));
  await eliminateMover(ctx, room, forfeiterId, 'forfeit');
}
