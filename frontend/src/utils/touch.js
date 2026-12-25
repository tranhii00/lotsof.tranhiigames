export function detectTouch() {
  return Boolean(
    window.matchMedia?.('(pointer: coarse)')?.matches ||
      (navigator.maxTouchPoints > 0 && window.innerWidth <= 1024)
  );
}

// Touch laptops, and tablets that may have a keyboard attached, can use either input: let the player choose
export function detectHybrid() {
  return (
    navigator.maxTouchPoints > 0 &&
    (Boolean(window.matchMedia?.('(any-pointer: fine)')?.matches) ||
      Math.min(window.screen.width, window.screen.height) >= 600)
  );
}
