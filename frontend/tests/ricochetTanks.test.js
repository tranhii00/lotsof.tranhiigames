import { describe, it, expect } from 'vitest';
import {
  advanceBulletSwept,
  buildWallRects,
  moveTankStep,
  resolveCircleWallCollisions,
  traceBounceRay,
} from '../shared/tankGeometry.js';
import {
  applyDamageToTank,
  canDamageTank,
  eliminateTankPlayer,
  fireTankWeapon,
  generateMaze,
  initRicochetTanks,
  stepTankRuntime,
} from '../worker/games/ricochetTanks.js';
import { sanitizeSettings, validateTankInput } from '../worker/validators.js';
import { EVENTS, GAME_META, GAME_TYPES, MAX_PLAYERS, TANK_CONFIG } from '../shared/protocol.js';

function createOpenArenaMaze(cols = TANK_CONFIG.COLS, rows = TANK_CONFIG.ROWS) {
  const hWalls = Array.from({ length: rows + 1 }, (_, r) =>
    Array(cols).fill(r === 0 || r === rows ? 1 : 0)
  );
  const vWalls = Array.from({ length: rows }, () =>
    Array.from({ length: cols + 1 }, (_, c) => (c === 0 || c === cols ? 1 : 0))
  );
  return { cols, rows, hWalls, vWalls };
}

describe('Ricochet Tanks maze generation & connectivity', () => {
  it('generates a 100% BFS-connected maze with open corner spawns across 20 seeds', () => {
    for (let trial = 0; trial < 20; trial++) {
      const maze = generateMaze();
      expect(maze.cols).toBe(TANK_CONFIG.COLS);
      expect(maze.rows).toBe(TANK_CONFIG.ROWS);

      // BFS from (0,0) must visit every single cell
      const visited = new Set(['0,0']);
      const queue = [[0, 0]];
      while (queue.length > 0) {
        const [r, c] = queue.shift();
        // Up
        if (r > 0 && maze.hWalls[r][c] === 0 && !visited.has(`${r - 1},${c}`)) {
          visited.add(`${r - 1},${c}`);
          queue.push([r - 1, c]);
        }
        // Down
        if (r < maze.rows - 1 && maze.hWalls[r + 1][c] === 0 && !visited.has(`${r + 1},${c}`)) {
          visited.add(`${r + 1},${c}`);
          queue.push([r + 1, c]);
        }
        // Left
        if (c > 0 && maze.vWalls[r][c] === 0 && !visited.has(`${r},${c - 1}`)) {
          visited.add(`${r},${c - 1}`);
          queue.push([r, c - 1]);
        }
        // Right
        if (c < maze.cols - 1 && maze.vWalls[r][c + 1] === 0 && !visited.has(`${r},${c + 1}`)) {
          visited.add(`${r},${c + 1}`);
          queue.push([r, c + 1]);
        }
      }

      expect(visited.size).toBe(maze.cols * maze.rows);
      // Outer boundary must remain fully sealed
      expect(maze.hWalls[0].every((w) => w === 1)).toBe(true);
      expect(maze.hWalls[maze.rows].every((w) => w === 1)).toBe(true);
      for (let r = 0; r < maze.rows; r++) {
        expect(maze.vWalls[r][0]).toBe(1);
        expect(maze.vWalls[r][maze.cols]).toBe(1);
      }
    }
  });
});

