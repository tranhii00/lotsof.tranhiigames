import { POOL_TABLE } from '../../shared/poolPhysics.js';

const PULL_SHARE = 0.78; // Part of the bar the cue travels, same number as in PoolScreen.module.css
const PULL_LEAST = 72; // Pixels: less than this and the thumb cannot choose a power any more
const EDGE = 26; // The bottom of a phone screen belongs to the system's own swipes
const LIFT = 46; // How far above the finger a carried ball lies

/**
 * Pixels from no power to full power. A pull that starts low on the bar has little screen left below it, so it is
 * shorter: full power is there wherever the thumb starts.
 */
export function pullTravel(startY, barHeight, screenHeight) {
  return Math.min(barHeight * PULL_SHARE, Math.max(PULL_LEAST, screenHeight - EDGE - startY));
}

/**
 * How far above the finger the cue ball is shown while it is carried, so the finger does not hide it. It grows with
 * the first pixels, so the ball does not jump, and shrinks near the bottom of the table, so every spot can be reached.
 */
export function fingerLift(y, bottom, travelled) {
  return Math.min(LIFT, Math.max(0, (bottom - y) / 2)) * Math.min(1, travelled / 40);
}

/**
 * Where a tap points the cue, or null to leave the aim alone. Once the aim has been tuned by hand a stray touch must not
 * throw it away: then only a tap on another ball counts.
 * @param slack how far beside a ball still counts as on it, in metres
 */
export function tapAim({ at, cue, balls, aim, tuned, slack = 0, R = POOL_TABLE.R }) {
  const len = Math.hypot(at.x - cue.x, at.y - cue.y);
  if (len < R * 1.5) return null;
  const next = { dx: (at.x - cue.x) / len, dy: (at.y - cue.y) / len };
  if (!tuned) return next;
  const away = (b) => Math.hypot(b.x - at.x, b.y - at.y);
  const ball = balls.filter((b) => b.id !== cue.id && away(b) <= R + slack).sort((a, b) => away(a) - away(b))[0];
  if (!ball) return null;
  // Already aimed at this ball
  const along = (ball.x - cue.x) * aim.dx + (ball.y - cue.y) * aim.dy;
  const beside = Math.abs((ball.x - cue.x) * aim.dy - (ball.y - cue.y) * aim.dx);
  return along > 0 && beside < 2 * R ? null : next;
}
