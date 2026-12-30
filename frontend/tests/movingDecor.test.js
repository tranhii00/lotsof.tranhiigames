import { Box3, Mesh, MeshBasicMaterial } from 'three';
import { describe, expect, it } from 'vitest';
import { HOUSES } from '../shared/movingHouses.js';
import { createMovingWorld, planOf } from '../shared/movingWorld.js';
import { Clutter, LOW_H, WALL_H, buildStreet, buildWalls, hidesFloor, styleOf } from '../src/three/movingDecor.js';
import { Kit, Workshop } from '../src/three/movingFurniture.js';

const each = HOUSES.map((h, i) => [h.name, i]);
const boxOf = (make) => {
  const kit = new Kit();
  make(kit);
  return new Box3().setFromObject(new Mesh(kit.bake(), new MeshBasicMaterial()));
};

describe('What stands around in the houses', () => {
  it.each(each)('%s: the walls stay on the map and nothing on them sticks out above', (_, i) => {
    const plan = planOf(i);
    const box = boxOf((k) => buildWalls(k, plan));
    expect(box.min.x).toBeGreaterThan(-0.1);
    expect(box.max.x).toBeLessThan(plan.w + 0.1);
    expect(box.max.y).toBeLessThan(WALL_H + 0.05);
    expect(boxOf((k) => buildStreet(k, plan)).isEmpty()).toBe(false);
  });

  it.each(each)('%s: every door post leans on a wall and is no higher than it', (_, i) => {
    const plan = planOf(i);
    const wood = styleOf(plan.house).frame;
    const posts = [];
    const kit = new Proxy({}, {
      get: (_kit, shape) => (color, x, y, z, ...size) => {
        if (shape === 'box' && color === wood && size[0] === 0.18 && size[2] === 0.18) posts.push([x, z, size[1]]);
        return kit;
      },
    });
    buildWalls(kit, plan);
    expect(posts.length).toBeGreaterThan(1);
    for (const [x, z, high] of posts) {
      // A post stands on the line between the doorway and the wall that holds it
      const beside = x % 1 ? [[x - 0.5, z - 1], [x - 0.5, z]] : [[x - 1, z - 0.5], [x, z - 0.5]];
      const walls = beside.filter(([c, r]) => '#W'.includes(plan.map[r]?.[c] || ' '));
      expect(walls, `${x},${z}`).toHaveLength(1);
      const [[c, r]] = walls;
      const wall = plan.map[r][c] === 'W' || hidesFloor(plan.map, c, r) ? LOW_H : WALL_H;
      expect(high).toBeLessThan(wall + 0.1);
    }
  });

  it.each(each)('%s: odds and ends lie clear of things and walls, and stay out of walls when kicked about', (_, i) => {
    const world = createMovingWorld({ house: i, ids: ['a', 'b'], seconds: 300, fightAt: 0 });
    const { map, house, starts } = world.plan;
    const clutter = new Clutter(new Workshop(), world.plan, { add: () => {} });
    const cell = (it) => [Math.floor(it.x), Math.floor(it.z)];
    const taken = new Set(house.things.flatMap((t) => t.cells.map(([x, y]) => `${t.x + x},${t.y + y}`)));
    expect(clutter.items.length).toBeGreaterThan(8);
    for (const it of clutter.items) {
      const [c, r] = cell(it);
      expect('.,').toContain(map[r][c]);
      expect(taken.has(`${c},${r}`)).toBe(false);
      expect(starts.some(([x, y]) => Math.hypot(x - it.x, y - it.z) < 0.6)).toBe(false);
    }
    const view = { players: world.players, things: world.things };
    let moved = 0;
    const wrong = []; // One expect() at the end: hundreds of thousands of them take seconds
    for (const it of clutter.items) {
      const [x, z] = [it.x, it.z];
      Object.assign(world.players.a, { x: x - 0.2, y: z + 0.05, vx: 4, vy: -1 });
      clutter.kick(x - 0.5, z, 1, 0);
      clutter.step(1 / 60, world, view);
      if (i % 2) clutter.quake(x + 0.4, z);
      Object.assign(world.players.a, { x: 0.5, y: 0.5, vx: 0, vy: 0 });
      for (let n = 0; n < 400; n++) {
        clutter.step(1 / 60, world, view);
        for (const o of clutter.items) {
          const [c, r] = cell(o);
          const at = map[r]?.[c];
          if (!Number.isFinite(o.x + o.y + o.z + o.tip) || !at || at === '#' || at === 'T') wrong.push(`${c},${r}`);
        }
      }
      if (Math.hypot(it.x - x, it.z - z) > 0.3) moved += 1;
    }
    expect(wrong).toEqual([]);
    expect(moved).toBeGreaterThan(clutter.items.length / 3);
    expect(clutter.items.filter((it) => it.awake).length).toBeLessThan(3); // They come to rest and cost nothing
  });
});