describe('Ricochet bullet physics & raycast geometry', () => {
  it('reflects off walls without tunneling and expires after 3 bounces', () => {
    const maze = createOpenArenaMaze();
    const rects = buildWallRects(maze);

    const bullet = {
      id: 'b1',
      ownerId: 'p1',
      x: TANK_CONFIG.WIDTH - 20,
      y: 200,
      vx: 600, // Fast enough to tunnel if collision weren't swept!
      vy: 120,
      r: TANK_CONFIG.BULLET_RADIUS,
      bounces: 0,
      bornAt: 0,
      color: '#22d3ee',
    };

    const step1 = advanceBulletSwept(bullet, 0.05, rects, 3);
    expect(step1.bounced).toBe(true);
    expect(step1.expired).toBe(false);
    expect(bullet.bounces).toBe(1);
    expect(bullet.vx).toBeLessThan(0); // Reflected off right wall
    expect(bullet.x).toBeLessThan(TANK_CONFIG.WIDTH);

    // Force 3 more bounces -> 4th bounce expires bullet
    bullet.bounces = 3;
    bullet.x = 18;
    bullet.vx = -600;
    const stepExpire = advanceBulletSwept(bullet, 0.05, rects, 3);
    expect(stepExpire.expired).toBe(true);
    expect(bullet.bounces).toBe(4);
  });

  it('prevents tank circle from passing through solid walls', () => {
    const maze = createOpenArenaMaze();
    const rects = buildWallRects(maze);
    const pos = resolveCircleWallCollisions(-50, -50, TANK_CONFIG.TANK_RADIUS, rects);
    expect(pos.x).toBeGreaterThanOrEqual(TANK_CONFIG.WALL_HALF + TANK_CONFIG.TANK_RADIUS);
    expect(pos.y).toBeGreaterThanOrEqual(TANK_CONFIG.WALL_HALF + TANK_CONFIG.TANK_RADIUS);
  });

  it('traces 1-bounce aim ray cleanly off outer wall', () => {
    const maze = createOpenArenaMaze();
    const rects = buildWallRects(maze);
    const pts = traceBounceRay(TANK_CONFIG.WIDTH - 60, 200, 0.35, rects, {
      maxBounces: 1,
      maxTotalDist: 600,
      postBounceCap: 150,
    });
    expect(pts.length).toBe(3); // start -> bounce point -> reflected end
    expect(pts[1].x).toBeGreaterThan(pts[0].x);
    expect(pts[2].x).toBeLessThan(pts[1].x); // Reflected back left
  });
});

