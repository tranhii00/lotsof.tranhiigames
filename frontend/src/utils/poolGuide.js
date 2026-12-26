import { PoolSim, STEP_S } from '../../shared/poolPhysics.js';

const MAX_STEPS = 2600;

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/**
 * Plays the start of a shot to draw the aiming guide with the game's own physics, throw and spin included.
 *
 * @param reach { rails, ball, cue } cushions shown before the first ball, and metres shown after it
 * @returns { path, ghost, hitId, ball, cue } polylines in table coordinates
 */
export function traceShot(table, balls, shot, cueId, reach) {
  const sim = new PoolSim(table, balls);
  sim.strike(shot, cueId);
  const cue = sim.ball(cueId);
  const out = { path: [[cue.x, cue.y]], ghost: null, hitId: null, ball: [], cue: [] };
  let seen = sim.events.length;
  let rails = 0;

  let n = 0;
  for (; n < MAX_STEPS; n++) {
    const { x, y, vx, vy } = cue;
    const { time } = sim;
    const going = sim.step();
    for (; seen < sim.events.length; seen++) {
      const e = sim.events[seen];
      if (e.a !== cueId && e.b !== cueId) continue;
      // Where the ball was at that very moment, not at the end of the step
      const at = [x + vx * (e.t - time), y + vy * (e.t - time)];
      if (e.type === 'pocket') {
        out.path.push(at);
        return out;
      }
      if (e.type === 'cushion') {
        out.path.push(at);
        rails += 1;
        if (rails > reach.rails) return out;
      } else if (e.type === 'hit') {
        out.path.push(at);
        out.ghost = at;
        out.hitId = e.a === cueId ? e.b : e.a;
        seen += 1;
        break;
      }
    }
    if (out.ghost) break;
    if (!going) {
      out.path.push([cue.x, cue.y]);
      return out;
    }
  }
  if (!out.ghost) {
    out.path.push([cue.x, cue.y]);
    return out;
  }

  // After the hit: a bit of both paths
  const target = sim.balls.find((b) => b.id === out.hitId);
  const lines = [
    { ball: target, limit: reach.ball, points: [[target.x, target.y]], length: 0, open: true, through: 0 },
    { ball: cue, limit: reach.cue, points: [out.ghost], length: 0, open: true, through: reach.cueRails || 0 },
  ];
  let last = lines.map((l) => l.points[0]);
  for (; n < MAX_STEPS && lines.some((l) => l.open) && sim.step(); n++) {
    const fresh = sim.events.slice(seen);
    seen = sim.events.length;
    last = lines.map((l, i) => {
      if (!l.open) return last[i];
      const now = [l.ball.x, l.ball.y];
      l.length += dist(last[i], now);
      const touched = fresh.find((e) => e.a === l.ball.id || e.b === l.ball.id);
      if (touched?.type === 'cushion' && l.through > 0) l.through -= 1;
      else if (touched) l.open = false;
      if (l.length >= l.limit || !l.ball.moving) l.open = false;
      if (touched || !l.open || dist(l.points.at(-1), now) > 0.03) l.points.push(now);
      return now;
    });
  }
  out.ball = lines[0].points;
  out.cue = lines[1].points;
  return out;
}

/** How much of the guide each room setting shows. */
export function guideReach(guide, mode) {
  if (guide === 'off') return null;
  const carom = mode === 'carom';
  if (guide === 'short') return { rails: 0, ball: 0.1, cue: 0.1 };
  return carom ? { rails: 2, ball: 0.3, cue: 1.3, cueRails: 1 } : { rails: 1, ball: 0.55, cue: 0.24 };
}

/** Friendly first aim: at the nearest ball that may be hit, if possible one with nothing in the way. */
export function defaultAim(balls, cueId, targets, R = 0.0286) {
  const cue = balls.find((b) => b.id === cueId);
  const list = balls.filter((b) => b.id !== cueId && (targets.length === 0 || targets.includes(b.id)));
  if (!cue || list.length === 0) return { dx: 1, dy: 0 };
  const away = (b) => dist([b.x, b.y], [cue.x, cue.y]);
  const open = (b) => balls.every((o) => {
    if (o.id === cueId || o.id === b.id) return true;
    const d = away(b);
    const along = ((o.x - cue.x) * (b.x - cue.x) + (o.y - cue.y) * (b.y - cue.y)) / d;
    const beside = Math.abs((o.x - cue.x) * (b.y - cue.y) - (o.y - cue.y) * (b.x - cue.x)) / d;
    return along < 0 || along > d || beside > 2 * R;
  });
  const sorted = [...list].sort((a, b) => away(a) - away(b));
  const near = sorted.find(open) || sorted[0];
  const d = away(near) || 1;
  return { dx: (near.x - cue.x) / d, dy: (near.y - cue.y) / d };
}
