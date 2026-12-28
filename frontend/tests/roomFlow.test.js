// Coming in: a room at once, a game chosen while still alone, and playing alone inside the room.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRoom } from './roomHarness.js';
import { EVENTS, GAME_TYPES, WAITING_GRACE_MS } from '../shared/protocol.js';
import { createInitialState, gameReducer } from '../src/state/gameReducer.js';

const FOX = { id: 'fox' };
const CAT = { id: 'cat' };

beforeEach(() => vi.useFakeTimers({ toFake: ['Date'] }));
afterEach(() => vi.useRealTimers());

async function hostAlone() {
  const r = createRoom();
  const host = await r.connect('host', EVENTS.CREATE_ROOM, { playerName: 'Huy', avatar: FOX });
  return { ...r, host, state: () => r.room.loadRoom() };
}
const join = (r, id = 'guest', name = 'Minh') => r.connect(id, EVENTS.JOIN_ROOM, { playerName: name, avatar: CAT });

describe('a room with one person', () => {
  it('shows me on my seat from the first message on', async () => {
    const { host } = await hostAlone();
    expect(host.last(EVENTS.ROOM_CREATED)).toMatchObject({ hostId: 'host', players: { host: { name: 'Huy', role: 'host' } } });
  });

  it('lets me choose the game before my friend arrives, who then lands right there', async () => {
    const r = await hostAlone();
    await r.host.emit(EVENTS.SELECT_GAME, { gameType: GAME_TYPES.CARO });
    expect(r.host.last(EVENTS.GAME_SELECTED)).toMatchObject({ gameType: GAME_TYPES.CARO });
    expect(r.state().status).toBe('rules_ready');

    const guest = await join(r);
    expect(guest.last(EVENTS.ROOM_STATE_SYNC)).toMatchObject({ status: 'rules_ready', selectedGame: GAME_TYPES.CARO });
    await r.host.emit(EVENTS.PLAYER_READY);
    await guest.emit(EVENTS.PLAYER_READY);
    expect(r.state().status).toBe('countdown');
  });

  it('never starts a match for one person, and forgets a "ready" from before the friend came', async () => {
    const r = await hostAlone();
    await r.host.emit(EVENTS.SELECT_GAME, { gameType: GAME_TYPES.HEAD_SOCCER });
    await r.host.emit(EVENTS.PLAYER_READY);
    expect(r.state().status).toBe('rules_ready');
    const guest = await join(r);
    await guest.emit(EVENTS.PLAYER_READY);
    expect(r.state().status).toBe('rules_ready');
    await r.host.emit(EVENTS.PLAYER_READY);
    expect(r.state().status).toBe('countdown');
  });

  it('goes back to the empty room when I change my mind', async () => {
    const r = await hostAlone();
    await r.host.emit(EVENTS.SELECT_GAME, { gameType: GAME_TYPES.UNO });
    await r.host.emit(EVENTS.CANCEL_GAME_SELECT);
    expect(r.host.last(EVENTS.RETURNED_TO_LOBBY)).toMatchObject({ alone: true });
    expect(r.state()).toMatchObject({ status: 'waiting', selectedGame: null });
  });

  it('stays open while I am away sending the link, also with a game already chosen', async () => {
    const r = await hostAlone();
    await r.host.emit(EVENTS.SELECT_GAME, { gameType: GAME_TYPES.CARO });
    await r.host.drop();
    await r.advance(WAITING_GRACE_MS - 5_000);
    expect(r.state()).toBeTruthy();
    const guest = await join(r);
    expect(guest.last(EVENTS.ROOM_STATE_SYNC)).toMatchObject({ selectedGame: GAME_TYPES.CARO });
  });
});

describe('playing alone inside the room', () => {
  it('tells the others what I am playing, and when I am back', async () => {
    const r = await hostAlone();
    await r.host.emit(EVENTS.SOLO_PLAY, { game: 'lantern' });
    const guest = await join(r);
    expect(guest.last(EVENTS.ROOM_READY).players.host.solo).toBe('lantern');
    await r.host.emit(EVENTS.SOLO_PLAY, { game: null });
    expect(guest.last(EVENTS.ROOM_MEMBERS).players.host.solo).toBeUndefined();
  });

  it('only takes games that exist, and says nothing when nothing changed', async () => {
    const r = await hostAlone();
    await r.host.emit(EVENTS.SOLO_PLAY, { game: '<b>x</b>' });
    expect(r.state().players.host.solo).toBeUndefined();
    await r.host.emit(EVENTS.SOLO_PLAY, { game: '2048' });
    const said = r.host.log.length;
    await r.host.emit(EVENTS.SOLO_PLAY, { game: '2048' });
    expect(r.host.log.length).toBe(said);
  });

  it('the host can choose the game while a friend still plays alone, and the match waits for them', async () => {
    const r = await hostAlone();
    const guest = await join(r);
    await guest.emit(EVENTS.SOLO_PLAY, { game: 'archers' });
    await r.host.emit(EVENTS.SELECT_GAME, { gameType: GAME_TYPES.PUPPET_ARCHERS });
    await r.host.emit(EVENTS.PLAYER_READY);
    expect(r.state().status).toBe('rules_ready');
    expect(guest.last(EVENTS.GAME_SELECTED)).toMatchObject({ gameType: GAME_TYPES.PUPPET_ARCHERS });
  });
});

describe('the page', () => {
  const me = { id: 'me', name: 'Huy', avatar: FOX, role: 'host', slotIndex: 0, score: 0 };
  const start = () => gameReducer(createInitialState(), { type: 'SET_PENDING', pending: 'create' });

  it('opens a room on this device when the server cannot be reached', () => {
    const s = gameReducer(start(), { type: 'SET_JOIN_ERROR', error: 'Mất mạng', me });
    expect(s).toMatchObject({ screen: 'waiting', roomId: '', pendingAction: null, joinError: '', players: { me }, hostId: 'me' });
    expect(s.notice).toBeTruthy();
  });

  it('keeps showing the error when joining a friend failed', () => {
    const s = gameReducer({ ...createInitialState(), pendingAction: 'join' }, { type: 'SET_JOIN_ERROR', error: 'Phòng không tồn tại', me });
    expect(s).toMatchObject({ screen: 'menu', joinError: 'Phòng không tồn tại', pendingAction: null });
  });

  it('gives the room on this device its code as soon as there is one', () => {
    let s = gameReducer(start(), { type: 'SET_JOIN_ERROR', error: 'Mất mạng', me });
    s = gameReducer(s, { type: 'ROOM_CREATED', myId: 'me', payload: { roomId: 'AB12CD', hostId: 'me', players: { me } } });
    expect(s).toMatchObject({ screen: 'waiting', roomId: 'AB12CD', notice: '', players: { me } });
  });

  it('tells me that the code is a new one after my empty room was lost', () => {
    let s = gameReducer(createInitialState(), { type: 'LOCAL_ROOM', me, renewed: true });
    expect(s).toMatchObject({ screen: 'waiting', roomId: '' });
    s = gameReducer(s, { type: 'ROOM_CREATED', myId: 'me', payload: { roomId: 'NEW123', players: { me } } });
    expect(s.notice).toMatch(/mã mới/);
  });
});
