import { createContext, useContext } from 'react';

/** Who is in the room and what I may do there; shared by every screen inside a room. */
export const RoomContext = createContext({
  roomId: '', // Empty while the room only exists on this device
  inside: false,
  me: '',
  players: [],
  spectators: [],
  awayIds: [],
  isHost: false,
  spectating: false,
  locked: false,
  sides: null, // { [playerId]: 'A' | 'B' } while people play in teams
  wishes: {}, // { [playerId]: the game this guest asked the host for }
  game: '', // The chosen game, or the name of the screen
  seat: null, // For spectators only: { free, now, wanted }
  limit: 0, // Seats of the chosen game, or of the lobby
  actions: {},
});

export const useRoom = () => useContext(RoomContext);
