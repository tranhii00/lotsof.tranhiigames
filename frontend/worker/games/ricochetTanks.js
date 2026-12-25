import {
  DEFAULT_SETTINGS,
  EVENTS,
  GAME_TYPES,
  PLAYER_COLORS,
  TANK_CONFIG,
  TEAM_COLORS,
  TEAM_LABELS,
} from '../../shared/protocol.js';
import {
  advanceBulletSwept,
  buildWallRects,
  castRayAgainstWalls,
  distToSegmentSq,
  moveTankStep,
  resolveCircleWallCollisions,
  traceBounceRay,
} from '../../shared/tankGeometry.js';
import { validateTankInput } from '../validators.js';

const CRATE_TYPES = ['laser', 'triple', 'shield', 'speed'];

// 4 corner spawn cells (facing diagonally toward center)
const SPAWN_CORNERS = [
  { col: 0, row: 0, aim: Math.PI / 4 },
  { col: TANK_CONFIG.COLS - 1, row: TANK_CONFIG.ROWS - 1, aim: (-3 * Math.PI) / 4 },
  { col: TANK_CONFIG.COLS - 1, row: 0, aim: (3 * Math.PI) / 4 },
  { col: 0, row: TANK_CONFIG.ROWS - 1, aim: -Math.PI / 4 },
];

/**
 * Generates a connected procedural maze using randomized DFS + ~22% loop openings
 * so there are rich ricochet angles and flanking paths, never a dead-end trap.
 */
export function generateMaze(cols = TANK_CONFIG.COLS, rows = TANK_CONFIG.ROWS, rng = Math.random) {
  const hWalls = Array.from({ length: rows + 1 }, () => Array(cols).fill(1));
  const vWalls = Array.from({ length: rows }, () => Array(cols + 1).fill(1));
  const visited = Array.from({ length: rows }, () => Array(cols).fill(false));

  const stack = [{ r: Math.floor(rng() * rows), c: Math.floor(rng() * cols) }];
  visited[stack[0].r][stack[0].c] = true;

  const dirs = [
    { dr: -1, dc: 0 },
    { dr: 1, dc: 0 },
    { dr: 0, dc: -1 },
    { dr: 0, dc: 1 },
  ];

  while (stack.length > 0) {
    const cur = stack[stack.length - 1];
    const unvisited = [];
    for (const d of dirs) {
      const nr = cur.r + d.dr;
      const nc = cur.c + d.dc;
      if (nr >= 0 && nr < rows && nc >= 0 && nc < cols && !visited[nr][nc]) {
        unvisited.push({ nr, nc, dr: d.dr, dc: d.dc });
      }
    }
    if (unvisited.length === 0) {
      stack.pop();
      continue;
    }
    const pick = unvisited[Math.floor(rng() * unvisited.length)];
    if (pick.dr === -1) hWalls[cur.r][cur.c] = 0;
    else if (pick.dr === 1) hWalls[cur.r + 1][cur.c] = 0;
    else if (pick.dc === -1) vWalls[cur.r][cur.c] = 0;
    else if (pick.dc === 1) vWalls[cur.r][cur.c + 1] = 0;

    visited[pick.nr][pick.nc] = true;
    stack.push({ r: pick.nr, c: pick.nc });
  }

  // Open ~24% of internal walls to create tactical loops and ricochet lanes
  for (let r = 1; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (hWalls[r][c] === 1 && rng() < 0.24) {
        hWalls[r][c] = 0;
      }
    }
  }
  for (let r = 0; r < rows; r++) {
    for (let c = 1; c < cols; c++) {
      if (vWalls[r][c] === 1 && rng() < 0.24) {
        vWalls[r][c] = 0;
      }
    }
  }

  // Guarantee open exit around the 4 corner spawns so no tank spawns boxed in
  hWalls[1][0] = 0;
  vWalls[0][1] = 0;
  hWalls[rows - 1][cols - 1] = 0;
  vWalls[rows - 1][cols - 1] = 0;
  hWalls[1][cols - 1] = 0;
  vWalls[0][cols - 1] = 0;
  hWalls[rows - 1][0] = 0;
  vWalls[rows - 1][1] = 0;

  // Keep central 3x3 slightly more open for mid-map duels & late shrinking zone
  const midR = Math.floor(rows / 2);
  const midC = Math.floor(cols / 2);
  hWalls[midR][midC] = 0;
  hWalls[midR + 1][midC] = 0;
  vWalls[midR][midC] = 0;
  vWalls[midR][midC + 1] = 0;

  return { cols, rows, hWalls, vWalls };
}

function getOrderedPlayerIds(room) {
  return Object.values(room.players || {})
    .sort((a, b) => (a.slotIndex ?? 0) - (b.slotIndex ?? 0))
    .map((p) => p.id);
}

