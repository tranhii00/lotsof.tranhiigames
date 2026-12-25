// Computer player: fills an empty seat and stands in for people who left or lost their connection.
import { SOCCER_CONFIG as C } from './protocol.js';
import {
  KEY_JUMP,
  KEY_KICK,
  KEY_LEFT,
  KEY_RIGHT,
  KEY_SKILL,
  attackDir,
  canReach,
  goalLine,
  sizeOf,
} from './soccerRules.js';

const THINK_TICKS = 7; // Decides about 8 times per second, like a person would

function ballSoon(ball, s) {
  const y = ball.y + ball.vy * s - (ball.fire > 0 ? 0 : 0.5 * C.BALL_GRAVITY * s * s);
  return { x: Math.max(0, Math.min(C.WIDTH, ball.x + ball.vx * s)), y: Math.max(C.BALL_R, y) };
}

function wantsSkill(state, p, ball, dir) {
  const own = goalLine(p.team);
  const danger = (ball.x - own) * dir < 5 && ball.vx * dir < -2;
  const inFront = (ball.x - p.x) * dir;
  switch (p.skill) {
    case 'wall':
      return danger;
    case 'blink':
      return inFront < -1.5 || (danger && inFront > 3);
    case 'fire':
      return inFront > 0 && inFront < 2.5 && ball.y < 3;
    case 'magnet':
      return inFront > 0 && inFront < 5;
    case 'ice':
      return Math.abs(inFront) < 3;
    default:
      return Math.abs(inFront) < 4;
  }
}

/** Returns the keys to hold. memo keeps the last decision between calls. */
export function botKeys(state, p, memo, rng = Math.random) {
  if (state.phase !== 'play') return 0;
  // Shooting is reflex, everything else is a decision
  const shoots = p.cool <= 0 && canReach(p, state.ball) && !(p.held & KEY_KICK) && rng() < 0.2;
  if (memo.keys !== undefined && state.tick < memo.until) return shoots ? memo.keys | KEY_KICK : memo.keys;
  memo.until = state.tick + THINK_TICKS;

  const dir = attackDir(p.team);
  const soon = ballSoon(state.ball, 0.22);
  const size = sizeOf(p);
  const inFront = (soon.x - p.x) * dir;
  const mate = Object.values(state.players).find((o) => o.team === p.team && o.id !== p.id);
  // The one closer to the ball attacks, the other one stays near the own goal
  const attacks = !mate || Math.abs(p.x - soon.x) <= Math.abs(mate.x - soon.x) + 0.4;

  let target = soon.x - dir * 0.85 * size;
  if (!attacks) target = goalLine(p.team) + dir * Math.min(4.2, Math.abs(soon.x - goalLine(p.team)) * 0.4);
  target += (rng() - 0.5) * 0.5;

  let keys = 0;
  const gap = target - p.x;
  if (Math.abs(gap) > 0.25) keys |= gap > 0 ? KEY_RIGHT : KEY_LEFT;

  const near = Math.abs(soon.x - p.x) < 1.7 * size;
  // Ball right behind: hop over it instead of pushing it towards the own goal
  const overIt = inFront < -0.1 && inFront > -1.8 && soon.y < 1.6;
  if ((overIt && rng() < 0.6) || (near && inFront > 0 && soon.y > 2 * size && soon.y < 4.2 * size && rng() < 0.5)) {
    keys |= KEY_JUMP;
  }
  // Lift some shots over the defender
  if (canReach(p, state.ball) && rng() < 0.4) keys &= ~(KEY_LEFT | KEY_RIGHT);
  if (p.energy >= 100 && rng() < 0.35 && wantsSkill(state, p, state.ball, dir)) keys |= KEY_SKILL;

  // A press only counts after a release, so never repeat it in two decisions in a row
  if (memo.keys & KEY_SKILL) keys &= ~KEY_SKILL;
  memo.keys = keys;
  return shoots ? keys | KEY_KICK : keys;
}
