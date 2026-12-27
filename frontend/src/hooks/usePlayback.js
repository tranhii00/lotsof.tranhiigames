import { useCallback, useEffect, useRef, useState } from 'react';

const HURRY = 0.3; // Speed-up while more messages are waiting

/**
 * Shows server packets { view, events } one event after the other.
 * `packets` = { list: [{ seq, view, events }], syncToken }; a new syncToken puts the newest view up at once.
 * Until then `shown` is null: a view of the last match must never meet the players of the new one.
 */
export function usePlayback({ list, syncToken }, { apply, eventMs, onEvent, onSettled }) {
  const [shown, setShown] = useState(() => ({ view: list.at(-1)?.view ?? null, token: syncToken }));
  const [busy, setBusy] = useState(false);
  const state = useRef({ view: shown.view, seq: -1, queue: [], run: 0, playing: false, syncToken: null });
  const handlers = useRef({});
  handlers.current = { apply, eventMs, onEvent, onSettled };

  const show = useCallback((view) => {
    state.current.view = view;
    setShown({ view, token: state.current.syncToken });
  }, []);

  const play = useCallback(async () => {
    const s = state.current;
    if (s.playing) return;
    s.playing = true;
    setBusy(true);
    const run = s.run;
    while (s.queue.length > 0) {
      const packet = s.queue.shift();
      for (const e of packet.events) {
        const before = s.view;
        handlers.current.onEvent?.(e, { before, final: packet.view, hurry: s.queue.length > 0 });
        show(handlers.current.apply(before, e, packet.view));
        const ms = document.hidden ? 0 : handlers.current.eventMs(e) * (s.queue.length > 0 ? HURRY : 1);
        if (ms > 0) await new Promise((done) => setTimeout(done, ms));
        if (run !== s.run) return; // Replaced by a fresh state, or the page is gone
      }
      show(packet.view);
      handlers.current.onSettled?.(packet.view);
    }
    s.playing = false;
    setBusy(false);
  }, [show]);

  useEffect(() => {
    const s = state.current;
    const newest = list.at(-1);
    if (s.syncToken !== syncToken) {
      s.syncToken = syncToken;
      s.run += 1;
      s.queue = [];
      s.playing = false;
      s.seq = newest?.seq ?? -1;
      setBusy(false);
      show(newest?.view ?? null);
      return;
    }
    const fresh = list.filter((p) => p.seq > s.seq);
    if (fresh.length === 0) return;
    s.seq = newest.seq;
    s.queue.push(...fresh);
    play();
  }, [list, syncToken, play, show]);

  useEffect(() => {
    const s = state.current;
    return () => {
      s.run += 1;
      s.playing = false;
    };
  }, []);

  return { shown: shown.token === syncToken ? shown.view : null, busy };
}