function getPlayerColor(room, playerId, teamMap) {
  if (teamMap && teamMap[playerId]) {
    return TEAM_COLORS[teamMap[playerId]] || PLAYER_COLORS[0];
  }
  const slot = room.players[playerId]?.slotIndex ?? 0;
  return PLAYER_COLORS[slot % PLAYER_COLORS.length];
}

function createTankForSpawn(room, playerId, spawnIndex, maxHp, teamMap) {
  const sp = SPAWN_CORNERS[spawnIndex % SPAWN_CORNERS.length];
  const cell = TANK_CONFIG.CELL;
  return {
    id: playerId,
    x: (sp.col + 0.5) * cell,
    y: (sp.row + 0.5) * cell,
    aim: sp.aim,
    mx: 0,
    my: 0,
    vx: 0,
    vy: 0,
    lastInputSeq: 0,
    hp: maxHp,
    maxHp,
    alive: true,
    team: teamMap?.[playerId] || null,
    color: getPlayerColor(room, playerId, teamMap),
    weapon: 'normal', // 'normal' | 'laser' | 'triple'
    shield: false,
    speedUntil: 0,
    lastFireAt: 0,
    zoneTickAt: 0,
  };
}

function serializeTanks(tanksMap, now) {
  const out = {};
  for (const [id, t] of Object.entries(tanksMap)) {
    out[id] = {
      id: t.id,
      x: Math.round(t.x * 10) / 10,
      y: Math.round(t.y * 10) / 10,
      vx: Math.round((t.vx || 0) * 10) / 10,
      vy: Math.round((t.vy || 0) * 10) / 10,
      aim: Math.round(t.aim * 1000) / 1000,
      seq: t.lastInputSeq || 0,
      hp: t.hp,
      maxHp: t.maxHp,
      alive: t.alive,
      team: t.team,
      color: t.color,
      weapon: t.weapon,
      shield: t.shield,
      speed: t.speedUntil > now,
    };
  }
  return out;
}

function serializeBullets(bullets) {
  return bullets.map((b) => ({
    id: b.id,
    ownerId: b.ownerId,
    x: Math.round(b.x * 10) / 10,
    y: Math.round(b.y * 10) / 10,
    vx: Math.round(b.vx),
    vy: Math.round(b.vy),
    bounces: b.bounces,
    color: b.color,
  }));
}

function serializeCrates(crates) {
  return crates.map((c) => ({
    id: c.id,
    x: Math.round(c.x),
    y: Math.round(c.y),
    type: c.type,
  }));
}

function computeZoneRadius(roundStartedAt, now) {
  const elapsed = now - roundStartedAt;
  if (elapsed <= TANK_CONFIG.ZONE_DELAY_MS) {
    return TANK_CONFIG.ZONE_START_RADIUS;
  }
  const progress = Math.min(1, (elapsed - TANK_CONFIG.ZONE_DELAY_MS) / TANK_CONFIG.ZONE_SHRINK_MS);
  // The small circle closes too in the end, otherwise two careful players could sit in it forever
  const closingFor =
    elapsed - TANK_CONFIG.ZONE_DELAY_MS - TANK_CONFIG.ZONE_SHRINK_MS - TANK_CONFIG.ZONE_HOLD_MS;
  const left = 1 - Math.min(1, Math.max(0, closingFor) / TANK_CONFIG.ZONE_FINAL_SHRINK_MS);
  return Math.round(
    (TANK_CONFIG.ZONE_START_RADIUS -
      (TANK_CONFIG.ZONE_START_RADIUS - TANK_CONFIG.ZONE_END_RADIUS) * progress) *
      left
  );
}

function spawnCrate(runtime, rng = Math.random) {
  if (runtime.crates.length >= TANK_CONFIG.MAX_CRATES) return null;
  const cell = TANK_CONFIG.CELL;
  for (let attempt = 0; attempt < 25; attempt++) {
    const c = Math.floor(rng() * TANK_CONFIG.COLS);
    const r = Math.floor(rng() * TANK_CONFIG.ROWS);
    const x = (c + 0.5) * cell;
    const y = (r + 0.5) * cell;

    // Avoid spawning directly on top of a tank or another crate
    let crowded = false;
    for (const t of Object.values(runtime.tanks)) {
      if (t.alive && Math.hypot(t.x - x, t.y - y) < 72) {
        crowded = true;
        break;
      }
    }
    if (crowded) continue;
    if (runtime.crates.some((cr) => Math.hypot(cr.x - x, cr.y - y) < 60)) continue;

    // Avoid spawning outside shrunken zone
    const distCenter = Math.hypot(x - TANK_CONFIG.WIDTH / 2, y - TANK_CONFIG.HEIGHT / 2);
    if (distCenter > runtime.zoneRadius - 28) continue;

    const crate = {
      id: `cr_${++runtime.seq}`,
      x,
      y,
      type: CRATE_TYPES[Math.floor(rng() * CRATE_TYPES.length)],
    };
    runtime.crates.push(crate);
    return crate;
  }
  return null;
}

