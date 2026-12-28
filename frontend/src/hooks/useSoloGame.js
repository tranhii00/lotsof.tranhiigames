import { useCallback, useEffect, useRef, useState } from 'react';
import { SOLO_GAMES } from '../constants';

const current = () => SOLO_GAMES.find((s) => s.hash === window.location.hash)?.id || null;

/**
 * Single-player games live at their own #address: reloading stays in the game, and the phone's Back button returns to
 * where it was started. The room stays open meanwhile; only a match with the others (`matchOn`) ends the game.
 */
export function useSoloGame(matchOn) {
  const [game, setGame] = useState(current);
  const startedHere = useRef(false);
  const goingBack = useRef(false);

  const close = useCallback(() => {
    window.history.replaceState({}, '', window.location.pathname + window.location.search);
    startedHere.current = false;
    setGame(null);
  }, []);

  useEffect(() => {
    const sync = () => {
      goingBack.current = false;
      setGame(current());
      if (!current()) startedHere.current = false;
    };
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);

  useEffect(() => {
    if (matchOn && game) close();
  }, [matchOn, game, close]);

  const start = useCallback((id) => {
    startedHere.current = true;
    window.location.hash = SOLO_GAMES.find((s) => s.id === id).hash;
  }, []);

  const exit = useCallback(() => {
    if (goingBack.current) return; // back() takes a moment: a double click would go back twice and leave the site
    if (startedHere.current) {
      goingBack.current = true;
      window.history.back();
    } else {
      close(); // Opened or reloaded at the game's address: the page before this one may be another site
    }
  }, [close]);

  return { game: matchOn ? null : game, start, exit };
}
