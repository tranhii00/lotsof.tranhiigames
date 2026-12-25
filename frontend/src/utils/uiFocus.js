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