/**
 * Check if `shooter` is allowed to damage `target` (respecting 2v2 teammates & self-hit grace).
 */
export function canDamageTank(shooterId, targetTank, { isSelfGrace = false, teamMap = null } = {}) {
  if (!targetTank || !targetTank.alive) return false;
  if (shooterId === targetTank.id) {
    return !isSelfGrace;
  }
  if (teamMap && teamMap[shooterId] && teamMap[targetTank.id] && teamMap[shooterId] === teamMap[targetTank.id]) {
    return false; // Teammate friendly-fire OFF in 2v2
  }
  return true;
}

/**
 * Pure damage helper (handles shield absorption, HP reduction, elimination).
 * Returns { outcome: 'ignored' | 'shield' | 'hit' | 'kill' }.
 */
export function applyDamageToTank(tank, amount = 1) {
  if (!tank || !tank.alive) return { outcome: 'ignored' };
  if (tank.shield) {
    tank.shield = false;
    return { outcome: 'shield' };
  }
  tank.hp = Math.max(0, tank.hp - amount);
  if (tank.hp <= 0) {
    tank.alive = false;
    return { outcome: 'kill' };
  }
  return { outcome: 'hit' };
}

/**
 * Pure simulation step for 1 tick (exported for deterministic Vitest unit testing).
 */
