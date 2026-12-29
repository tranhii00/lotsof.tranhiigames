import { GAME_META, MAX_PLAYERS } from '../constants';

/**
 * Can a spectator get a seat? The server decides; this only picks the right button.
 * now: the seat is taken at once, otherwise from the next round on.
 */
export function seatFor({ screen, rulesGameType, players, spectators }, myId) {
  const game = screen === 'rules_ready' ? rulesGameType : screen;
  const limit = Math.min(MAX_PLAYERS, GAME_META[game]?.maxPlayers ?? MAX_PLAYERS);
  return {
    limit,
    free: Object.keys(players).length < limit,
    now: ['waiting', 'lobby', 'rules_ready'].includes(screen),
    wanted: Boolean(spectators[myId]?.wantsSeat),
  };
}
