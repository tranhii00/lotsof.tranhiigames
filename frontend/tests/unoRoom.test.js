import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EVENTS, GAME_TYPES } from '../shared/protocol.js';
import { canPlay, cardOf } from '../shared/unoRules.js';
import { createRoom } from './roomHarness.js';

const LONG = 120_000;
const TOKEN_EVENTS = [EVENTS.ROOM_CREATED, EVENTS.ROOM_READY, EVENTS.ROOM_STATE_SYNC];
const tokenOf = (ws) => ws.log.filter((m) => TOKEN_EVENTS.includes(m.event) && m.payload.sessionToken).at(-1).payload.sessionToken;
const view = (ws) => ws.last(EVENTS.UNO_STATE).view;

async function play(ids, settings = {}) {
  const env = createRoom();
  const ws = {};
  for (const id of ids) {
    ws[id] = await env.connect(id, id === ids[0] ? EVENTS.CREATE_ROOM : EVENTS.JOIN_ROOM, { playerName: id.toUpperCase() });
  }
  await ws.a.emit(EVENTS.SELECT_GAME, { gameType: GAME_TYPES.UNO });
  await ws.a.emit(EVENTS.UPDATE_SETTINGS, { gameType: GAME_TYPES.UNO, settings });
  for (const id of ids) await ws[id].emit(EVENTS.PLAYER_READY);
  await env.advance(2_500);
  const state = () => env.room.loadRoom();
  expect(state().status).toBe('playing');
  return { ...env, ws, state, match: () => state().gameState.match, act: (id, a) => ws[id].emit(EVENTS.UNO_ACTION, a) };
}

/** Everything a client ever received must keep the other hands secret. */
function expectSecret(ws, me, hands) {
  for (const { event, payload } of ws.log.filter((m) => m.event === EVENTS.UNO_STATE)) {
    if (payload.view.result) continue; // Hands are open after a hand
    expect(payload.view.deck, event).toBeUndefined();
    expect(payload.view.hands, event).toBeUndefined();
  }
  const last = view(ws);
  expect(last.hand).toEqual(me ? hands[me] : []);
  expect(last.counts).toEqual(Object.fromEntries(Object.entries(hands).map(([id, h]) => [id, h.length])));
}

beforeEach(() => vi.useFakeTimers({ toFake: ['Date'] }));
afterEach(() => vi.useRealTimers());