export function stepTankRuntime(runtime, now, dtSec = TANK_CONFIG.TICK_MS / 1000, rng = Math.random) {
  const events = [];
  const tanks = runtime.tanks;
  const rects = runtime.wallRects;
  const teamMap = runtime.teamMap;

  // 1. Update shrinking zone
  runtime.zoneRadius = computeZoneRadius(runtime.roundStartedAt, now);
  // Once one side is left, only shells already in the air may still turn the round into a draw
  const zoneActive =
    !runtime.roundClosingAt && now - runtime.roundStartedAt > TANK_CONFIG.ZONE_DELAY_MS;
  const cx = TANK_CONFIG.WIDTH / 2;
  const cy = TANK_CONFIG.HEIGHT / 2;

  // 2. Move alive tanks & check crate pickups + zone damage
  for (const t of Object.values(tanks)) {
    if (!t.alive) continue;

    const speed = TANK_CONFIG.TANK_SPEED * (t.speedUntil > now ? TANK_CONFIG.SPEED_MULT : 1);
    const moved = moveTankStep(t, t.mx, t.my, speed, dtSec, rects);
    t.x = moved.x;
    t.y = moved.y;
    t.vx = moved.vx;
    t.vy = moved.vy;

    // Crate pickup
    const pickDist = TANK_CONFIG.TANK_RADIUS + TANK_CONFIG.CRATE_RADIUS;
    for (let i = runtime.crates.length - 1; i >= 0; i--) {
      const cr = runtime.crates[i];
      if (Math.hypot(t.x - cr.x, t.y - cr.y) <= pickDist) {
        runtime.crates.splice(i, 1);
        if (cr.type === 'shield') t.shield = true;
        else if (cr.type === 'speed') t.speedUntil = now + TANK_CONFIG.SPEED_BUFF_MS;
        else if (cr.type === 'laser' || cr.type === 'triple') t.weapon = cr.type;
        events.push({ type: 'pickup', playerId: t.id, item: cr.type, x: cr.x, y: cr.y });
      }
    }

    // Zone damage outside safe circle
    if (zoneActive) {
      const distFromCenter = Math.hypot(t.x - cx, t.y - cy);
      if (distFromCenter > runtime.zoneRadius - TANK_CONFIG.TANK_RADIUS * 0.4) {
        if (!t.zoneTickAt) {
          t.zoneTickAt = now;
        } else if (now - t.zoneTickAt >= TANK_CONFIG.ZONE_DAMAGE_INTERVAL_MS) {
          t.zoneTickAt = now;
          const res = applyDamageToTank(t, 1);
          if (res.outcome === 'shield') {
            events.push({ type: 'shield_break', playerId: t.id, x: t.x, y: t.y });
          } else if (res.outcome === 'hit') {
            events.push({ type: 'hit', playerId: t.id, by: 'zone', x: t.x, y: t.y });
          } else if (res.outcome === 'kill') {
            events.push({ type: 'kill', victimId: t.id, killerId: null, by: 'zone', x: t.x, y: t.y });
          }
        }
      } else {
        t.zoneTickAt = 0;
      }
    }
  }

  // 3. Tank-to-tank gentle push separation so tanks never overlap completely
  const aliveList = Object.values(tanks).filter((t) => t.alive);
  const minTankSep = TANK_CONFIG.TANK_RADIUS * 2;
  for (let i = 0; i < aliveList.length; i++) {
    for (let j = i + 1; j < aliveList.length; j++) {
      const a = aliveList[i];
      const b = aliveList[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy);
      if (d > 1e-4 && d < minTankSep) {
        const push = (minTankSep - d) * 0.5;
        const ux = dx / d;
        const uy = dy / d;
        const pa = resolveCircleWallCollisions(a.x - ux * push, a.y - uy * push, TANK_CONFIG.TANK_RADIUS, rects);
        const pb = resolveCircleWallCollisions(b.x + ux * push, b.y + uy * push, TANK_CONFIG.TANK_RADIUS, rects);
        a.x = pa.x;
        a.y = pa.y;
        b.x = pb.x;
        b.y = pb.y;
      }
    }
  }

  // 4. Advance ricochet bullets with swept collision + segment-vs-tank hit check
  const hitRadiusSq = (TANK_CONFIG.TANK_RADIUS + TANK_CONFIG.BULLET_RADIUS) ** 2;
  for (let i = runtime.bullets.length - 1; i >= 0; i--) {
    const b = runtime.bullets[i];
    if (now - b.bornAt >= TANK_CONFIG.BULLET_TTL_MS) {
      runtime.bullets.splice(i, 1);
      continue;
    }

    const { segments, bounced, expired } = advanceBulletSwept(b, dtSec, rects, TANK_CONFIG.MAX_BOUNCES);
    if (bounced) {
      events.push({ type: 'bounce', x: b.x, y: b.y });
    }

    let hitConsumed = false;
    const isSelfGrace = !b.armed;

    for (const seg of segments) {
      for (const t of Object.values(tanks)) {
        if (!canDamageTank(b.ownerId, t, { isSelfGrace, teamMap })) continue;
        if (distToSegmentSq(t.x, t.y, seg.x1, seg.y1, seg.x2, seg.y2) <= hitRadiusSq) {
          hitConsumed = true;
          const res = applyDamageToTank(t, 1);
          if (res.outcome === 'shield') {
            events.push({ type: 'shield_break', playerId: t.id, x: t.x, y: t.y });
          } else if (res.outcome === 'hit') {
            events.push({ type: 'hit', playerId: t.id, by: b.ownerId, x: t.x, y: t.y });
          } else if (res.outcome === 'kill') {
            events.push({ type: 'kill', victimId: t.id, killerId: b.ownerId, x: t.x, y: t.y });
          }
          break;
        }
      }
      if (hitConsumed) break;
    }

    if (hitConsumed || expired) {
      runtime.bullets.splice(i, 1);
      continue;
    }

    // Harmless to its owner until it has really flown away, so firing into a nearby wall is not suicide
    if (!b.armed && now - b.bornAt >= TANK_CONFIG.SELF_HIT_GRACE_MS) {
      const owner = tanks[b.ownerId];
      b.armed = !owner || Math.hypot(b.x - owner.x, b.y - owner.y) > TANK_CONFIG.SELF_SAFE_DISTANCE;
    }
  }

  // 5. Periodic crate spawning
  if (runtime.settings.itemsEnabled && now - runtime.lastCrateAt >= TANK_CONFIG.CRATE_INTERVAL_MS) {
    runtime.lastCrateAt = now;
    const spawned = spawnCrate(runtime, rng);
    if (spawned) {
      events.push({ type: 'crate_spawn', crate: spawned });
    }
  }

  // 6. Check surviving sides (individual players in FFA, or teams in 2v2)
  const survivingSides = new Set();
  for (const t of Object.values(tanks)) {
    if (!t.alive) continue;
    survivingSides.add(teamMap ? t.team : t.id);
  }

  if (survivingSides.size <= 1) {
    if (survivingSides.size === 0) {
      runtime.roundClosingAt = runtime.roundClosingAt || now;
    } else if (!runtime.roundClosingAt) {
      runtime.roundClosingAt = now + TANK_CONFIG.KILL_TIE_GRACE_MS;
    }
  }

  const roundDone = Boolean(runtime.roundClosingAt && now >= runtime.roundClosingAt);
  let winnerSide = null;
  if (roundDone && survivingSides.size === 1) {
    winnerSide = [...survivingSides][0];
  }

  return { events, roundDone, winnerSide };
}

/**
 * Fire a tank's active weapon (normal, triple, or reflecting laser).
 */
