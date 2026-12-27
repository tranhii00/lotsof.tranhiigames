import { useCallback, useEffect, useRef, useState } from 'react';

const HASH = '#2048';
const isOpen = () => window.location.hash === HASH;

/**
 * Single-player 2048 lives at #2048: reloading stays in it, and the phone's Back button returns to the menu.
 * `inRoom`: a room always comes first, and leaving it must lead to the menu, so the address is cleaned there.
 */
export function useSoloGame(inRoom) {
  const [open, setOpen] = useState(isOpen);
  const cameFromMenu = useRef(false);
  const goingBack = useRef(false);

  const close = useCallback(() => {
    window.history.replaceState({}, '', window.location.pathname + window.location.search);
    cameFromMenu.current = false;
    setOpen(false);
  }, []);

  useEffect(() => {
    const sync = () => {
      goingBack.current = false;
      setOpen(isOpen());
      if (!isOpen()) cameFromMenu.current = false;
    };
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);

  useEffect(() => {
    if (inRoom && open) close();
  }, [inRoom, open, close]);

  const start = useCallback(() => {
    cameFromMenu.current = true;
    window.location.hash = HASH;
  }, []);

  const exit = useCallback(() => {
    if (goingBack.current) return; // back() takes a moment: a double click would go back twice and leave the site
    if (cameFromMenu.current) {
      goingBack.current = true;
      window.history.back();
    } else {
      close(); // Opened or reloaded at #2048: the page before this one may be another site
    }
  }, [close]);

  return { open: open && !inRoom, start, exit };
}
