// Who may hear whom. The server uses it before it introduces two devices, the page before it lets any sound out.
// states: { [id]: { mic, ear, micTeam?, earTeam? } }   micTeam: only for my team; earTeam: I only listen to my team
//         hand: wants to talk, but may not yet (see shareMics)
// sides:  { [id]: 'A' | 'B' | ... } while people play in teams, otherwise null (see sidesOf in teams.js)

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

// Everybody's sound goes to everybody else straight from their own device, so a big room must not have too many talkers
export const BIG_VOICE_ROOM = 7; // From so many people on, spectators only listen until the host lets them talk...
export const MAX_OPEN_MICS = 6; // ...and no more than this many talk at a time

/**
 * Decides whose microphone is open: { [id]: state }. Players go before spectators, and whoever talks already keeps talking.
 * allowed: { [id]: true } spectators the host lets talk.
 */
export function shareMics(voice, players, spectators, allowed) {
  const ids = Object.keys(voice || {});
  const wants = ids.filter((id) => voice[id].mic || voice[id].hand);
  let open = wants;
  if (Object.keys(players).length + Object.keys(spectators || {}).length >= BIG_VOICE_ROOM) {
    const rank = (id) => (players[id] ? 0 : 2) + (voice[id].mic ? 0 : 1);
    open = wants
      .filter((id) => players[id] || allowed?.[id])
      .sort((a, b) => rank(a) - rank(b))
      .slice(0, MAX_OPEN_MICS);
  }
  return Object.fromEntries(
    ids.map((id) => {
      const { hand, ...state } = voice[id];
      const mic = open.includes(id);
      return [id, !mic && (state.mic || hand) ? { ...state, mic, hand: true } : { ...state, mic }];
    })
  );
}

/** What the server keeps of a VOICE_STATE message, or null when both switches are off. */
export function cleanVoiceState(payload) {
  const state = { mic: payload?.mic === true, ear: payload?.ear === true };
  if (!state.mic && !state.ear) return null;
  for (const key of ['micTeam', 'earTeam']) if (payload[key] === true) state[key] = true;
  return state;
}
