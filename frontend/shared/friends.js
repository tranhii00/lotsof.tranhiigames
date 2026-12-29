// Friends and dates to play: what the page and the server both have to know.
export const FRIENDS_ROOM = 'friends'; // Stands in a ticket where otherwise the code of a room is

export const MAX_FRIENDS = 100;
export const MAX_ASKS = 50; // Requests of mine nobody has answered yet
export const MAX_PLANS = 10; // Dates one person has open
export const MAX_GUESTS = 11; // People asked to one date: a room holds four players and four spectators

export const INVITE_GAP_MS = 15_000; // The same friend is not called more often than this
export const INVITE_LIFE_MS = 10 * 60_000; // Later than this an invite is old news

export const PLAN_AHEAD_MS = 60 * 86_400_000;
export const PLAN_SOON_MS = 10 * 60_000; // The first reminder
export const PLAN_OPEN_MS = 15 * 60_000; // From here on the room of a date can be opened
export const PLAN_KEEP_MS = 3 * 3_600_000; // After its time a date disappears

export const isPub = (pub) => typeof pub === 'string' && /^[\w-]{12}$/.test(pub);
export const isRoomCode = (room) => typeof room === 'string' && /^[A-Z0-9]{6}$/.test(room);
