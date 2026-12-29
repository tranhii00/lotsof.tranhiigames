import { useEffect } from 'react';

export const ROOM_BACK = 'dtm-room-back';

const inGuard = () => Boolean(window.history.state?.room);

/**
 * The phone's Back button in a room asks whether to leave (GameShell) and never closes the site. For that a room gets an
 * entry of its own in the history. Single-player games have theirs too, at their #address: see useSoloGame.
 */
export function useRoomBack(inside) {
  useEffect(() => {
    if (!inside) return undefined;
    const guard = () => {
      if (!inGuard() && !window.location.hash) window.history.pushState({ room: true }, '');
    };
    const onPop = () => {
      if (inGuard() || window.location.hash) return; // Out of a game, back into the room
      guard();
      window.dispatchEvent(new Event(ROOM_BACK));
    };
    guard();
    window.addEventListener('popstate', onPop);
    return () => {
      window.removeEventListener('popstate', onPop);
      if (inGuard()) window.history.back(); // Outside again: the next Back is not for a room that is gone
    };
  }, [inside]);
}
