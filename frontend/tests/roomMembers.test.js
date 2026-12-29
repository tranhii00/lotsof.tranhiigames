import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  EVENTS,
  GAME_TYPES,
  MAX_MEMBERS,
  RECONNECT_GRACE_MS,
  RESULT_CHOICE_MS,
} from '../shared/protocol.js';
import { TEAMS, alternateTeams, balanceTeams, pickTeam, teamProblem, usesTeams } from '../shared/teams.js';
import { createRoom } from './roomHarness.js';

const TOKEN_EVENTS = [EVENTS.ROOM_CREATED, EVENTS.ROOM_READY, EVENTS.ROOM_STATE_SYNC];
const tokenOf = (ws) => ws.log.filter((m) => TOKEN_EVENTS.includes(m.event) && m.payload.sessionToken).at(-1).payload.sessionToken;
const members = (ws) => ws.last(EVENTS.ROOM_MEMBERS);

/** Room with players a, b, c... in the lobby. */
async function lobby(ids) {
  const env = createRoom();
  const ws = {};
  for (const id of ids) {
    ws[id] = await env.connect(id, id === ids[0] ? EVENTS.CREATE_ROOM : EVENTS.JOIN_ROOM, { playerName: id.toUpperCase() });
  }
  const join = (id) => env.connect(id, EVENTS.JOIN_ROOM, { playerName: id.toUpperCase() });
  const state = () => env.room.loadRoom();
  return { ...env, ws, join, state };
}

async function play(ids, gameType, settings) {
  const env = await lobby(ids);
  await env.ws.a.emit(EVENTS.SELECT_GAME, { gameType });
  if (settings) await env.ws.a.emit(EVENTS.UPDATE_SETTINGS, { gameType, settings });
  for (const id of ids) await env.ws[id].emit(EVENTS.PLAYER_READY);
  await env.advance(2_500);
  expect(env.state().status).toBe('playing');
  return env;
}

beforeEach(() => vi.useFakeTimers({ toFake: ['Date'] }));
afterEach(() => vi.useRealTimers());

describe('A new name or character from the profile', () => {
  const change = (ws, playerName, id) => ws.emit(EVENTS.SET_PROFILE, { playerName, avatar: { id } });

  it('is seen by everybody in the room, whoever changes it', async () => {
    const { ws, state } = await lobby(['a', 'b', 'c']);
    await change(ws.b, 'Bé Na', 'bee');
    expect(state().players.b).toMatchObject({ name: 'Bé Na', avatar: { id: 'bee' } });
    expect(members(ws.c).players.b).toMatchObject({ name: 'Bé Na', avatar: { id: 'bee' } });
  });

  it('does not take the character of somebody else', async () => {
    const { ws, state } = await lobby(['a', 'b']);
    const [mine, theirs] = [state().players.b.avatar.id, state().players.a.avatar.id];
    expect(mine).not.toBe(theirs);
    await change(ws.b, 'Bé Na', theirs);
    expect(state().players.b).toMatchObject({ name: 'Bé Na', avatar: { id: mine } });
  });

  it('needs a name, and waits while a match is running', async () => {
    const { ws, state } = await play(['a', 'b'], GAME_TYPES.CARO);
    await change(ws.b, 'Bé Na', 'bee');
    expect(state().players.b.name).toBe('B');
    const other = await lobby(['a', 'b']);
    await change(other.ws.b, '   ', 'bee');
    expect(other.state().players.b.name).toBe('B');
  });
});

