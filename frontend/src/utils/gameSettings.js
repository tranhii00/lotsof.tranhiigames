// The match settings I chose last for each game, so a new room starts with them. The server checks every value.
const KEY = 'dtm_game_settings';

export function loadGameSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
  } catch {
    return {};
  }
}

/** Skills and shoes (picks) belong to the people of one room, so they stay out. */
export function saveGameSettings(gameType, { picks: _picks, ...settings }) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...loadGameSettings(), [gameType]: settings }));
  } catch {
    // Not remembered, that is all
  }
}
