// The computer players think here, so the picture never stutters.
import { botMove } from '../../shared/wallBot.js';

onmessage = ({ data: { id, match, level } }) => postMessage({ id, move: botMove(match, level) });
