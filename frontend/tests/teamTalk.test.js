// Voices and messages for one team only, wishes of the guests, shuffled teams and remembered settings
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { COUNTDOWN_MS, EVENTS, GAME_TYPES } from '../shared/protocol.js';
import { shuffleTeams, sidesOf } from '../shared/teams.js';
import { cleanVoiceState, meet, reaches } from '../shared/voiceRules.js';
import { createRoom } from './roomHarness.js';

beforeEach(() => vi.useFakeTimers({ toFake: ['Date'] }));
afterEach(() => vi.useRealTimers());

const IDS = ['a', 'b', 'c', 'd'];
const offer = { k: 'offer', s: 1, sdp: 'v=0' };

async function lobby(ids = IDS, extra = {}) {
  const env = createRoom();
  const ws = {};
  for (const id of ids) ws[id] = await env.connect(id, id === ids[0] ? EVENTS.CREATE_ROOM : EVENTS.JOIN_ROOM, { playerName: id.toUpperCase(), ...(id === ids[0] ? extra : {}) });
  return { ...env, ws, state: () => env.room.loadRoom() };
}

/** Four people on the rules screen of a 2v2, a and b against c and d. */
async function twoTeams() {
  const env = await lobby();
  await env.ws.a.emit(EVENTS.SELECT_GAME, { gameType: GAME_TYPES.UNO });
  await env.ws.a.emit(EVENTS.UPDATE_SETTINGS, { gameType: GAME_TYPES.UNO, settings: { teamMode: '2v2' } });
  for (const [id, team] of [['a', 'A'], ['b', 'A'], ['c', 'B'], ['d', 'B']]) await env.ws[id].emit(EVENTS.PICK_TEAM, { team });
  return env;
}

async function start(env) {
  for (const id of IDS) await env.ws[id].emit(EVENTS.PLAYER_READY);
  await env.advance(COUNTDOWN_MS + 50);
  expect(env.state().status).toBe('playing');
}

const chats = (ws) => ws.log.filter((m) => m.event === EVENTS.CHAT_MSG).map((m) => m.payload.message);

describe('Ai nghe được ai', () => {
  const sides = { a: 'A', b: 'A', c: 'B', d: 'B' };
  const open = { mic: true, ear: true };

  it('mic Đội chỉ tới đồng đội, mic Cả phòng tới mọi người', () => {
    const states = { a: { ...open, micTeam: true }, b: open, c: open, s: open };
    expect(reaches(states, sides, 'a', 'b')).toBe(true);
    expect(reaches(states, sides, 'a', 'c')).toBe(false);
    expect(reaches(states, sides, 'a', 's')).toBe(false); // A spectator
    expect(reaches(states, sides, 'c', 'a')).toBe(true);
    expect(meet(states, sides, 'a', 'c')).toBe(true); // Still connected: a hears c
  });

  it('loa Đội không nghe phe kia và người xem', () => {
    const states = { a: { ...open, earTeam: true }, b: open, c: open, s: open };
    expect(IDS.concat('s').filter((id) => reaches(states, sides, id, 'a') && id !== 'a')).toEqual(['b']);
  });

  it('hết chia đội, hoặc là người xem, thì kênh Đội không có tác dụng', () => {
    const states = { a: { ...open, micTeam: true }, c: open };
    expect(reaches(states, null, 'a', 'c')).toBe(true);
    expect(reaches({ s: { ...open, micTeam: true }, c: open }, sides, 's', 'c')).toBe(true);
  });

  it('máy chủ chỉ giữ đúng các công tắc', () => {
    expect(cleanVoiceState({ mic: true, ear: false, micTeam: true, earTeam: 1, x: 2 })).toEqual({ mic: true, ear: false, micTeam: true });
    expect(cleanVoiceState({ mic: 'x', earTeam: true })).toBeNull();
  });
});

describe('Đội trong phòng', () => {
  it('chỉ người có đồng đội mới có kênh Đội', () => {
    expect(sidesOf(GAME_TYPES.CARO, {}, ['a', 'b'], { a: 'A', b: 'B' })).toBeNull();
    expect(sidesOf(GAME_TYPES.HEAD_SOCCER, {}, ['a', 'b'], { a: 'A', b: 'B' })).toBeNull();
    expect(sidesOf(GAME_TYPES.HEAD_SOCCER, {}, ['a', 'b', 'c'], { a: 'A', b: 'B', c: 'A' })).toEqual({ a: 'A', c: 'A' });
  });

  it('đang trận mà một người rời, người còn lại không bị phe kia nghe thấy', async () => {
    const env = await twoTeams();
    await start(env);
    await env.ws.b.emit(EVENTS.LEAVE_ROOM);
    expect(env.state().status).toBe('playing');
    expect(env.room.memberInfo(env.state()).sides).toEqual({ a: 'A', c: 'B', d: 'B' });
  });

  it('không giới thiệu máy của hai phe khi cả hai chỉ dùng kênh Đội', async () => {
    const env = await twoTeams();
    for (const id of IDS) await env.ws[id].emit(EVENTS.VOICE_STATE, { mic: true, ear: true, micTeam: true });
    await env.ws.a.emit(EVENTS.VOICE_SIGNAL, { to: 'c', data: offer });
    expect(env.ws.c.last(EVENTS.VOICE_SIGNAL)).toBeUndefined();
    await env.ws.a.emit(EVENTS.VOICE_SIGNAL, { to: 'b', data: offer });
    expect(env.ws.b.last(EVENTS.VOICE_SIGNAL)).toEqual({ from: 'a', data: offer });
  });
});

