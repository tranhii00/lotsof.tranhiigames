const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** How far a ray from (x, y) runs until it leaves the box, or null when it misses it. */
function exitDistance(x, y, dx, dy, hx, hy) {
  let enter = -Infinity;
  let exit = Infinity;
  for (const [p, d, h] of [[x, dx, hx], [y, dy, hy]]) {
    if (Math.abs(d) < 1e-9) {
      if (Math.abs(p) > h) return null;
      continue;
    }
    const a = (-h - p) / d;
    const b = (h - p) / d;
    enter = Math.max(enter, Math.min(a, b));
    exit = Math.min(exit, Math.max(a, b));
  }
  return exit > Math.max(0, enter) ? exit : null;
}

const CUE_R = 0.0075;
const FLAT = 0.045; // A cue is never quite level
const STEEP = 0.45;

/**
 * The line the cue slides along: through the point where it meets the ball, butt lifted over the rail and over balls
 * behind the cue ball. When that is not enough, the cue meets the ball higher up, like a real player's would.
 * It does not depend on how far the cue is pulled back. Returns that point and the rise per metre.
 */
export function cueLine({ x, y, dx, dy, reachS = 0, reachT = 0, R, halfL, halfW, top, length, balls = [] }) {
  const place = (up) => {
    const back = Math.sqrt(Math.max(0, R * R - reachS * reachS - up * up));
    return { x: x + dy * reachS - dx * back, y: y - dx * reachS - dy * back, z: R + up };
  };
  let tip = place(reachT);
  const over = []; // [distance behind the tip, height to clear]
  const wall = exitDistance(tip.x, tip.y, -dx, -dy, halfL, halfW) ?? 0;
  if (wall < length) over.push([wall, top - 0.003 + CUE_R], [wall + 0.05, top + CUE_R + 0.002]);
  for (const b of balls) {
    const along = (tip.x - b.x) * dx + (tip.y - b.y) * dy;
    const side = Math.abs((tip.x - b.x) * dy - (tip.y - b.y) * dx);
    const near = R + CUE_R + 0.002;
    // The height falls to nothing at the ball's side, so the cue does not jump while turning past it
    if (along > 0 && along < length && side < near) over.push([along, R + Math.sqrt(near * near - side * side)]);
  }
  let slope = FLAT;
  for (const [d, h] of over) slope = Math.max(slope, (h - tip.z) / Math.max(d, 0.001));
  slope = Math.min(slope, STEEP);
  let z = tip.z;
  for (const [d, h] of over) z = Math.max(z, h - slope * d);
  if (z > tip.z) tip = place(Math.min(z - R, Math.max(reachT, 0.8 * R)));
  return { ...tip, slope };
}

/**
 * The view along the cue. The far edge of the table sits just under the top of the picture, so little of it
 * is empty room, and the cue ball stays around the middle whatever the shape of the screen.
 * hx, hy: half the size of the table with its rails. fov: vertical, in degrees. Angles count down from the horizon.
 * slope: how steep the cue is; the eye stays above it.
 */
export function cueCamera({ x, y, dx, dy, pitch, portrait, aspect, fov, hx, hy, ballR, slope = 0 }) {
  const high = Math.min(1.3, Math.max(pitch + (portrait ? 0.3 : 0), Math.atan(slope) + 0.2));
  const far = (portrait ? 1 : 0.82) + high * 0.5;
  const out = Math.cos(high) * far;
  const pos = { x: x - dx * out, y: y - dy * out, z: ballR + Math.sin(high) * far };

  const tall = (fov * Math.PI) / 180;
  const half = Math.atan(Math.tan(tall / 2) * aspect) * 0.8;
  let edge = high;
  for (const turn of [-half, 0, half]) {
    const c = Math.cos(turn);
    const s = Math.sin(turn);
    const reach = exitDistance(pos.x, pos.y, dx * c - dy * s, dx * s + dy * c, hx, hy);
    if (reach) edge = Math.min(edge, Math.atan((pos.z - 0.04) / (reach * c)));
  }
  let upper = edge - 0.07 * tall; // Angle at the top of the picture
  const behind = out - (exitDistance(x, y, -dx, -dy, hx, hy) ?? 0);
  const near = behind > 0 ? Math.atan((pos.z + 0.05) / behind) : Math.PI / 2;
  // Ball close to the rail behind it: there is floor below the table too, so share the empty space
  const spare = upper + tall - (near + 0.07 * tall);
  if (spare > 0) upper -= spare / 2;
  const ballAt = clamp((high - upper) / tall, portrait ? 0.32 : 0.36, 0.7); // 0 = top of the picture, 1 = bottom
  const down = Math.min(1.5, high + tall / 2 - ballAt * tall); // Never past straight down, or the picture flips
  return { pos, look: { x: pos.x + dx * Math.cos(down), y: pos.y + dy * Math.cos(down), z: pos.z - Math.sin(down) }, down, edge, ball: high };
}