export function fireTankWeapon(runtime, playerId, aimAngle, now) {
  const tank = runtime.tanks[playerId];
  if (!tank || !tank.alive) return [];

  if (now - tank.lastFireAt < TANK_CONFIG.FIRE_COOLDOWN_MS) return [];

  if (Number.isFinite(aimAngle)) {
    tank.aim = Math.atan2(Math.sin(aimAngle), Math.cos(aimAngle));
  }

  const events = [];
  const muzzleX = tank.x + Math.cos(tank.aim) * TANK_CONFIG.BARREL_LENGTH;
  const muzzleY = tank.y + Math.sin(tank.aim) * TANK_CONFIG.BARREL_LENGTH;

  // Laser power-up: instant 3-bounce raycast beam
  if (tank.weapon === 'laser') {
    tank.weapon = 'normal';
    tank.lastFireAt = now;

    // Ensure ray starts safely from tank center -> wall bounce (avoids clipping through thin wall at muzzle)
    const points = traceBounceRay(tank.x, tank.y, tank.aim, runtime.wallRects, {
      maxBounces: TANK_CONFIG.LASER_BOUNCES,
      maxTotalDist: TANK_CONFIG.LASER_RANGE,
    });
    events.push({ type: 'laser', playerId, color: tank.color, points });

    const hitIds = new Set();
    const hitSq = (TANK_CONFIG.TANK_RADIUS + 4) ** 2;
    let armed = false; // Same rule as shells: the beam must leave the shooter's surroundings first
    for (let s = 0; s < points.length - 1; s++) {
      const p1 = points[s];
      const p2 = points[s + 1];
      armed = armed || Math.hypot(p1.x - tank.x, p1.y - tank.y) > TANK_CONFIG.SELF_SAFE_DISTANCE;
      for (const target of Object.values(runtime.tanks)) {
        if (hitIds.has(target.id)) continue;
        const isSelfGrace = !armed;
        if (!canDamageTank(playerId, target, { isSelfGrace, teamMap: runtime.teamMap })) continue;
        if (distToSegmentSq(target.x, target.y, p1.x, p1.y, p2.x, p2.y) <= hitSq) {
          hitIds.add(target.id);
          const res = applyDamageToTank(target, 1);
          if (res.outcome === 'shield') {
            events.push({ type: 'shield_break', playerId: target.id, x: target.x, y: target.y });
          } else if (res.outcome === 'hit') {
            events.push({ type: 'hit', playerId: target.id, by: playerId, x: target.x, y: target.y });
          } else if (res.outcome === 'kill') {
            events.push({ type: 'kill', victimId: target.id, killerId: playerId, x: target.x, y: target.y });
          }
        }
      }
    }
    return events;
  }

  // Standard or Triple shot: check active bullet cap for owner
  const activeOwned = runtime.bullets.filter((b) => b.ownerId === playerId).length;
  if (activeOwned >= TANK_CONFIG.MAX_ACTIVE_BULLETS) return [];

  const isTriple = tank.weapon === 'triple';
  if (isTriple) tank.weapon = 'normal';
  tank.lastFireAt = now;

  const spreadAngles = isTriple ? [-0.26, 0, 0.26] : [0];
  for (const offset of spreadAngles) {
    const ang = tank.aim + offset;
    const dx = Math.cos(ang);
    const dy = Math.sin(ang);
    // Next to a wall the shell starts closer to the turret: a shell that begins inside a wall just disappears
    const wall = castRayAgainstWalls(
      tank.x,
      tank.y,
      dx,
      dy,
      TANK_CONFIG.BARREL_LENGTH,
      runtime.wallRects,
      TANK_CONFIG.BULLET_RADIUS
    );
    const reach = wall ? Math.max(0, wall.t - 0.5) : TANK_CONFIG.BARREL_LENGTH;

    runtime.bullets.push({
      id: `b_${++runtime.seq}`,
      ownerId: playerId,
      x: tank.x + dx * reach,
      y: tank.y + dy * reach,
      vx: dx * TANK_CONFIG.BULLET_SPEED,
      vy: dy * TANK_CONFIG.BULLET_SPEED,
      r: TANK_CONFIG.BULLET_RADIUS,
      bounces: 0,
      armed: false,
      bornAt: now,
      color: tank.color,
    });
  }

  events.push({ type: 'fire', playerId, weapon: isTriple ? 'triple' : 'normal', x: muzzleX, y: muzzleY });
  return events;
}

// ── Durable Object Integration ──────────────────────────────────

function buildTeamMap(playerIds, settings) {
  if (settings.teamMode !== '2v2' || playerIds.length !== 4) return null;
  return {
    [playerIds[0]]: 'A',
    [playerIds[1]]: 'B',
    [playerIds[2]]: 'A',
    [playerIds[3]]: 'B',
  };
}

function buildInitialScores(playerIds, teamMap) {
  if (teamMap) return { A: 0, B: 0 };
  const scores = {};
  for (const id of playerIds) scores[id] = 0;
  return scores;
}

