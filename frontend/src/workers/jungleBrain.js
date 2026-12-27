// The computer player thinks here, so that the board keeps moving meanwhile
import { chooseMove } from '../../shared/jungleAI.js';

self.onmessage = ({ data: { id, match, level } }) => {
  self.postMessage({ id, move: chooseMove(match, level) });
};
