// Rooms visited on this device, newest first, so people can go back without asking for the code again
const KEY = 'dtm_rooms';
const MAX_ROOMS = 5;

export function loadRecentRooms() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    if (!Array.isArray(saved)) return [];
    return saved
      .filter((r) => /^[A-Z0-9]{6}$/.test(r?.id))
      .map((r) => ({ id: r.id, at: Number(r.at) || 0, names: Array.isArray(r.names) ? r.names.map(String) : [] }))
      .slice(0, MAX_ROOMS);
  } catch {
    return [];
  }
}

function save(rooms) {
  try {
    localStorage.setItem(KEY, JSON.stringify(rooms.slice(0, MAX_ROOMS)));
  } catch {
    // Private mode or blocked storage: the game still works, it just won't remember
  }
}

/** names: the other people met there. An empty list keeps the names from before. */
export function rememberRoom(id, names) {
  const rooms = loadRecentRooms();
  const known = rooms.find((r) => r.id === id)?.names || [];
  save([{ id, at: Date.now(), names: names.length > 0 ? names : known }, ...rooms.filter((r) => r.id !== id)]);
}

export function forgetRoom(id) {
  save(loadRecentRooms().filter((r) => r.id !== id));
}
