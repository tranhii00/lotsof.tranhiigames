// Computer players: fill the empty seats of a hunt, take over for people who left, and play the balance runs.
import { ICE_CONFIG as C } from './protocol.js';
import { DIRS, FLOOR, cellAt, cellIndex } from './bombRules.js';
import { ICE, firstStep, spread } from './iceRules.js';
import { useIce } from './iceWorld.js';

const THINK_MS = 130;
const FEAR = 4; // Cells around a threat that cost extra

const cellOf = (p) => [Math.round(p.x), Math.round(p.y)];

/** How close the nearest threat is to every cell, up to FEAR steps. Bats fly, so walls do not count for them. */
function threatMap(world, me, now) {
  const walkers = world.mobs.filter((m) => m.kind !== 'bat').map(cellOf);
  if (now >= world.catchAt - 600) {
    for (const p of Object.values(world.players)) if (p.role === 'catch' && me.role !== 'catch') walkers.push(cellOf(p));
  }
  const { dist } = spread(world.grid, walkers, (_c, _r, cell) => (cell === FLOOR ? 1 : Infinity), FEAR);
  for (const bat of world.mobs.filter((m) => m.kind === 'bat')) {
    dist.forEach((v, i) => {
      const gap = Math.abs((i % C.COLS) - bat.x) + Math.abs(Math.floor(i / C.COLS) - bat.y);
      if (gap < v) dist[i] = gap;
    });
  }
  return dist;
}

const iceCost = (role) => (role === 'catch' ? 1.7 : 1.35);

/** What the computer wants to do: { d, ice }. */
export function botWish(world, id, now, rng = Math.random) {
  const me = world.players[id];
  if (!me || me.down) return { d: 0, ice: false };
  const [c, r] = cellOf(me);

  if (me.role === 'catch') {
    const way = spread(world.grid, [[c, r]], (_c, _r, cell) => (cell === FLOOR ? 1 : cell === ICE ? iceCost('catch') : Infinity));
    const mates = Object.values(world.players).filter((p) => p.role === 'catch' && p !== me);
    let best = null;
    for (const p of Object.values(world.players)) {
      if (p.role !== 'collect' || p.down) continue;
      // Two catchers split up instead of running after the same person
      const crowd = mates.some((m) => Math.abs(m.x - p.x) + Math.abs(m.y - p.y) < 3) ? 3 : 0;
      const gap = way.dist[cellIndex(...cellOf(p))] + crowd + (now < p.safeUntil ? 2 : 0);
      if (!best || gap < best.gap) best = { p, gap };
    }
    if (!best) return { d: 0, ice: false };
    const d = firstStep(way, ...cellOf(best.p));
    if (!d) return { d: Math.abs(best.p.x - me.x) > Math.abs(best.p.y - me.y) ? (best.p.x > me.x ? 2 : 4) : best.p.y > me.y ? 3 : 1, ice: false };
    return { d, ice: cellAt(world.grid, c + DIRS[d].x, r + DIRS[d].y) === ICE };
  }

  const threat = threatMap(world, me, now);
  const safe = me.safeUntil - now > 500;
  const danger = (i) => (safe || !Number.isFinite(threat[i]) ? 0 : threat[i] <= 1 ? 40 : 9 / threat[i]);
  const way = spread(world.grid, [[c, r]], (cc, rr, cell) => {
    if (cell !== FLOOR && cell !== ICE) return Infinity;
    return (cell === ICE ? iceCost('collect') : 1) + danger(cellIndex(cc, rr));
  });

  // Somebody is coming straight at me: put ice in between
  const here = threat[cellIndex(c, r)];
  if (!safe && here <= 3 && here > 1) {
    const front = [1, 2, 3, 4].find((d) => {
      const [cc, rr] = [c + DIRS[d].x, r + DIRS[d].y];
      return cellAt(world.grid, cc, rr) === FLOOR && threat[cellIndex(cc, rr)] < here;
    });
    if (front && rng() < 0.6) return { d: 0, ice: true, face: front };
  }

  let goal = null;
  const consider = (cc, rr, bonus) => {
    const cost = way.dist[cellIndex(cc, rr)] - bonus;
    if (!goal || cost < goal.cost) goal = { c: cc, r: rr, cost };
  };
  for (const f of world.fruits) consider(f.c, f.r, 0);
  if (world.mode !== 'ffa') for (const p of Object.values(world.players)) if (p.down) consider(...cellOf(p), 6);
  // Nothing worth the risk: walk to the calmest neighbor
  if (!goal || goal.cost > 45) {
    let best = { d: 0, v: here };
    for (let d = 1; d <= 4; d++) {
      const [cc, rr] = [c + DIRS[d].x, r + DIRS[d].y];
      if (cellAt(world.grid, cc, rr) === FLOOR && threat[cellIndex(cc, rr)] > best.v) best = { d, v: threat[cellIndex(cc, rr)] };
    }
    return { d: best.d, ice: false };
  }
  const d = firstStep(way, goal.c, goal.r);
  const ahead = cellAt(world.grid, c + DIRS[d].x, r + DIRS[d].y);
  return { d, ice: d > 0 && ahead === ICE };
}

/** Lets the computer steer the given players. memos keeps a little state per player. Returns ice events. */
export function runBots(world, ids, memos, now, rng = Math.random) {
  const events = [];
  if (now < world.fightAt || world.done) return events;
  for (const id of ids) {
    const p = world.players[id];
    if (!p) continue;
    const memo = (memos[id] ??= { at: 0 });
    if (now < memo.at) continue;
    memo.at = now + THINK_MS * (0.7 + rng() * 0.7);
    const wish = botWish(world, id, now, rng);
    p.d = wish.d;
    p.d2 = 0;
    if (!wish.ice) continue;
    const evt = useIce(world, id, now, { d: wish.face || wish.d }); // From the cell it reaches into, like everybody
    if (evt) events.push(evt);
  }
  return events;
}