describe('Tin nhắn riêng cho đội', () => {
  it('phe kia và người xem không nhận được gì', async () => {
    const env = await twoTeams();
    await start(env);
    const s = await env.connect('s', EVENTS.JOIN_ROOM, { playerName: 'S' });
    await env.ws.a.emit(EVENTS.CHAT_MSG, { message: 'bí mật', team: true });
    expect(chats(env.ws.a)).toEqual(['bí mật']);
    expect(chats(env.ws.b)).toEqual(['bí mật']);
    for (const ws of [env.ws.c, env.ws.d, s]) expect(JSON.stringify(ws.log)).not.toContain('bí mật');
  });

  it('không chia đội thì tin riêng không lọt ra cả phòng', async () => {
    const { ws } = await lobby(['a', 'b']);
    await ws.a.emit(EVENTS.CHAT_MSG, { message: 'bí mật', team: true });
    expect(chats(ws.b)).toEqual([]);
    expect(ws.a.last(EVENTS.SYSTEM_MSG).message).toContain('chưa gửi');
  });
});

describe('Khách xin game', () => {
  it('chủ phòng thấy ai xin game nào, bấm lại là thôi, chọn game rồi thì xóa', async () => {
    const { ws, state } = await lobby(['a', 'b']);
    const wishes = () => ws.a.last(EVENTS.ROOM_MEMBERS)?.wishes;
    await ws.b.emit(EVENTS.WISH_GAME, { gameType: GAME_TYPES.LUDO });
    expect(wishes()).toEqual({ b: GAME_TYPES.LUDO });
    expect(state().status).toBe('lobby'); // The host still decides
    await ws.b.emit(EVENTS.WISH_GAME, { gameType: GAME_TYPES.LUDO });
    expect(wishes()).toEqual({});
    await ws.b.emit(EVENTS.WISH_GAME, { gameType: 'x' });
    await ws.a.emit(EVENTS.WISH_GAME, { gameType: GAME_TYPES.UNO });
    expect(state().wishes).toEqual({});
    await ws.b.emit(EVENTS.WISH_GAME, { gameType: GAME_TYPES.LUDO });
    await ws.a.emit(EVENTS.SELECT_GAME, { gameType: GAME_TYPES.UNO });
    expect(wishes()).toEqual({});
  });
});

describe('Xáo đội', () => {
  it('luôn đủ người mỗi bên và có người đổi đồng đội', () => {
    for (const ids of [IDS, IDS.slice(0, 3)]) {
      let teams = { a: 'A', b: 'A', c: 'B', d: 'B' };
      for (let i = 0; i < 50; i++) {
        const next = shuffleTeams(ids, teams);
        const mates = (map) => ids.filter((id) => map[id] === map.a).join();
        const a = ids.filter((id) => next[id] === 'A').length;
        expect(Math.abs(a - (ids.length - a))).toBeLessThanOrEqual(1);
        expect(mates(next)).not.toBe(mates(teams));
        teams = next;
      }
    }
  });

  it('chỉ chủ phòng xáo được, xáo xong mọi người bấm sẵn sàng lại', async () => {
    const env = await twoTeams();
    const before = JSON.stringify(env.state().teams);
    await env.ws.b.emit(EVENTS.PLAYER_READY);
    await env.ws.b.emit(EVENTS.SHUFFLE_TEAMS);
    expect(JSON.stringify(env.state().teams)).toBe(before);
    await env.ws.a.emit(EVENTS.SHUFFLE_TEAMS);
    expect(JSON.stringify(env.state().teams)).not.toBe(before);
    expect(Object.values(env.state().readyStatus)).toEqual([false, false, false, false]);
  });
});

describe('Nhớ cài đặt lần trước', () => {
  it('phòng mới dùng cài đặt của chủ phòng, giá trị lạ thì bỏ', async () => {
    const { state } = await lobby(['a'], {
      settings: {
        [GAME_TYPES.OTHELLO]: { boardSize: 6, hack: 1 },
        [GAME_TYPES.HEAD_SOCCER]: { targetScore: 999 },
        [GAME_TYPES.UNO]: { teamMode: '2v2', target: 200 },
        khac: { x: 1 },
      },
    });
    const { settings } = state();
    expect(settings[GAME_TYPES.OTHELLO]).toMatchObject({ boardSize: 6 });
    expect(settings[GAME_TYPES.OTHELLO]).not.toHaveProperty('hack');
    expect(settings[GAME_TYPES.HEAD_SOCCER].targetScore).toBe(5);
    expect(settings[GAME_TYPES.UNO]).toMatchObject({ teamMode: 'ffa', target: 200 }); // 2v2 needs four people
    expect(Object.keys(settings).sort()).toEqual(Object.values(GAME_TYPES).sort());
  });

  it('gửi rác thì vẫn mở được phòng với cài đặt gốc', async () => {
    for (const settings of [null, 'x', 7, [1]]) {
      const { state } = await lobby(['a'], { settings });
      expect(state().settings[GAME_TYPES.OTHELLO].boardSize).toBe(8);
    }
  });
});