describe('Host powers', () => {
  it('removes somebody, who is told and cannot resume', async () => {
    const { ws, state, connect } = await lobby(['a', 'b', 'c']);
    const token = tokenOf(ws.c);
    await ws.a.emit(EVENTS.KICK_MEMBER, { id: 'c' });
    expect(ws.c.last(EVENTS.REMOVED_FROM_ROOM)).toMatchObject({ reason: 'kicked', roomId: 'ROOM01' });
    expect(Object.keys(state().players)).toEqual(['a', 'b']);
    expect(ws.b.last(EVENTS.PLAYER_LEFT)).toMatchObject({ clientId: 'c', reason: 'kicked' });
    const back = await connect('c', EVENTS.RESUME_ROOM, { sessionToken: token });
    expect(back.last(EVENTS.JOIN_ERROR)).toBeTruthy();
  });

  it('works for the host alone, and never on themselves', async () => {
    const { ws, state } = await lobby(['a', 'b', 'c']);
    await ws.b.emit(EVENTS.KICK_MEMBER, { id: 'c' });
    await ws.b.emit(EVENTS.TRANSFER_HOST, { id: 'b' });
    await ws.b.emit(EVENTS.LOCK_ROOM, { locked: true });
    await ws.a.emit(EVENTS.KICK_MEMBER, { id: 'a' });
    await ws.a.emit(EVENTS.TRANSFER_HOST, { id: '__proto__' });
    expect(Object.keys(state().players)).toEqual(['a', 'b', 'c']);
    expect(state().players.a.role).toBe('host');
    expect(state().locked).toBeFalsy();
  });

  it('hands the room over', async () => {
    const { ws, state } = await lobby(['a', 'b']);
    await ws.a.emit(EVENTS.TRANSFER_HOST, { id: 'b' });
    expect(members(ws.a).hostId).toBe('b');
    expect(Object.values(state().players).filter((p) => p.role === 'host')).toHaveLength(1);
    await ws.a.emit(EVENTS.KICK_MEMBER, { id: 'b' });
    expect(Object.keys(state().players)).toHaveLength(2);
  });

  it('locks the door for newcomers but not for somebody reconnecting', async () => {
    const { ws, join, connect } = await lobby(['a', 'b']);
    const token = tokenOf(ws.b);
    await ws.a.emit(EVENTS.LOCK_ROOM, { locked: true });
    expect((await join('c')).last(EVENTS.JOIN_ERROR)).toMatch(/khóa/);
    await ws.b.drop();
    expect((await connect('b', EVENTS.RESUME_ROOM, { sessionToken: token })).last(EVENTS.ROOM_STATE_SYNC).locked).toBe(true);
    await ws.a.emit(EVENTS.LOCK_ROOM, { locked: false });
    expect((await join('c')).last(EVENTS.ROOM_READY)).toBeTruthy();
  });

  it('goes to somebody who is connected when the host leaves', async () => {
    const { ws, state } = await lobby(['a', 'b', 'c']);
    await ws.b.drop();
    await ws.a.emit(EVENTS.LEAVE_ROOM);
    expect(state().players.c.role).toBe('host');
  });
});

describe('Leaving and coming back', () => {
  it('keeps the room open for the one who stays, and lets the other return with the score', async () => {
    const { ws, state, join } = await play(['a', 'b'], GAME_TYPES.CARO);
    await ws.a.emit(EVENTS.FORFEIT_GAME);
    expect(state().players.b.score).toBe(1);
    await ws.b.emit(EVENTS.LEAVE_ROOM);
    expect(ws.a.last(EVENTS.RETURNED_TO_LOBBY)).toMatchObject({ alone: true, hostId: 'a' });
    expect(state().status).toBe('waiting');

    const back = await join('b');
    expect(back.last(EVENTS.ROOM_READY).players.b.score).toBe(1);
    expect(state().status).toBe('lobby');
  });

  it('ends a running two-player match without leaving timers of it behind', async () => {
    const { ws, state, advance } = await play(['a', 'b'], GAME_TYPES.CARO);
    await ws.a.emit(EVENTS.LEAVE_ROOM);
    expect(state()).toMatchObject({ status: 'waiting', gameState: null, selectedGame: null });
    await advance(60_000);
    expect(state().status).toBe('waiting');
  });

  it('frees the room when everybody is gone', async () => {
    const { room, ws, state } = await lobby(['a', 'b']);
    expect(await room.describe()).toMatchObject({ players: 2, status: 'lobby', locked: false });
    await ws.a.emit(EVENTS.LEAVE_ROOM);
    await ws.b.emit(EVENTS.LEAVE_ROOM);
    expect(state()).toBeNull();
    expect(await room.describe()).toBeNull();
    expect(await room.isAvailable()).toBe(true);
  });
});

