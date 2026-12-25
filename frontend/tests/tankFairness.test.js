import { describe, it, expect } from 'vitest';
import { advanceBulletSwept, buildWallRects, traceBounceRay } from '../shared/tankGeometry.js';
import {
  eliminateTankPlayer,
  fireTankWeapon,
  generateMaze,
  initRicochetTanks,
  stepTankRuntime,
} from '../worker/games/ricochetTanks.js';
import { GAME_TYPES, TANK_CONFIG } from '../shared/protocol.js';
import { buildResultModal } from '../src/state/gameReducer.js';

const TICK = TANK_CONFIG.TICK_MS;

function openMaze() {
  const { COLS: cols, ROWS: rows } = TANK_CONFIG;
  return {
    cols,
    rows,
    hWalls: Array.from({ length: rows + 1 }, (_, r) => Array(cols).fill(r === 0 || r === rows ? 1 : 0)),
    vWalls: Array.from({ length: rows }, () =>
      Array.from({ length: cols + 1 }, (_, c) => (c === 0 || c === cols ? 1 : 0))
    ),
  };
}

const makeTank = (id, x, y, extra = {}) => ({
  id, x, y, aim: 0, mx: 0, my: 0, vx: 0, vy: 0, hp: 1, maxHp: 1, alive: true, weapon: 'normal',
  shield: false, speedUntil: 0, lastFireAt: -9999, zoneTickAt: 0, color: '#fff', ...extra,
});

const makeRuntime = (tanks, maze = openMaze()) => ({
  wallRects: buildWallRects(maze),
  tanks: Object.fromEntries(tanks.map((t) => [t.id, t])),
  bullets: [],
  crates: [],
  teamMap: null,
  settings: { itemsEnabled: false },
  roundStartedAt: 0,
  lastCrateAt: 0,
  zoneRadius: TANK_CONFIG.ZONE_START_RADIUS,
  roundClosingAt: null,
  seq: 0,
});

describe('Shooting next to a wall', () => {
  const touching = TANK_CONFIG.WALL_HALF + TANK_CONFIG.TANK_RADIUS;

  it('never swallows the shell or blows up the shooter, whatever the angle', () => {
    for (const y of [touching, touching + 5, 32]) {
      for (let deg = 0; deg < 360; deg += 3) {
        const rt = makeRuntime([makeTank('me', 400, y), makeTank('foe', 40, 540)]);
        fireTankWeapon(rt, 'me', (deg * Math.PI) / 180, 1);
        for (let i = 1; i <= 4; i++) stepTankRuntime(rt, 1 + i * TICK, TICK / 1000);
        expect(rt.bullets.length, `shell lost at ${deg}°, y=${y}`).toBe(1);
        expect(rt.tanks.me.alive, `shooter died at ${deg}°, y=${y}`).toBe(true);
      }
    }
  });

  it('does not kill the shooter with a laser fired into the wall it touches', () => {
    // Other angles can come back legitimately after crossing the whole arena
    for (const deg of [215, 225, 250, 262, 278, 290, 315, 325]) {
      const rt = makeRuntime([makeTank('me', 400, touching, { weapon: 'laser' }), makeTank('foe', 40, 540)]);
      fireTankWeapon(rt, 'me', (deg * Math.PI) / 180, 1);
      expect(rt.tanks.me.alive, `laser suicide at ${deg}°`).toBe(true);
    }
  });

  it('still lets your own shell come back and hit you from afar', () => {
    const rt = makeRuntime([makeTank('me', 400, 288), makeTank('foe', 40, 540)]);
    fireTankWeapon(rt, 'me', 0, 1);
    for (let i = 1; i <= 90 && rt.tanks.me.alive; i++) stepTankRuntime(rt, 1 + i * TICK, TICK / 1000);
    expect(rt.tanks.me.alive).toBe(false);
  });
});

describe('Aim guide', () => {
  it('bends exactly where the shell will bounce', () => {
    const rects = buildWallRects(openMaze());
    const angle = 0.5;
    const guide = traceBounceRay(600, 300, angle, rects, {
      maxBounces: 1,
      maxTotalDist: 620,
      inflate: TANK_CONFIG.BULLET_RADIUS,
    });
    const shell = {
      x: 600, y: 300, r: TANK_CONFIG.BULLET_RADIUS, bounces: 0,
      vx: Math.cos(angle) * TANK_CONFIG.BULLET_SPEED, vy: Math.sin(angle) * TANK_CONFIG.BULLET_SPEED,
    };
    let bend = null;
    while (!bend) {
      const { segments, bounced } = advanceBulletSwept(shell, TICK / 1000, rects);
      if (bounced) bend = segments[0];
    }
    expect(Math.hypot(guide[1].x - bend.x2, guide[1].y - bend.y2)).toBeLessThan(1);
  });
});