describe('Ricochet Tanks combat, items, 2v2, and 3-4P elimination', () => {
  it('absorbs 1 hit with Shield, blocks 2v2 teammate friendly-fire, and allows bounced self-hit', () => {
    const teamMap = { p1: 'A', p2: 'B', p3: 'A', p4: 'B' };
    const p1 = { id: 'p1', alive: true, hp: 1, shield: true, team: 'A' };
    const p3 = { id: 'p3', alive: true, hp: 1, shield: false, team: 'A' };
    const p2 = { id: 'p2', alive: true, hp: 1, shield: false, team: 'B' };

    // Teammate friendly-fire OFF
    expect(canDamageTank('p1', p3, { isSelfGrace: false, teamMap })).toBe(false);
    // Enemy damage ON
    expect(canDamageTank('p1', p2, { isSelfGrace: false, teamMap })).toBe(true);
    // Self-hit blocked during muzzle grace, allowed after bounce
    expect(canDamageTank('p1', p1, { isSelfGrace: true, teamMap })).toBe(false);
    expect(canDamageTank('p1', p1, { isSelfGrace: false, teamMap })).toBe(true);

    // Shield absorbs first hit, second kills
    expect(applyDamageToTank(p1, 1).outcome).toBe('shield');
    expect(p1.alive).toBe(true);
    expect(p1.shield).toBe(false);
    expect(applyDamageToTank(p1, 1).outcome).toBe('kill');
    expect(p1.alive).toBe(false);
  });

  it('fires reflecting Laser weapon hitting an enemy around a wall bounce', () => {
    const maze = createOpenArenaMaze();
    const wallRects = buildWallRects(maze);
    const runtime = {
      maze,
      wallRects,
      tanks: {
        p1: {
          id: 'p1',
          x: 200,
          y: 80,
          aim: -Math.PI / 4, // Aim up-right at top wall y=4 -> reflects down-right toward x≈352, y≈80
          hp: 1,
          maxHp: 1,
          alive: true,
          team: null,
          color: '#22d3ee',
          weapon: 'laser',
          shield: false,
          speedUntil: 0,
          lastFireAt: 0,
        },
        p2: {
          id: 'p2',
          x: 352,
          y: 80,
          aim: Math.PI,
          hp: 1,
          maxHp: 1,
          alive: true,
          team: null,
          color: '#fb7185',
          weapon: 'normal',
          shield: false,
          speedUntil: 0,
          lastFireAt: 0,
        },
      },
      bullets: [],
      crates: [],
      teamMap: null,
      settings: { itemsEnabled: true, maxHp: 1 },
      seq: 0,
    };

    const events = fireTankWeapon(runtime, 'p1', -Math.PI / 4, 1000);
    expect(events.some((e) => e.type === 'laser')).toBe(true);
    expect(events.some((e) => e.type === 'kill' && e.victimId === 'p2')).toBe(true);
    expect(runtime.tanks.p2.alive).toBe(false);
    expect(runtime.tanks.p1.weapon).toBe('normal'); // Consumed laser
  });

  it('awards draw when last two tanks die simultaneously, and continues 4P match if 1 leaves', async () => {
    const broadcasts = [];
    let loopActive = false;
    const room = {
      id: 'TNK400',
      status: 'playing',
      selectedGame: GAME_TYPES.RICOCHET_TANKS,
      settings: {
        [GAME_TYPES.RICOCHET_TANKS]: { targetScore: 3, maxHp: 1, itemsEnabled: true, teamMode: 'ffa' },
      },
      players: {
        p1: { id: 'p1', name: 'A', role: 'host', slotIndex: 0, score: 0 },
        p2: { id: 'p2', name: 'B', role: 'guest', slotIndex: 1, score: 0 },
        p3: { id: 'p3', name: 'C', role: 'guest', slotIndex: 2, score: 0 },
        p4: { id: 'p4', name: 'D', role: 'guest', slotIndex: 3, score: 0 },
      },
      gameState: null,
    };
    const mockCtx = {
      tankRuntime: null,
      startTankLoop: () => {
        loopActive = true;
      },
      stopTankLoop: () => {
        loopActive = false;
      },
      clearAlarm: async () => {},
      scheduleAlarm: async () => {},
      saveRoom: () => {},
      recordWin: (_r, id) => {
        if (room.players[id]) room.players[id].score += 1;
      },
      sysMsg: (m) => ({ system: true, message: m }),
      broadcast: (event, payload) => broadcasts.push({ event, payload }),
      sendTo: () => {},
      loadRoom: () => room,
    };

    await initRicochetTanks(mockCtx, room);
    expect(loopActive).toBe(true);
    expect(Object.keys(mockCtx.tankRuntime.tanks)).toHaveLength(4);

    // Eliminate 1 player (p4 leaves mid-match): match MUST keep running with 3 remaining players!
    delete room.players.p4;
    await eliminateTankPlayer(mockCtx, room, 'p4', 'left');
    expect(room.status).toBe('playing');
    expect(mockCtx.tankRuntime.tanks.p4.alive).toBe(false);
    expect(loopActive).toBe(true);

    // Simultaneous mutual death of all remaining tanks -> roundDone with winnerSide = null (draw)
    mockCtx.tankRuntime.tanks.p1.alive = false;
    mockCtx.tankRuntime.tanks.p2.alive = false;
    mockCtx.tankRuntime.tanks.p3.alive = false;
    const step = stepTankRuntime(mockCtx.tankRuntime, Date.now() + 100, 0.05);
    expect(step.roundDone).toBe(true);
    expect(step.winnerSide).toBeNull();
  });
});

describe('2-4P Protocol & Validator guards', () => {
  it('locks existing 4 games to maxPlayers=2 and opens Ricochet Tanks to 2-4P', () => {
    expect(MAX_PLAYERS).toBe(10); // Seats in the lobby; every game has its own limit below
    expect(GAME_META[GAME_TYPES.CARO].maxPlayers).toBe(2);
    expect(GAME_META[GAME_TYPES.SENTENCE_SCRAMBLE].maxPlayers).toBe(2);
    expect(GAME_META[GAME_TYPES.WORD_CHAIN].maxPlayers).toBe(2);
    expect(GAME_META[GAME_TYPES.ENGLISH_WORD_BUILDER].maxPlayers).toBe(2);
    expect(GAME_META[GAME_TYPES.RICOCHET_TANKS].minPlayers).toBe(2);
    expect(GAME_META[GAME_TYPES.RICOCHET_TANKS].maxPlayers).toBe(4);
  });

  it('sanitizes Ricochet Tanks settings and clamps tank input safely', () => {
    const s = sanitizeSettings(GAME_TYPES.RICOCHET_TANKS, {
      targetScore: 99,
      maxHp: 3,
      itemsEnabled: false,
      teamMode: '2v2',
    });
    expect(s).toEqual({
      targetScore: 3, // out-of-range fell back to default
      maxHp: 3,
      itemsEnabled: false,
      teamMode: '2v2',
    });

    const inp = validateTankInput({ mx: 50, my: -99, aim: 10, seq: 42 });
    expect(inp.ok).toBe(true);
    expect(inp.mx).toBe(1);
    expect(inp.my).toBe(-1);
    expect(inp.aim).toBeGreaterThan(-Math.PI);
    expect(inp.aim).toBeLessThanOrEqual(Math.PI);
    expect(inp.seq).toBe(42);

    const badSeq = validateTankInput({ mx: 0, my: 0, aim: 0, seq: -5 });
    expect(badSeq.seq).toBeNull();
  });
});