describe('UNO in a room', () => {
  it('shows every player only their own cards, and a spectator none', async () => {
    const env = await play(['a', 'b', 'c']);
    env.ws.z = await env.connect('z', EVENTS.JOIN_ROOM, { playerName: 'Z' });
    const turn = env.match().turn;
    await env.act(turn, { t: 'draw' });
    const { hands } = env.match();
    for (const id of ['a', 'b', 'c']) expectSecret(env.ws[id], id, hands);
    expectSecret(env.ws.z, null, hands);
    // Somebody else's drawn card is only a number of cards
    const other = ['a', 'b', 'c'].find((id) => id !== turn);
    const drawn = env.ws[other].last(EVENTS.UNO_STATE).events.find((e) => e.t === 'draw');
    expect(drawn).toEqual({ t: 'draw', by: turn, n: 1, why: 'turn' });
  });

  it('refuses a move out of turn, junk, and a spectator, and only tells the sender', async () => {
    const env = await play(['a', 'b']);
    env.ws.z = await env.connect('z', EVENTS.JOIN_ROOM, { playerName: 'Z' });
    const before = JSON.stringify(env.match());
    const turn = env.match().turn;
    const other = turn === 'a' ? 'b' : 'a';
    const n = env.ws[turn].log.length;
    for (const bad of [{ t: 'draw' }, { t: 'play', card: env.match().hands[other][0], color: 'r' }, { t: 'nope' }, null, { t: 'play', card: '__proto__' }]) {
      await env.act(other, bad);
      expect(env.ws[other].last(EVENTS.UNO_STATE).error).toBeTruthy();
    }
    await env.act('z', { t: 'draw' });
    expect(JSON.stringify(env.match())).toBe(before);
    expect(env.ws[turn].log.length).toBe(n);
  });

  it('gives back the same hand after a reload', async () => {
    const env = await play(['a', 'b']);
    const token = tokenOf(env.ws.a);
    const hand = [...env.match().hands.a];
    await env.ws.a.drop();
    const back = await env.connect('a', EVENTS.RESUME_ROOM, { sessionToken: token });
    const sync = back.last(EVENTS.ROOM_STATE_SYNC);
    const snap = sync.gameState ?? sync.gameSnapshot ?? sync.snapshot?.gameState;
    expect(snap.view.hand).toEqual(hand);
    expect(snap.msLeft).toBeGreaterThan(0);
    expect(JSON.stringify(sync)).not.toContain('"deck"');
  });

  it('moves on when time runs out, and puts an idle player out after three', async () => {
    const env = await play(['a', 'b', 'c'], { turnMs: 15000 });
    const lazy = env.match().turn;
    for (let i = 0; i < 20 && !env.match().quit[lazy]; i++) {
      const { turn, hands } = env.match();
      if (turn === lazy) await env.advance(LONG);
      else {
        const v = view(env.ws[turn]);
        const card = v.phase === 'play' && v.pending ? undefined : hands[turn].find((c) => canPlay(v, c));
        await env.act(turn, card === undefined || hands[turn].length < 4 ? { t: 'draw' } : { t: 'play', card, color: 'r', target: lazy });
        if (env.match().turn === turn) await env.advance(LONG);
      }
    }
    expect(env.match().quit[lazy]).toBe('idle');
    expect(env.state().status).toBe('playing');
    expect(env.match().turn).not.toBe(lazy);
  });

  it('goes on with three when one forfeits, and ends when only one is left', async () => {
    const env = await play(['a', 'b', 'c']);
    await env.ws.b.emit(EVENTS.FORFEIT_GAME);
    await env.ws.b.emit(EVENTS.FORFEIT_GAME); // A second press changes nothing
    expect(env.state().status).toBe('playing');
    expect(env.match().quit).toEqual({ b: 'forfeit' });
    await env.ws.c.emit(EVENTS.LEAVE_ROOM);
    expect(env.state().status).toBe('finished');
    expect(env.ws.a.last(EVENTS.UNO_GAME_OVER)).toMatchObject({ winnerId: 'a', reason: 'forfeit' });
    const over = env.ws.a.log.filter((m) => m.event === EVENTS.UNO_GAME_OVER);
    expect(over).toHaveLength(1);
  });

  it('plays a whole match by the clock alone and can be played again', async () => {
    const env = await play(['a', 'b'], { mode: 'nomercy' });
    for (let i = 0; i < 40 && env.state().status === 'playing'; i++) await env.advance(LONG);
    expect(env.state().status).toBe('finished');
    const first = env.match();
    await env.ws.a.emit(EVENTS.REQUEST_REMATCH);
    await env.ws.b.emit(EVENTS.REQUEST_REMATCH);
    await env.advance(3_000);
    expect(env.state().status).toBe('playing');
    expect(env.match()).not.toEqual(first);
    expect(env.match().hands.a.length).toBeGreaterThanOrEqual(7);
  });

  it('seats partners across and shows them each other\'s hand', async () => {
    const env = await play(['a', 'b', 'c', 'd'], { teamMode: '2v2' });
    const { order, teams, hands } = env.match();
    expect(teams[order[0]]).toBe(teams[order[2]]);
    expect(teams[order[0]]).not.toBe(teams[order[1]]);
    const v = view(env.ws[order[0]]);
    expect(v.partner).toEqual({ id: order[2], hand: hands[order[2]] });
    await env.ws[order[0]].emit(EVENTS.FORFEIT_GAME);
    expect(env.state().status).toBe('playing'); // The partner plays on
  });

  it('falls back to every man for himself with three', async () => {
    const env = await play(['a', 'b', 'c'], { teamMode: '2v2' });
    expect(env.match().teams).toBeFalsy();
  });

  it('gives a forgetful player a moment before anybody may catch them', async () => {
    const env = await play(['a', 'b', 'c']);
    const room = env.state();
    const { match } = room.gameState;
    const me = match.turn;
    // Two cards in hand, one of them a plain number that fits on the table
    const pool = [...match.deck, ...Object.values(match.hands).flat()];
    const same = pool.find((c) => /^[0-9]$/.test(cardOf(match.settings.mode, c).v) && canPlay({ ...view(env.ws[me]), hand: [c] }, c));
    expect(same).toBeDefined();
    for (const list of [match.deck, ...Object.values(match.hands)]) if (list.includes(same)) list.splice(list.indexOf(same), 1);
    match.hands[me] = [same, match.hands[me].find((c) => c !== same)];
    env.room.saveRoom(room);
    await env.act(me, { t: 'play', card: same, color: 'r' });
    const risk = env.match().risk?.id;
    expect(risk).toBe(me);
    const other = ['a', 'b', 'c'].find((id) => id !== me);
    await env.act(other, { t: 'catch' });
    expect(env.ws[other].last(EVENTS.UNO_STATE).error).toBeTruthy();
    vi.setSystemTime(Date.now() + 1_000);
    await env.act(other, { t: 'catch' });
    expect(env.match().hands[me]).toHaveLength(3);
  });
});