describe('Watching', () => {
  it('shows a running match to a newcomer, who cannot act in it', async () => {
    const { state, join } = await play(['a', 'b'], GAME_TYPES.CARO);
    const c = await join('c');
    const sync = c.last(EVENTS.ROOM_STATE_SYNC);
    expect(sync).toMatchObject({ status: 'playing', selectedGame: 'caro', joined: true });
    expect(sync.sessionToken).toBeTruthy();
    expect(Object.keys(sync.spectators)).toEqual(['c']);
    for (const [event, payload] of [
      [EVENTS.MAKE_MOVE, { r: 7, c: 7 }],
      [EVENTS.FORFEIT_GAME],
      [EVENTS.REQUEST_REMATCH],
      [EVENTS.KICK_MEMBER, { id: 'a' }],
    ]) await c.emit(event, payload);
    expect(state().status).toBe('playing');
    expect(state().gameState.board.flat().every((x) => !x)).toBe(true);
    expect(Object.keys(state().players)).toEqual(['a', 'b']);
  });

  it('sees moves and chat, and survives F5', async () => {
    const { ws, join, connect, state } = await play(['a', 'b'], GAME_TYPES.CARO);
    const c = await join('c');
    const first = state().gameState.xPlayerId;
    await ws[first].emit(EVENTS.MAKE_MOVE, { r: 7, c: 7 });
    expect(c.last(EVENTS.MOVE_MADE)).toMatchObject({ r: 7, c: 7 });
    await c.emit(EVENTS.CHAT_MSG, { message: 'hay quá' });
    expect(ws.a.last(EVENTS.CHAT_MSG)).toMatchObject({ sender: 'C', message: 'hay quá' });
    const token = tokenOf(c);
    await c.drop();
    const back = await connect('c', EVENTS.RESUME_ROOM, { sessionToken: token });
    expect(back.last(EVENTS.ROOM_STATE_SYNC).gameSnapshot.board[7][7]).toBeTruthy();
    expect(ws.a.last(EVENTS.OPPONENT_RECONNECTING)).toBeUndefined();
  });

  it('never learns the hidden letter or the cards of a player', async () => {
    const { ws, join, state } = await play(['a', 'b'], GAME_TYPES.ENGLISH_WORD_BUILDER);
    await ws[state().gameState.firstLetterPlayerId].emit(EVENTS.EWB_SUBMIT_LETTER, { letter: 'q' });
    await ws[state().gameState.lastLetterPlayerId].emit(EVENTS.EWB_SUBMIT_LETTER, { letter: '' });
    const c = await join('c');
    expect(c.last(EVENTS.ROOM_STATE_SYNC).gameSnapshot).toMatchObject({ myLetter: '', firstLetter: '', lastLetter: '' });

    const pool = await play(['a', 'b'], GAME_TYPES.POOL, { mode: 'cards' });
    const d = await pool.join('d');
    expect(d.last(EVENTS.ROOM_STATE_SYNC).gameSnapshot.view.hand ?? []).toEqual([]);
  });

  it('gets a seat in the menu when the match is over', async () => {
    const { ws, join, state } = await play(['a', 'b'], GAME_TYPES.CARO);
    const c = await join('c');
    await ws.a.emit(EVENTS.FORFEIT_GAME);
    await ws.a.emit(EVENTS.REQUEST_LOBBY);
    await ws.b.emit(EVENTS.REQUEST_LOBBY);
    expect(state().status).toBe('lobby');
    expect(Object.keys(state().players)).toEqual(['a', 'b', 'c']);
    expect(c.last(EVENTS.RETURNED_TO_LOBBY)).toMatchObject({ alone: false });
  });

  it('joins the teams of the next round when asked for a seat', async () => {
    const { ws, join, state } = await play(['a', 'b'], GAME_TYPES.HEAD_SOCCER);
    const c = await join('c');
    await join('d');
    await c.emit(EVENTS.TAKE_SEAT, { wants: true });
    expect(members(ws.a).spectators.c.wantsSeat).toBe(true);
    await ws.a.emit(EVENTS.FORFEIT_GAME);
    await ws.a.emit(EVENTS.REQUEST_REMATCH);
    await ws.b.emit(EVENTS.REQUEST_REMATCH);
    expect(state()).toMatchObject({ status: 'rules_ready', selectedGame: 'head_soccer' });
    expect(Object.keys(state().players)).toEqual(['a', 'b', 'c']);
    expect(TEAMS).toContain(state().teams.c);
    expect(Object.keys(state().spectators)).toEqual(['d']);
  });

  it('takes a free seat at once on the rules screen, and everybody confirms again', async () => {
    const { ws, join, state } = await lobby(['a', 'b']);
    await ws.a.emit(EVENTS.SELECT_GAME, { gameType: GAME_TYPES.SUMO_ARENA });
    await ws.a.emit(EVENTS.PLAYER_READY);
    const c = await join('c');
    expect(c.last(EVENTS.ROOM_STATE_SYNC)).toMatchObject({ status: 'rules_ready', joined: true });
    expect(Object.keys(state().players)).toEqual(['a', 'b', 'c']);
    expect(state().readyStatus).toEqual({ a: false, b: false, c: false });
  });

  it('has a limited number of places', async () => {
    const { join } = await play(['a', 'b'], GAME_TYPES.CARO);
    for (let i = 2; i < MAX_MEMBERS; i++) expect((await join(`s${i}`)).last(EVENTS.JOIN_ERROR)).toBeUndefined();
    expect((await join('late')).last(EVENTS.JOIN_ERROR)).toMatch(/đủ/);
  });

  it('takes over the room when both players leave', async () => {
    const { ws, join, state } = await play(['a', 'b'], GAME_TYPES.CARO);
    const c = await join('c');
    await ws.a.emit(EVENTS.LEAVE_ROOM);
    expect(state().status).toBe('lobby');
    await ws.b.emit(EVENTS.LEAVE_ROOM);
    expect(c.last(EVENTS.RETURNED_TO_LOBBY)).toMatchObject({ alone: true, hostId: 'c' });
  });

  it('becomes the host when coming back to a room whose players left meanwhile', async () => {
    const { ws, join, connect, state, advance } = await play(['a', 'b'], GAME_TYPES.CARO);
    const c = await join('c');
    const token = tokenOf(c);
    await c.drop();
    await ws.a.emit(EVENTS.LEAVE_ROOM);
    await ws.b.emit(EVENTS.LEAVE_ROOM);
    const back = await connect('c', EVENTS.RESUME_ROOM, { sessionToken: token });
    expect(back.last(EVENTS.ROOM_STATE_SYNC)).toMatchObject({ status: 'waiting', hostId: 'c' });
    await back.drop();
    await advance(10 * 60_000);
    expect(state()).toBeNull();
  });
});