function createRuntimeFromState(room, gs, now) {
  const maze = generateMaze();
  const wallRects = buildWallRects(maze);
  const activeIds = getOrderedPlayerIds(room).filter((id) => !gs.eliminated?.[id]);
  const tanks = {};
  activeIds.forEach((id, idx) => {
    // Rotate spawn corner slightly every round for fairness
    const spIdx = (idx + (gs.round - 1)) % SPAWN_CORNERS.length;
    tanks[id] = createTankForSpawn(room, id, spIdx, gs.settings.maxHp, gs.teamMap);
  });

  return {
    maze,
    wallRects,
    tanks,
    bullets: [],
    crates: [],
    teamMap: gs.teamMap,
    settings: gs.settings,
    roundStartedAt: now,
    lastCrateAt: now - 3_000, // First crate appears ~4.5s into round
    zoneRadius: TANK_CONFIG.ZONE_START_RADIUS,
    roundClosingAt: null,
    seq: 0,
    lastTickAt: now,
  };
}

export function buildTankClientSnapshot(ctx, room) {
  const gs = room.gameState;
  if (!gs) return null;
  const rt = ctx.tankRuntime;
  const now = Date.now();
  return {
    round: gs.round,
    targetScore: gs.targetScore,
    teamMap: gs.teamMap,
    scores: gs.scores,
    eliminated: gs.eliminated || {},
    settings: gs.settings,
    phase: gs.phase || 'fighting',
    maze: rt?.maze || gs.lastMaze || null,
    tanks: rt ? serializeTanks(rt.tanks, now) : {},
    bullets: rt ? serializeBullets(rt.bullets) : [],
    crates: rt ? serializeCrates(rt.crates) : [],
    zoneRadius: rt ? rt.zoneRadius : TANK_CONFIG.ZONE_START_RADIUS,
    roundStartedAt: rt ? rt.roundStartedAt : now,
  };
}

export async function initRicochetTanks(ctx, room) {
  ctx.stopTankLoop();
  await ctx.clearAlarm();

  const rawSettings = {
    ...DEFAULT_SETTINGS.ricochet_tanks,
    ...(room.settings?.[GAME_TYPES.RICOCHET_TANKS] || {}),
  };
  const playerIds = getOrderedPlayerIds(room);
  const effectiveTeamMode = rawSettings.teamMode === '2v2' && playerIds.length === 4 ? '2v2' : 'ffa';
  const settings = { ...rawSettings, teamMode: effectiveTeamMode };
  const teamMap = buildTeamMap(playerIds, settings);
  const scores = buildInitialScores(playerIds, teamMap);

  room.gameState = {
    round: 1,
    targetScore: settings.targetScore || 3,
    teamMap,
    scores,
    eliminated: {},
    phase: 'fighting',
    settings,
    lastMaze: null,
    lastWinnerId: null,
    lastWinnerTeam: null,
    lastWinnerName: '',
    lastReason: null,
    rematchRequests: {},
    lobbyRequests: {},
  };
  ctx.saveRoom(room);

  ctx.broadcast(EVENTS.GAME_STARTED, {
    gameType: GAME_TYPES.RICOCHET_TANKS,
    targetScore: room.gameState.targetScore,
    teamMap,
    scores,
    settings,
  });

  const modeLabel = teamMap ? 'Đội 2v2 (Xanh vs Đỏ)' : `Hỗn chiến ${playerIds.length} người`;
  ctx.broadcast(
    EVENTS.SYSTEM_MSG,
    ctx.sysMsg(`Bắt đầu Xe Tăng Nảy Đạn (${modeLabel}) — đạt ${room.gameState.targetScore} điểm để thắng!`)
  );

  await startTankRound(ctx, room);
}

export async function startTankRound(ctx, room) {
  ctx.stopTankLoop();
  const gs = room.gameState;
  if (!gs || room.status !== 'playing') return;

  const now = Date.now();
  const runtime = createRuntimeFromState(room, gs, now);
  ctx.tankRuntime = runtime;
  gs.phase = 'fighting';
  gs.lastMaze = runtime.maze;
  ctx.saveRoom(room);

  ctx.broadcast(EVENTS.TANK_ROUND_STARTED, {
    round: gs.round,
    targetScore: gs.targetScore,
    teamMap: gs.teamMap,
    scores: gs.scores,
    eliminated: gs.eliminated || {},
    settings: gs.settings,
    maze: runtime.maze,
    tanks: serializeTanks(runtime.tanks, now),
    crates: [],
    zoneRadius: runtime.zoneRadius,
    roundStartedAt: now,
  });

  ctx.startTankLoop(() => runTankTick(ctx), TANK_CONFIG.TICK_MS);
}

