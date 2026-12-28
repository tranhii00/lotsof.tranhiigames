// Whoever walks through the buttons with Tab presses them with Space or Enter; games leave those two keys alone then
let tabbed = false;
if (typeof window !== 'undefined') {
  window.addEventListener('keydown', (e) => e.key === 'Tab' && (tabbed = true), true);
  window.addEventListener('pointerdown', () => (tabbed = false), true);
}
export const usesKeyboard = () => tabbed;
export const pressesButton = (e) => tabbed && (e.code === 'Space' || e.code === 'Enter') && document.activeElement?.tagName === 'BUTTON';

// True when a key press belongs to the chat box or an open dialog instead of the arena
export function isUiFocused() {
  const el = document.activeElement;
  if (!el) return false;
  return (
    el.tagName === 'INPUT' ||
    el.tagName === 'TEXTAREA' ||
    el.isContentEditable ||
    Boolean(document.querySelector('[role="dialog"]'))
  );
}
