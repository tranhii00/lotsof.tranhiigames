// Who may hear whom. The server uses it before it introduces two devices, the page before it lets any sound out.
// states: { [id]: { mic, ear, micTeam?, earTeam? } }   micTeam: only for my team; earTeam: I only listen to my team
// sides:  { [id]: 'A' | 'B' } while people play in teams, otherwise null (see sidesOf in teams.js)

/** Does the voice of `from` reach `to`? Whoever has no team talks to and hears the whole room. */
export function reaches(states, sides, from, to) {
  const [talker, listener] = [states?.[from], states?.[to]];
  if (!talker?.mic || !listener?.ear) return false;
  const [mine, yours] = [sides?.[from], sides?.[to]];
  if (mine && mine === yours) return true;
  return !(talker.micTeam && mine) && !(listener.earTeam && yours);
}

/** Do these two devices need a connection? */
export const meet = (states, sides, a, b) => reaches(states, sides, a, b) || reaches(states, sides, b, a);

/** What the server keeps of a VOICE_STATE message, or null when both switches are off. */
export function cleanVoiceState(payload) {
  const state = { mic: payload?.mic === true, ear: payload?.ear === true };
  if (!state.mic && !state.ear) return null;
  for (const key of ['micTeam', 'earTeam']) if (payload[key] === true) state[key] = true;
  return state;
}
