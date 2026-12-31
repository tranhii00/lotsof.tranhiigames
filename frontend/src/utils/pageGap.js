/**
 * Free space to keep below a picture. usual: with the padding of a page and nothing cut off. On a phone held sideways
 * it is exactly what GameShell leaves for the home bar, so the picture ends where the screen does.
 */
export function pageGap(el, usual) {
  if (el.closest('[data-bleed]') && window.innerWidth > window.innerHeight && window.innerHeight <= 560) return 0; // Over the edge
  const room = window.innerWidth > window.innerHeight && window.innerHeight <= 560 && el.closest('[data-workspace]');
  return room ? parseFloat(getComputedStyle(room).paddingBottom) || 0 : usual;
}