describe('Smooth tank movement, 8-way diagonals & doorway corner-assist', () => {
  it('moves at identical speed in all 8 cardinal & diagonal directions and is timestep-independent', () => {
    const rects = buildWallRects(createOpenArenaMaze());
    const dirs = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
      [1, 1],
      [1, -1],
      [-1, 1],
      [-1, -1],
    ];
    const distances = dirs.map(([mx, my]) => {
      let s = { x: 400, y: 280, vx: 0, vy: 0 };
      for (let i = 0; i < 60; i++) {
        s = moveTankStep(s, mx, my, TANK_CONFIG.TANK_SPEED, 1 / 60, rects);
      }
      return Math.hypot(s.x - 400, s.y - 280);
    });
    for (const d of distances) {
      expect(Math.abs(d - distances[0])).toBeLessThan(1e-6);
    }

    // Compare 30Hz (server) vs 60Hz vs 120Hz (client prediction) across accel + diagonal + stop
    const simulate = (hz) => {
      let s = { x: 200, y: 200, vx: 0, vy: 0 };
      const dt = 1 / hz;
      for (let i = 0; i < hz * 0.5; i++) s = moveTankStep(s, 1, 0, TANK_CONFIG.TANK_SPEED, dt, rects);
      for (let i = 0; i < hz * 0.5; i++) s = moveTankStep(s, 1, 1, TANK_CONFIG.TANK_SPEED, dt, rects);
      for (let i = 0; i < hz * 0.3; i++) s = moveTankStep(s, 0, 0, TANK_CONFIG.TANK_SPEED, dt, rects);
      return s;
    };
    const r30 = simulate(30);
    const r60 = simulate(60);
    const r120 = simulate(120);
    expect(Math.hypot(r60.x - r30.x, r60.y - r30.y)).toBeLessThan(0.1);
    expect(Math.hypot(r120.x - r30.x, r120.y - r30.y)).toBeLessThan(0.1);
  });

  it('funnels smoothly around open doorway corners consistently at 30/60/120Hz and never nudges in closed L-corners', () => {
    const maze = {
      cols: 4,
      rows: 4,
      hWalls: [
        [1, 1, 1, 1],
        [0, 1, 1, 0], // Open doorway at c=0, wall starting at c=1 (x1=60)
        [0, 0, 0, 0],
        [0, 0, 0, 0],
        [1, 1, 1, 1],
      ],
      vWalls: [
        [1, 0, 0, 0, 1],
        [1, 0, 0, 0, 1],
        [1, 0, 0, 0, 1],
        [1, 0, 0, 0, 1],
      ],
    };
    const openDoorRects = buildWallRects(maze);

    const runCorner = (hz) => {
      let s = { x: 68, y: 40, vx: 0, vy: 0 }; // 8px onto flat face of wall at x1=60
      for (let i = 0; i < hz; i++) {
        s = moveTankStep(s, 0, 1, TANK_CONFIG.TANK_SPEED, 1 / hz, openDoorRects, 256, 256);
      }
      return s;
    };
    const c30 = runCorner(30);
    const c60 = runCorner(60);
    const c120 = runCorner(120);

    expect(c30.y).toBeGreaterThan(150); // Smoothly passed doorway!
    expect(Math.hypot(c60.x - c30.x, c60.y - c30.y)).toBeLessThan(5);
    expect(Math.hypot(c120.x - c30.x, c120.y - c30.y)).toBeLessThan(5);

    // Horizontal doorway corner-assist check (moving right into vertical wall stub)
    const hMaze = {
      cols: 4,
      rows: 4,
      hWalls: [
        [1, 1, 1, 1],
        [0, 0, 0, 0],
        [0, 0, 0, 0],
        [0, 0, 0, 0],
        [1, 1, 1, 1],
      ],
      vWalls: [
        [1, 0, 0, 0, 1],
        [1, 1, 0, 0, 1], // Vertical wall at c=1 starting at r=1 (y1=60), doorway open at r=0
        [1, 1, 0, 0, 1],
        [1, 0, 0, 0, 1],
      ],
    };
    let hs = { x: 40, y: 68, vx: 0, vy: 0 };
    const hRects = buildWallRects(hMaze);
    for (let i = 0; i < 60; i++) {
      hs = moveTankStep(hs, 1, 0, TANK_CONFIG.TANK_SPEED, 1 / 60, hRects, 256, 256);
    }
    expect(hs.x).toBeGreaterThan(150);

    // Closed L-corner must stay strictly blocked without sliding sideways
    maze.vWalls[0][1] = 1;
    const closedRects = buildWallRects(maze);
    let cs = { x: 85, y: 40, vx: 0, vy: 0 };
    for (let i = 0; i < 45; i++) {
      cs = moveTankStep(cs, 0, 1, TANK_CONFIG.TANK_SPEED, 1 / 60, closedRects, 256, 256);
    }
    expect(cs.y).toBeLessThanOrEqual(45.1);
    expect(Math.abs(cs.x - 85)).toBeLessThan(0.1);
    expect(cs.vy).toBe(0);
  });

  it('settles cleanly in all 4 outer corners and slides diagonally across T-junction seams without snagging', () => {
    const maze = {
      cols: 4,
      rows: 4,
      hWalls: [
        [1, 1, 1, 1],
        [0, 1, 1, 0],
        [0, 0, 0, 0],
        [0, 0, 0, 0],
        [1, 1, 1, 1],
      ],
      vWalls: [
        [1, 0, 0, 0, 1],
        [1, 0, 1, 0, 1],
        [1, 0, 1, 0, 1],
        [1, 0, 0, 0, 1],
      ],
    };
    const rects = buildWallRects(maze);
    const W = 256;
    const H = 256;
    const pad = TANK_CONFIG.WALL_HALF + TANK_CONFIG.TANK_RADIUS;

    for (const [sx, sy, mx, my, ex, ey] of [
      [40, 40, -1, -1, pad, pad],
      [W - 40, 40, 1, -1, W - pad, pad],
      [40, H - 40, -1, 1, pad, H - pad],
      [W - 40, H - 40, 1, 1, W - pad, H - pad],
    ]) {
      let s = { x: sx, y: sy, vx: 0, vy: 0 };
      for (let i = 0; i < 60; i++) {
        s = moveTankStep(s, mx, my, TANK_CONFIG.TANK_SPEED, 1 / 60, rects, W, H);
      }
      expect(s.x).toBeCloseTo(ex, 4);
      expect(s.y).toBeCloseTo(ey, 4);
      const next = moveTankStep(s, mx, my, TANK_CONFIG.TANK_SPEED, 1 / 60, rects, W, H);
      expect(Math.hypot(next.movedX, next.movedY)).toBeLessThan(1e-5);
    }

    // Diagonal slide (S+E) along horizontal wall across T-junction overlap at x=128
    // hWalls[1] spans c=1..2 (x: 60..196); check flat-wall vy cancellation mid-wall before exiting at x=196
    let ts = { x: 80, y: 45, vx: 0, vy: 0 };
    let checkedMidWall = false;
    for (let i = 0; i < 60; i++) {
      const prevX = ts.x;
      ts = moveTankStep(ts, 1, 1, TANK_CONFIG.TANK_SPEED, 1 / 60, rects, W, H);
      if (i > 6 && ts.x < 185) {
        expect(ts.x - prevX).toBeGreaterThan(1.2);
        expect(Math.abs(ts.vy)).toBeLessThan(1e-4);
        checkedMidWall = true;
      }
    }
    expect(checkedMidWall).toBe(true);
    expect(ts.x).toBeGreaterThan(190);
    // Once past wall end (x > 196), tank naturally curves downward into open doorway c=3
    expect(ts.vy).toBeGreaterThan(0);
  });
});