describe('Ten seconds to choose', () => {
  const over = async (ids = ['a', 'b'], game = GAME_TYPES.CARO) => {
    const env = await play(ids, game);
    for (const id of ids.slice(1)) await env.ws[id].emit(EVENTS.FORFEIT_GAME);
    expect(env.state().status).toBe('finished');
    return env;
  };

  it('starts after the result is on screen', async () => {
    const { ws, state } = await over();
    const { msLeft, votes } = ws.a.last(EVENTS.CHOICE_UPDATE);
    expect(votes).toEqual({});
    expect(msLeft).toBeGreaterThanOrEqual(RESULT_CHOICE_MS);
    expect(msLeft).toBeLessThanOrEqual(RESULT_CHOICE_MS + 1_600);
    expect(state().choice.endsAt - Date.now()).toBe(msLeft);
  });

  it('plays again as soon as everybody wants to', async () => {
    const { ws, state, advance } = await over();
    await ws.a.emit(EVENTS.REQUEST_REMATCH);
    expect(ws.b.last(EVENTS.CHOICE_UPDATE).votes).toEqual({ a: 'rematch' });
    await ws.b.emit(EVENTS.REQUEST_REMATCH);
    expect(state().status).toBe('countdown');
    await advance(2_500);
    expect(state().status).toBe('playing');
    await advance(10_000);
    expect(Object.keys(state().players)).toEqual(['a', 'b']);
  });

  it('lets people change their mind', async () => {
    const { ws, state } = await over();
    await ws.a.emit(EVENTS.REQUEST_REMATCH);
    await ws.a.emit(EVENTS.REQUEST_LOBBY);
    await ws.b.emit(EVENTS.REQUEST_LOBBY);
    expect(state().status).toBe('lobby');
  });

  it('keeps whoever did not choose; two people go back to the menu, led by the one who is there', async () => {
    const { ws, state, advance } = await over();
    await ws.b.emit(EVENTS.REQUEST_REMATCH);
    await advance(RESULT_CHOICE_MS + 2_000);
    expect(ws.a.last(EVENTS.REMOVED_FROM_ROOM)).toBeUndefined();
    expect(ws.a.last(EVENTS.RETURNED_TO_LOBBY)).toMatchObject({ alone: false, hostId: 'b' });
    expect(state().status).toBe('lobby');
    expect(Object.keys(state().players)).toEqual(['a', 'b']);
    expect(state().players.a.role).toBe('guest');
  });

  it('goes on with those who chose, by majority, while the late one watches with a right to come back', async () => {
    const env = await over(['a', 'b', 'c', 'd'], GAME_TYPES.SUMO_ARENA);
    await env.ws.a.emit(EVENTS.REQUEST_REMATCH);
    await env.ws.b.emit(EVENTS.REQUEST_REMATCH);
    await env.ws.c.emit(EVENTS.REQUEST_LOBBY);
    await env.advance(RESULT_CHOICE_MS + 2_000);
    expect(env.state().status).toBe('countdown');
    expect(Object.keys(env.state().players)).toEqual(['a', 'b', 'c']);
    expect(env.state().spectators.d).toMatchObject({ name: 'D', wantsSeat: false });
    expect(env.ws.d.last(EVENTS.REMOVED_FROM_ROOM)).toBeUndefined();
    await env.advance(2_500);
    expect(env.ws.d.last(EVENTS.GAME_STARTED)).toBeTruthy();
    expect(env.state().gameState.scores?.d).toBeUndefined();
    await env.ws.d.emit(EVENTS.TAKE_SEAT, { wants: true });
    expect(env.state().spectators.d.wantsSeat).toBe(true);
  });

  it('hands the room on when the host is the one who did not choose, and a lost connection keeps its time to return', async () => {
    const env = await over(['a', 'b', 'c'], GAME_TYPES.SUMO_ARENA);
    const token = tokenOf(env.ws.a);
    await env.advance(8_000);
    await env.ws.a.drop();
    await env.ws.b.emit(EVENTS.REQUEST_REMATCH);
    await env.ws.c.emit(EVENTS.REQUEST_REMATCH);
    await env.advance(5_000);
    expect(env.state().status).not.toBe('finished');
    expect(env.state().players.b.role).toBe('host');
    expect(env.state().spectators.a).toBeTruthy();
    expect(env.ws.b.last(EVENTS.OPPONENT_RECONNECTED)).toMatchObject({ clientId: 'a' }); // No "waiting for A" on the screen
    const back = await env.connect('a', EVENTS.RESUME_ROOM, { sessionToken: token });
    expect(back.last(EVENTS.ROOM_STATE_SYNC).spectators.a).toBeTruthy();
  });

  it('opens the menu on a tie', async () => {
    const { ws, state, advance } = await over();
    await ws.a.emit(EVENTS.REQUEST_REMATCH);
    await ws.b.emit(EVENTS.REQUEST_LOBBY);
    await advance(RESULT_CHOICE_MS + 2_000);
    expect(state().status).toBe('lobby');
    expect(Object.keys(state().players)).toEqual(['a', 'b']);
  });

  it('brings everybody to the menu when nobody chose, with the same host', async () => {
    const { room, state, advance } = await over();
    await advance(RESULT_CHOICE_MS + 2_000);
    expect(state()).toMatchObject({ status: 'lobby', players: { a: { role: 'host' }, b: { role: 'guest' } } });
    expect(await room.describe()).toMatchObject({ players: 2 });
  });

  it('acts at once when the only one who disagreed leaves', async () => {
    const env = await over(['a', 'b', 'c'], GAME_TYPES.SUMO_ARENA);
    await env.ws.a.emit(EVENTS.REQUEST_REMATCH);
    await env.ws.b.emit(EVENTS.REQUEST_REMATCH);
    await env.ws.c.emit(EVENTS.LEAVE_ROOM);
    expect(env.state().status).toBe('countdown');
  });

  it('restores the remaining time after F5', async () => {
    const { ws, connect, advance } = await over();
    await advance(1_000);
    const token = tokenOf(ws.a);
    await ws.a.drop();
    const back = await connect('a', EVENTS.RESUME_ROOM, { sessionToken: token });
    const { choice, finishedInfo } = back.last(EVENTS.ROOM_STATE_SYNC);
    expect(finishedInfo.winnerId).toBe('a');
    expect(choice.msLeft).toBeLessThan(RESULT_CHOICE_MS + 1_600 - 900);
  });
});