function finishTankMatch(ctx, room, { winnerId = null, winnerTeam = null, reason = 'win' }) {
  ctx.stopTankLoop();
  ctx.tankRuntime = null;
  room.status = 'finished';

  const gs = room.gameState;
  let winnerName = '';
  if (winnerTeam) {
    winnerName = TEAM_LABELS[winnerTeam] || `Đội ${winnerTeam}`;
    // Credit session win to the members of the winning team who did not give up
    for (const [pid, team] of Object.entries(gs.teamMap || {})) {
      if (team === winnerTeam && room.players[pid] && !gs.eliminated?.[pid]) {
        ctx.recordWin(room, pid);
      }
    }
  } else if (winnerId && room.players[winnerId]) {
    winnerName = room.players[winnerId].name;
    ctx.recordWin(room, winnerId);
  }

  gs.phase = 'game_over';
  gs.lastWinnerId = winnerId;
  gs.lastWinnerTeam = winnerTeam;
  gs.lastWinnerName = winnerName;
  gs.lastReason = reason;
  gs.lastStats = { quit: { ...(gs.eliminated || {}) } };
  ctx.saveRoom(room);

  ctx.broadcast(EVENTS.TANK_GAME_OVER, {
    winnerId,
    winnerTeam,
    winnerName,
    scores: gs.scores,
    teamMap: gs.teamMap,
    reason,
    stats: gs.lastStats,
    players: room.players,
  });

  if (winnerName) {
    ctx.broadcast(EVENTS.SYSTEM_MSG, ctx.sysMsg(`${winnerName} đã giành chiến thắng Xe Tăng Nảy Đạn!`));
  } else {
    ctx.broadcast(EVENTS.SYSTEM_MSG, ctx.sysMsg('Trận Xe Tăng Nảy Đạn kết thúc hòa.'));
  }
}

async function concludeTankRound(ctx, room, winnerSide) {
  ctx.stopTankLoop();
  const gs = room.gameState;
  if (!gs || room.status !== 'playing' || gs.phase !== 'fighting') return;

  gs.phase = 'round_end';
  let winnerId = null;
  let winnerTeam = null;
  let winnerName = '';

  if (winnerSide) {
    if (gs.teamMap) {
      winnerTeam = winnerSide;
      gs.scores[winnerTeam] = (gs.scores[winnerTeam] || 0) + 1;
      winnerName = TEAM_LABELS[winnerTeam] || `Đội ${winnerTeam}`;
    } else {
      winnerId = winnerSide;
      gs.scores[winnerId] = (gs.scores[winnerId] || 0) + 1;
      winnerName = room.players[winnerId]?.name || '';
    }
  }

  // Check if match goal reached
  const reachedTarget =
    (winnerTeam && gs.scores[winnerTeam] >= gs.targetScore) ||
    (winnerId && gs.scores[winnerId] >= gs.targetScore);

  if (reachedTarget) {
    finishTankMatch(ctx, room, { winnerId, winnerTeam, reason: 'win' });
    return;
  }

  // Broadcast round summary and schedule next round via Durable Object Alarm
  ctx.saveRoom(room);
  ctx.broadcast(EVENTS.TANK_ROUND_END, {
    round: gs.round,
    winnerId,
    winnerTeam,
    winnerName,
    scores: gs.scores,
    teamMap: gs.teamMap,
    reason: winnerSide ? 'round_win' : 'round_draw',
    nextRoundMs: TANK_CONFIG.ROUND_PAUSE_MS,
  });

  if (winnerName) {
    ctx.broadcast(EVENTS.SYSTEM_MSG, ctx.sysMsg(`Round ${gs.round}: ${winnerName} ghi +1 điểm!`));
  } else {
    ctx.broadcast(EVENTS.SYSTEM_MSG, ctx.sysMsg(`Round ${gs.round}: Hòa! Không ai ghi điểm.`));
  }

  gs.round += 1;
  ctx.saveRoom(room);
  await ctx.scheduleAlarm(TANK_CONFIG.ROUND_PAUSE_MS, { type: 'tank_next_round' });
}

function runTankTick(ctx) {
  const room = ctx.loadRoom();
  const rt = ctx.tankRuntime;
  if (!room || room.status !== 'playing' || room.selectedGame !== GAME_TYPES.RICOCHET_TANKS || !rt) {
    ctx.stopTankLoop();
    return;
  }
  if (room.gameState?.phase !== 'fighting') {
    ctx.stopTankLoop();
    return;
  }

  // Someone who lost connection stops driving instead of running off with their last input
  for (const id of Object.keys(room.disconnectedPlayers || {})) {
    if (rt.tanks[id]) {
      rt.tanks[id].mx = 0;
      rt.tanks[id].my = 0;
    }
  }

  const now = Date.now();
  const dtSec = Math.min(0.1, Math.max(0.001, (now - rt.lastTickAt) / 1000));
  rt.lastTickAt = now;

  const { events, roundDone, winnerSide } = stepTankRuntime(rt, now, dtSec);

  for (const evt of events) {
    ctx.broadcast(EVENTS.TANK_EVENT, evt);
  }

  ctx.broadcast(EVENTS.TANK_STATE, {
    t: now,
    tanks: serializeTanks(rt.tanks, now),
    bullets: serializeBullets(rt.bullets),
    crates: serializeCrates(rt.crates),
    zoneRadius: rt.zoneRadius,
  });

  if (roundDone) {
    void concludeTankRound(ctx, room, winnerSide);
  }
}

