// Computer runners: they try a handful of moves in their head with the real rules and take the best one.
import { KEY_ITEM, KEY_JUMP, KEY_LEFT, KEY_RIGHT, stepRunner } from './tunnelRules.js';

const LOOK = 64; // Steps to think ahead
const PLANS = [];
for (const [steer, until] of [[0, 0], [KEY_LEFT, 14], [KEY_RIGHT, 14], [KEY_LEFT, 99], [KEY_RIGHT, 99]]) {
  for (const [from, to] of [[0, 0], [0, 4], [0, 18], [9, 27]]) PLANS.push({ steer, until, from, to });
}
// In the air a fresh jump only counts just before landing, so most plans would end the same
const FLYING = PLANS.filter((p) => p.from !== 0 || p.to !== 4);
const keysOf = (p, i) => (i < p.until ? p.steer : 0) | (i >= p.from && i < p.to ? KEY_JUMP : 0);

function rate(world, runner, plan, memo) {
  const r = { ...runner, item: 0, shield: 0 };
  const w = { course: world.course, cracks: world.cracks, crackBack: world.crackBack, fx: [], last: world.last, test: true };
  // A jump needs a fresh press
  if (plan.from === 0 && plan.to) r.keys &= ~KEY_JUMP;
  for (let i = 0; i < 118; i++) {
    memo.steps += 1;
    stepRunner(w, r, keysOf(plan, i));
    if (r.state === 'lost') return i * 6 - 1000;
    if (r.state === 'done') return 900 - i;
    if (i >= LOOK && r.ground) break;
  }
  return r.s - runner.s - (plan.to ? 0.5 : 0) - (plan.steer ? 0.15 : 0) + (r.giftRow > runner.giftRow && !runner.item ? 3 : 0);
}

/**
 * memo: an object the caller keeps for this runner. skill: slip 0..1 = how often it takes a wrong or late decision,
 * phase: steps it waits before its first thought, so several runners do not all think in the same picture.
 */
export function tunnelBotKeys(world, r, memo, rng, { slip = 0.1, every = 7, phase = 0 } = {}) {
  if (r.state !== 'run') {
    memo.plan = null;
    return 0;
  }
  if (!memo.plan && phase) {
    [memo.plan] = PLANS; // Straight on: it stands on full rows here
    memo.i = every - phase;
  }
  if (!memo.plan || memo.i >= every) {
    let best = null;
    const sleepy = rng() < slip;
    if (!(sleepy && memo.plan && rng() < 0.6)) {
      memo.steps = 0;
      memo.plans = (memo.plans || 0) + 1;
      for (const plan of r.ground || r.coyote || r.wings ? PLANS : FLYING) {
        if (sleepy && rng() < 0.35) continue;
        const v = rate(world, r, plan, memo) + rng() * 0.2;
        if (!best || v > best.v) best = { v, plan };
      }
      memo.total = (memo.total || 0) + memo.steps;
      // In the middle of a held jump it keeps holding
      memo.carry = memo.plan && r.hold > 0 && memo.i < memo.plan.to && best.plan.from !== 0;
      memo.plan = best.plan;
      memo.i = 0;
    }
  }
  let keys = keysOf(memo.plan, memo.i);
  if (memo.i === 0 && memo.plan.from === 0 && memo.plan.to && r.keys & KEY_JUMP) {
    if (r.ground || r.coyote) return keys & ~KEY_JUMP; // Lets go for one step, then presses again
  }
  if (memo.carry && r.hold > 0) keys |= KEY_JUMP;
  memo.i += 1;
  if (r.item && !(r.keys & KEY_ITEM)) {
    memo.wait = (memo.wait ?? 40 + Math.floor(rng() * 200)) - 1;
    if (memo.wait <= 0) {
      memo.wait = undefined;
      keys |= KEY_ITEM;
    }
  }
  return keys;
}
