// The music steps back while somebody talks, and returns a moment after the last word.
import { bgm } from './bgm';
import { voice } from './voice';

const BACK_MS = 1200;

/** Returns the function that stops it. */
export function startDucking() {
  let timer = null;
  const look = () => {
    if (voice.snapshot().heard) {
      clearTimeout(timer);
      timer = null;
      bgm.duck(true);
    } else if (bgm.ducked && !timer) {
      timer = setTimeout(() => {
        timer = null;
        bgm.duck(false);
      }, BACK_MS);
    }
  };
  const stop = voice.subscribe(look);
  return () => {
    stop();
    clearTimeout(timer);
    bgm.duck(false);
  };
}
