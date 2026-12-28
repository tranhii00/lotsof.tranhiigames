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
  seat: null, // For spectators: { free, now, wanted }
  actions: {},
});

export const useRoom = () => useContext(RoomContext);
