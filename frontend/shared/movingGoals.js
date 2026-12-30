// The secret goals of "Chuyển Nhà Náo Loạn": two for every house, told only once the house is empty.
// They never cost anything and have nothing to do with the stars.
import { HOUSES } from './movingHouses.js';

export const GOALS_PER_HOUSE = 2;

/** What the goals count. Fed with every event of the match, on the server only. */
export const newTally = () => ({ order: [], flown: 0, heaved: 0, shoos: 0, hits: 0 });

export function countForGoals(tally, evt, world) {
  if (evt.k === 'load') {
    tally.order.push(evt.n);
    if (evt.fly) tally[world.things[evt.n].heavy ? 'heaved' : 'flown'] += 1;
  } else if (evt.k === 'shoo') tally.shoos += 1;
  else if (evt.k === 'hit') tally.hits += 1;
}

const idOf = (world, n) => world.plan.house.things[n]?.id;

/** Each: whether it is reached. Those in AT_END can still be lost, so they are only decided once the house is empty. */
const CHECKS = {
  flown: (world, n) => world.tally.flown >= n, // Small things that landed on the truck out of the air
  heaved: (world, n) => world.tally.heaved >= n, // The same with heavy ones
  shoo: (world, n) => world.tally.shoos >= n,
  first: (world, id) => idOf(world, world.tally.order[0]) === id,
  broken: (world, id) => world.things.some((it) => it.broken && idOf(world, it.n) === id),
  allGlass: (world) => world.glass.every(Boolean),
  last: (world, id) => idOf(world, world.tally.order.at(-1)) === id,
  noGlass: (world) => !world.glass.some(Boolean),
  noHit: (world) => world.tally.hits === 0,
};
const AT_END = new Set(['last', 'noGlass', 'noHit']);

/** Marks what has just been reached in world.goals. Returns the numbers of those goals. */
export function checkGoals(world) {
  const fresh = [];
  world.plan.house.goals.forEach(({ kind, need }, g) => {
    if (world.goals[g] || (AT_END.has(kind) && world.done !== 'clear') || !CHECKS[kind](world, need)) return;
    world.goals[g] = 1;
    fresh.push(g);
  });
  return fresh;
}

export const goalTexts = (house) => HOUSES[house]?.goals.map((g) => g.text) || [];
