// Computes the sounds of Cờ Thú: up to half a second of work each, far too long for the page itself
import { effectOf, voiceOf } from '../utils/jungleVoices.js';

self.onmessage = ({ data: { names, rate } }) => {
  for (const name of names) {
    const samples = typeof name === 'number' ? voiceOf(name, rate) : effectOf(name, rate);
    self.postMessage({ name, samples }, [samples.buffer]);
  }
  self.close();
};
