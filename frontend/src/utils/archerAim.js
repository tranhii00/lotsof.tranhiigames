/**
 * Aiming with the arrow keys. up: 1 raises the bow, -1 lowers it, whichever way the puppet faces.
 * It stops when the bow points straight up or down; Q turns the puppet round.
 */
export function tiltAim(aim, up, by) {
  const right = Math.cos(aim) >= 0;
  const next = aim + up * by * (right ? 1 : -1);
  if (Math.cos(next) >= 0 === right) return next;
  const upright = Math.PI / 2 + Math.round((aim - Math.PI / 2) / Math.PI) * Math.PI; // The nearest vertical
  return upright + Math.sign(aim - upright) * 1e-4;
}
