import { useEffect, useMemo, useRef } from 'react';
import { BOT_LEVELS, botMove } from '../../shared/wallBot.js';

const PATIENCE_MS = 9_000; // Far more than the slowest opponent needs

/** Asks the worker for a move; without workers a quick look on the page has to do. Only the newest question is answered. */
export function useWallBrain() {
  const brain = useRef({ id: 0, worker: null, timer: 0 });
  useEffect(() => {
    const b = brain.current;
    return () => {
      b.id += 1;
      clearTimeout(b.timer);
      b.worker?.terminate();
      b.worker = null;
    };
  }, []);
  return useMemo(() => {
    const b = brain.current;
    return {
      ask(match, level) {
        b.id += 1;
        clearTimeout(b.timer); // The patience for the last question must not end the work on this one
        const { id } = b;
        return new Promise((done) => {
          const quick = () => {
            if (b.id !== id) return;
            clearTimeout(b.timer);
            b.worker?.terminate();
            b.worker = null;
            done(botMove(match, { ...BOT_LEVELS[level], ms: 120 }));
          };
          try {
            b.worker ||= new Worker(new URL('../workers/wallBrain.js', import.meta.url), { type: 'module' });
            b.worker.onmessage = ({ data }) => {
              if (data.id !== id || b.id !== id) return;
              clearTimeout(b.timer);
              done(data.move);
            };
            b.worker.onerror = quick;
            b.timer = setTimeout(quick, PATIENCE_MS);
            b.worker.postMessage({ id, match, level });
          } catch {
            quick();
          }
        });
      },
      cancel() {
        b.id += 1;
        clearTimeout(b.timer);
      },
    };
  }, []);
}
