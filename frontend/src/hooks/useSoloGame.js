import { useCallback, useEffect, useRef, useState } from 'react';

const GAMES = { '#2048': '2048', '#bancung': 'archers', '#denkeoquan': 'lantern', '#kem': 'kem', '#cothu': 'jungle' };
const current = () => GAMES[window.location.hash] || null;

/**
 * Single-player games live at their own #address: reloading stays in the game, and the phone's Back button returns to the menu.
 * `inRoom`: a room always comes first, and leaving it must lead to the menu, so the address is cleaned there.
 */
export function useSoloGame(inRoom) {
  const [game, setGame] = useState(current);
  const cameFromMenu = useRef(false);
  const goingBack = useRef(false);

  const close = useCallback(() => {
    window.history.replaceState({}, '', window.location.pathname + window.location.search);
    cameFromMenu.current = false;
    setGame(null);
  }, []);

  useEffect(() => {
    const sync = () => {
      goingBack.current = false;
      setGame(current());
      if (!current()) cameFromMenu.current = false;
    };
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);

  useEffect(() => {
    if (inRoom && game) close();
  }, [inRoom, game, close]);

  const start = useCallback((id) => {
    cameFromMenu.current = true;
    window.location.hash = Object.keys(GAMES).find((hash) => GAMES[hash] === id);
  }, []);

  const exit = useCallback(() => {
    if (goingBack.current) return; // back() takes a moment: a double click would go back twice and leave the site
    if (cameFromMenu.current) {
      goingBack.current = true;
      window.history.back();
    } else {
      close(); // Opened or reloaded at the game's address: the page before this one may be another site
    }
  }, [close]);

  return { game: inRoom ? null : game, start, exit };
}