export async function handleRicochetTanksEvent(ctx, room, clientId, event, payload) {
  if (event !== EVENTS.TANK_INPUT && event !== EVENTS.TANK_FIRE) return false;
  if (room.status !== 'playing' || room.gameState?.phase !== 'fighting') return true;

  const rt = ctx.tankRuntime;
  if (!rt) {
    // Recovery safety: if DO woke from unexpected eviction mid-round, restart current round
    await startTankRound(ctx, room);
    return true;
  }

  const tank = rt.tanks[clientId];
  if (!tank || !tank.alive) return true;

  if (event === EVENTS.TANK_INPUT) {
    const v = validateTankInput(payload);
    if (!v.ok) return true;
    tank.mx = v.mx;
    tank.my = v.my;
    if (v.aim !== null) tank.aim = v.aim;
    if (v.seq !== null) {
      tank.lastInputSeq = v.seq;
    }
    return true;
  }

  if (event === EVENTS.TANK_FIRE) {
    const aimVal = Number(payload?.aim);
    const now = Date.now();
    const events = fireTankWeapon(rt, clientId, Number.isFinite(aimVal) ? aimVal : tank.aim, now);
    for (const evt of events) {
      ctx.broadcast(EVENTS.TANK_EVENT, evt);
    }
    return true;
  }

  return true;
}

export async function handleRicochetTanksAlarm(ctx, room, meta) {
  if (meta.type !== 'tank_next_round') return false;
  if (room.status !== 'playing' || room.selectedGame !== GAME_TYPES.RICOCHET_TANKS) return true;
  await startTankRound(ctx, room);
  return true;
}

/**
 * Called when a player forfeits or leaves/times out mid-match.
 * - In 2-player match: remaining player wins immediately.
 * - In 3-4 player match: marks player eliminated; remaining players keep playing unless only 1 side remains!
 */
export async function eliminateTankPlayer(ctx, room, removedId, reason = 'forfeit') {
  const gs = room.gameState;
  if (!gs || room.status !== 'playing') return;

  gs.eliminated = { ...(gs.eliminated || {}), [removedId]: true };

  // Kill tank in live runtime if active
  const rt = ctx.tankRuntime;
  if (rt?.tanks?.[removedId]?.alive) {
    rt.tanks[removedId].alive = false;
    ctx.broadcast(EVENTS.TANK_EVENT, {
      type: 'kill',
      victimId: removedId,
      killerId: null,
      by: reason,
      x: rt.tanks[removedId].x,
      y: rt.tanks[removedId].y,
    });
  }

  // Count remaining non-eliminated sides across the whole match
  const activeSides = new Set();
  for (const pid of Object.keys(room.players)) {
    if (pid === removedId || gs.eliminated[pid]) continue;
    activeSides.add(gs.teamMap ? gs.teamMap[pid] : pid);
  }

  if (activeSides.size <= 1) {
    await ctx.clearAlarm();
    const soleSide = [...activeSides][0] || null;
    if (gs.teamMap) {
      finishTankMatch(ctx, room, { winnerTeam: soleSide, reason });
    } else {
      finishTankMatch(ctx, room, { winnerId: soleSide, reason });
    }
    return;
  }

  // 2+ sides still in the match! Save elimination and check if current round now has <= 1 alive side
  ctx.saveRoom(room);
  if (rt && gs.phase === 'fighting') {
    const aliveSides = new Set();
    for (const t of Object.values(rt.tanks)) {
      if (t.alive) aliveSides.add(gs.teamMap ? t.team : t.id);
    }
    if (aliveSides.size <= 1) {
      await concludeTankRound(ctx, room, [...aliveSides][0] || null);
    }
  }
}

export async function forfeitRicochetTanks(ctx, room, forfeiterId) {
  const name = room.players[forfeiterId]?.name || 'Người chơi';
  ctx.broadcast(EVENTS.SYSTEM_MSG, ctx.sysMsg(`${name} đã đầu hàng trận Xe Tăng Nảy Đạn.`));
  await eliminateTankPlayer(ctx, room, forfeiterId, 'forfeit');
}
