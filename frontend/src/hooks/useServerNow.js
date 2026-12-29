import { useEffect, useReducer } from 'react';
import { serverNow } from '../utils/friends';

/** The time of the server, looked at again every few seconds: near enough for dates and reminders. */
export function useServerNow(everyMs = 10_000) {
  const [, again] = useReducer((n) => n + 1, 0);
  useEffect(() => {
    const timer = setInterval(again, everyMs);
    return () => clearInterval(timer);
  }, [everyMs]);
  return serverNow();
}