describe('Danger zone', () => {
  it('stops hurting the last survivor while the round closes', () => {
    const rt = makeRuntime([makeTank('me', 32, 32), makeTank('foe', 416, 288, { alive: false })]);
    let now = 62_000;
    rt.tanks.me.zoneTickAt = now - TANK_CONFIG.ZONE_DAMAGE_INTERVAL_MS + 200;
    let step;
    do {
      now += TICK;
      step = stepTankRuntime(rt, now, TICK / 1000);
    } while (!step.roundDone);
    expect(step.winnerSide).toBe('me');
  });

  it('closes completely in the end, so two idle tanks cannot stall a match', () => {
    const rt = makeRuntime([makeTank('me', 390, 288, { hp: 3, maxHp: 3 }), makeTank('foe', 445, 288, { hp: 3, maxHp: 3 })]);
    let now = 0;
    let done = false;
    while (!done && now < 150_000) {
      now += TICK;
      done = stepTankRuntime(rt, now, TICK / 1000).roundDone;
    }
    expect(done).toBe(true);
  });
});

describe('Giving up', () => {
  const setup = async (count, teamMode) => {
    const wins = [];
    const sent = [];
    const room = {
      id: 'TNK4', status: 'playing', selectedGame: GAME_TYPES.RICOCHET_TANKS,
      settings: { [GAME_TYPES.RICOCHET_TANKS]: { targetScore: 3, maxHp: 1, itemsEnabled: true, teamMode } },
      players: Object.fromEntries(
        ['p1', 'p2', 'p3', 'p4'].slice(0, count).map((id, slotIndex) => [id, { id, name: id, slotIndex, score: 0 }])
      ),
    };
    const ctx = {
      tankRuntime: null, startTankLoop() {}, stopTankLoop() {}, clearAlarm: async () => {}, scheduleAlarm: async () => {},
      saveRoom() {}, recordWin: (_r, id) => wins.push(id), sysMsg: (m) => m, loadRoom: () => room,
      broadcast: (event, payload) => sent.push({ event, payload }),
    };
    await initRicochetTanks(ctx, room);
    return { ctx, room, wins, over: () => sent.find((m) => m.event === 'tank_game_over')?.payload };
  };
  const modalFor = (myId, over) => buildResultModal({ ...over, gameType: GAME_TYPES.RICOCHET_TANKS, myId });

  it('gives the 2v2 win only to the teammate who kept playing', async () => {
    const { ctx, room, wins, over } = await setup(4, '2v2'); // p1 + p3 against p2 + p4
    await eliminateTankPlayer(ctx, room, 'p3', 'forfeit');
    await eliminateTankPlayer(ctx, room, 'p2', 'forfeit');
    await eliminateTankPlayer(ctx, room, 'p4', 'forfeit');
    expect(over().winnerTeam).toBe('A');
    expect(wins).toEqual(['p1']);
    expect(modalFor('p1', over()).type).toBe('win');
    expect(modalFor('p3', over()).msg).toContain('Bạn đã đầu hàng');
  });

  it('tells each player what really happened', async () => {
    const { ctx, room, over } = await setup(2, 'ffa');
    await eliminateTankPlayer(ctx, room, 'p2', 'forfeit');
    expect(modalFor('p2', over()).msg).toContain('Bạn đã đầu hàng');
    expect(modalFor('p1', over()).msg).toContain('bỏ cuộc');
    // Winning because the last opponent lost connection is not a win by skill either
    expect(modalFor('p1', { ...over(), reason: 'timeout' }).msg).toContain('bỏ cuộc');
  });
});

describe('Generated mazes', () => {
  it('keep every shell inside the arena and alive after the first moment', () => {
    for (let m = 0; m < 12; m++) {
      const maze = generateMaze();
      for (let k = 0; k < 60; k++) {
        const x = (Math.floor(Math.random() * TANK_CONFIG.COLS) + 0.5) * TANK_CONFIG.CELL + (Math.random() - 0.5) * 26;
        const y = (Math.floor(Math.random() * TANK_CONFIG.ROWS) + 0.5) * TANK_CONFIG.CELL + (Math.random() - 0.5) * 26;
        const rt = makeRuntime([makeTank('me', x, y)], maze);
        fireTankWeapon(rt, 'me', Math.random() * Math.PI * 2, 1);
        stepTankRuntime(rt, 1 + TICK, TICK / 1000);
        expect(rt.bullets.length).toBe(1);
        expect(rt.tanks.me.alive).toBe(true);
      }
    }
  });
});
