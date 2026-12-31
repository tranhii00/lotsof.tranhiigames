// What somebody with a page open is doing, as a short code: '' (the lobby), 'room', a game, 'watch:<game>', 'solo:<id>'.
// Only the owner of the site gets to see it.
import { GAME_META, SOLO_GAMES } from './protocol.js';

const titleOf = (game) => (Object.hasOwn(GAME_META, game) ? GAME_META[game].title : '');

/** The words for it; empty for a code that means nothing. */
export function doingText(code) {
  if (code === '') return 'Ở sảnh';
  if (code === 'room') return 'Trong phòng chờ';
  if (typeof code !== 'string') return '';
  if (code.startsWith('solo:')) {
    const solo = SOLO_GAMES.find((s) => s.id === code.slice(5));
    return solo ? `Chơi một mình ${solo.title}` : '';
  }
  if (code.startsWith('watch:')) return titleOf(code.slice(6)) && `Đang xem ${titleOf(code.slice(6))}`;
  return titleOf(code) && `Đang chơi ${titleOf(code)}`;
}

export const cleanDoing = (code) => (doingText(code) ? code : '');