describe('Teams', () => {
  const ids = ['a', 'b', 'c', 'd'];

  it('start balanced and keep wishes that fit', () => {
    for (let n = 2; n <= 4; n++) {
      const some = ids.slice(0, n);
      const greedy = Object.fromEntries(some.map((id) => [id, 'A']));
      expect(teamProblem(some, balanceTeams(some, greedy))).toBeNull();
    }
    expect(balanceTeams(ids, { a: 'B', d: 'B' })).toEqual({ a: 'B', b: 'A', c: 'A', d: 'B' });
  });

  it('let anybody move freely, even if the sides are uneven for a moment', () => {
    const teams = pickTeam(ids, balanceTeams(ids), 'b', 'A');
    expect(Object.values(teams).filter((t) => t === 'A')).toHaveLength(3);
    expect(teamProblem(ids, teams)).toMatch(/3 người/);
    expect(teamProblem(ids, pickTeam(ids, teams, 'a', 'B'))).toBeNull();
    expect(pickTeam(['a', 'b'], { a: 'A', b: 'B' }, 'a', 'B')).toEqual({ a: 'B', b: 'A' });
  });

  it('alternate at the start', () => {
    expect(alternateTeams(ids, { a: 'A', b: 'A', c: 'B', d: 'B' })).toEqual(['a', 'c', 'b', 'd']);
    expect(alternateTeams(ids, null)).toEqual(ids);
  });

  it('exist only where people choose sides', () => {
    expect(usesTeams(GAME_TYPES.HEAD_SOCCER, {}, 2)).toBe(true);
    expect(usesTeams(GAME_TYPES.POOL, { mode: 'eight' }, 2)).toBe(false);
    expect(usesTeams(GAME_TYPES.POOL, { mode: 'eight' }, 3)).toBe(true);
    expect(usesTeams(GAME_TYPES.RICOCHET_TANKS, { teamMode: '2v2' }, 4)).toBe(true);
    expect(usesTeams(GAME_TYPES.SUMO_ARENA, {}, 4)).toBe(false);
  });

  it.each([
    [GAME_TYPES.HEAD_SOCCER, {}, (gs) => Object.fromEntries(gs.roster.map((r) => [r.id, r.team]))],
    [GAME_TYPES.RICOCHET_TANKS, { teamMode: '2v2' }, (gs) => gs.teamMap],
    [GAME_TYPES.POOL, { mode: 'eight' }, (gs) => gs.match.teams],
  ])('are chosen in the room and used by %s', async (gameType, settings, teamsOf) => {
    const { ws, state, advance } = await lobby(ids);
    await ws.a.emit(EVENTS.SELECT_GAME, { gameType });
    await ws.a.emit(EVENTS.UPDATE_SETTINGS, { gameType, settings });
    const wanted = { a: 'B', b: 'A', c: 'A', d: 'B' };
    for (const id of ids) await ws[id].emit(EVENTS.PICK_TEAM, { team: wanted[id] });
    expect(state().teams).toEqual(wanted);

    // Three against one: nobody can get ready
    await ws.b.emit(EVENTS.PICK_TEAM, { team: 'B' });
    for (const id of ids) await ws[id].emit(EVENTS.PLAYER_READY);
    expect(state().status).toBe('rules_ready');
    expect(Object.values(state().readyStatus)).not.toContain(true);

    // A guest cannot move somebody else, the host can
    await ws.c.emit(EVENTS.PICK_TEAM, { team: 'A', id: 'b' });
    expect(state().teams.b).toBe('B');
    await ws.a.emit(EVENTS.PICK_TEAM, { team: 'A', id: 'b' });
    expect(state().teams).toEqual(wanted);

    for (const id of ids) await ws[id].emit(EVENTS.PLAYER_READY);
    await advance(2_500);
    expect(teamsOf(state().gameState)).toMatchObject(wanted);
  });

  it('are balanced again when somebody leaves the rules screen', async () => {
    const { ws, state } = await lobby(ids);
    await ws.a.emit(EVENTS.SELECT_GAME, { gameType: GAME_TYPES.RICOCHET_TANKS });
    await ws.a.emit(EVENTS.UPDATE_SETTINGS, { gameType: GAME_TYPES.RICOCHET_TANKS, settings: { teamMode: '2v2' } });
    await ws.d.emit(EVENTS.LEAVE_ROOM);
    expect(state().settings.ricochet_tanks.teamMode).toBe('ffa');
    expect(teamProblem(['a', 'b', 'c'], state().teams)).toBeNull();
    expect(state().teams.d).toBeUndefined();
  });
});

it('gives a dropped player who never returned the same treatment as one who left', async () => {
  const { ws, state, advance } = await lobby(['a', 'b']);
  await ws.b.drop();
  await advance(RECONNECT_GRACE_MS + 500);
  expect(state()).toMatchObject({ status: 'waiting' });
  expect(ws.a.last(EVENTS.RETURNED_TO_LOBBY).notice).toMatch(/không kết nối lại kịp/);
});
