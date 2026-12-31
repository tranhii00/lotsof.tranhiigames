import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EVENTS, GAME_META, GAME_TYPES, SUMO_CONFIG } from '../shared/protocol.js';
import { balanceTeams, teamCountOf, teamProblem } from '../shared/teams.js';
import { MAX_OPEN_MICS, shareMics } from '../shared/voiceRules.js';
import { ALL_SUMO_TILES, SUMO_TILES, stepSumoPlayers, sumoTilesFor } from '../shared/sumoPhysics.js';
import { SHAPES, createRace, makeCourse, mulberry32, pointsFor, stepRace, teamPoints } from '../shared/tunnelRules.js';
import { tunnelBotKeys } from '../shared/tunnelBot.js';
import { act, activeIds, applyTimeout, canPlay, cardOf, createUnoMatch, deckCount, deckSize, viewUno } from '../shared/unoRules.js';
import { eventMs } from '../shared/unoText.js';
import { crowdGains, crowdWinner } from '../worker/games/sumoArena.js';
import { sanitizeSettings } from '../worker/validators.js';
import { buildResultModal } from '../src/state/gameReducer.js';
import { tellApart } from '../src/utils/names.js';
import { createRoom } from './roomHarness.js';

const IDS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'];
const UNO = { mode: 'classic', target: 0, stack: true, jumpIn: false, sevenZero: false, turnMs: 12_000, handSize: 7, cap: 0 };

beforeEach(() => vi.useFakeTimers({ toFake: ['Date'] }));
afterEach(() => vi.useRealTimers());

async function lobby(ids) {
  const env = createRoom();
  const ws = {};
  for (const id of ids) ws[id] = await env.connect(id, id === ids[0] ? EVENTS.CREATE_ROOM : EVENTS.JOIN_ROOM, { playerName: id.toUpperCase() });
  return { ...env, ws, state: () => env.room.loadRoom() };
}

describe('Phòng 12 người', () => {
  it('10 người có ghế, 2 người xem, người thứ 13 không vào được', async () => {
    const { state, connect } = await lobby([...IDS, 'k', 'l']);
    expect(Object.keys(state().players)).toHaveLength(10);
    expect(Object.keys(state().spectators)).toEqual(['k', 'l']);
    const late = await connect('m', EVENTS.JOIN_ROOM, { playerName: 'M' });
    expect(late.last(EVENTS.JOIN_ERROR)).toBeTruthy();
  });

  it('game 2 người thì người dư ngồi xem, chủ phòng luôn giữ ghế, về sảnh thì ngồi lại', async () => {
    const { ws, state } = await lobby(IDS.slice(0, 6));
    await ws.a.emit(EVENTS.SELECT_GAME, { gameType: GAME_TYPES.CARO });
    expect(Object.keys(state().players)).toHaveLength(2);
    expect(state().players.a.role).toBe('host');
    await ws.a.emit(EVENTS.CANCEL_GAME_SELECT);
    expect(Object.keys(state().players)).toHaveLength(6);
  });

  it('phòng đông: tối đa 6 mic, người xem phải được cho phép', () => {
    const on = { mic: true, ear: true };
    const voice = Object.fromEntries([...IDS, 'k'].map((id) => [id, on]));
    const players = Object.fromEntries(IDS.map((id) => [id, {}]));
    const open = (map) => Object.keys(map).filter((id) => map[id].mic);
    expect(open(shareMics(voice, players, { k: {} }, {}))).toHaveLength(MAX_OPEN_MICS);
    const few = { a: on, k: on };
    expect(open(shareMics(few, players, { k: {} }, {}))).toEqual(['a']);
    expect(open(shareMics(few, players, { k: {} }, { k: true }))).toEqual(['a', 'k']);
    expect(open(shareMics(few, { a: {}, b: {} }, { k: {} }, {}))).toEqual(['a', 'k']);
  });
});

describe('Chia nhiều đội', () => {
  it('đội chỉ lệch nhau tối đa 1 người, không có đội 1 người', () => {
    for (let n = 4; n <= 10; n++) {
      for (let want = 2; want <= 5; want++) {
        const count = teamCountOf(GAME_TYPES.UNO, { teamMode: 'teams', teamCount: want }, n);
        const ids = IDS.slice(0, n);
        const teams = balanceTeams(ids, {}, count);
        const sizes = [...new Set(Object.values(teams))].map((t) => ids.filter((id) => teams[id] === t).length);
        expect(sizes).toHaveLength(count);
        expect(Math.min(...sizes)).toBeGreaterThanOrEqual(2);
        expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThanOrEqual(1);
        expect(teamProblem(ids, teams, count)).toBeNull();
      }
    }
    expect(teamCountOf(GAME_TYPES.UNO, { teamMode: 'teams', teamCount: 2 }, 3)).toBe(0);
  });
});

describe('Sumo bàn đông', () => {
  it('đài 91 ô tới 4 người, 127 ô từ 5 người, 169 ô từ 8 người', () => {
    expect(SUMO_TILES).toHaveLength(91);
    expect(ALL_SUMO_TILES).toHaveLength(169);
    expect([2, 4, 5, 7, 8, 10].map((n) => sumoTilesFor(n).length)).toEqual([91, 91, 127, 127, 169, 169]);
    // Tile ids stay the same on every size
    expect(sumoTilesFor(5)).toEqual(ALL_SUMO_TILES.slice(0, 127));
  });

  it('điểm hạng cộng số lần húc rớt; bỏ cuộc thì không có điểm hạng', () => {
    const rt = {
      players: { a: { alive: true }, b: { alive: false }, c: { alive: false }, d: { alive: false }, e: { alive: false } },
      falls: [{ id: 'd', at: 10 }, { id: 'c', at: 20 }, { id: 'b', at: 20 }],
      kos: { a: 2, e: 1 },
    };
    const [first, second] = SUMO_CONFIG.CROWD_POINTS;
    const gains = crowdGains(rt);
    expect(gains.a.points).toBe(first + 2);
    expect(gains.b.points).toBe(second);
    expect(gains.c.points).toBe(second);
    expect(gains.e.points).toBe(1);
  });

  it('bằng điểm ở đầu bảng thì chơi thêm một hiệp', () => {
    expect(crowdWinner({ scores: { a: 20, b: 20 }, targetScore: 20, round: 4 })).toBeNull();
    expect(crowdWinner({ scores: { a: 21, b: 20 }, targetScore: 20, round: 4 })).toBe('a');
    expect(crowdWinner({ scores: { a: 21, b: 20 }, targetScore: 20, round: 4, eliminated: { a: true } })).toBe('b');
  });

  it('chọn được luật thường: trụ cuối +1 điểm', () => {
    const settings = sanitizeSettings(GAME_TYPES.SUMO_ARENA, { crowdScore: -1, targetScore: 5 });
    expect(settings).toMatchObject({ crowdScore: -1, targetScore: 5 });
    expect(GAME_META[GAME_TYPES.SUMO_ARENA].getRules(settings, 10)[1]).toContain('đạt 5 điểm');
  });

  it('húc đồng đội nhẹ hơn húc đối thủ', () => {
    const hit = (team) => {
      const base = { y: 0, vy: 0, mx: 0, my: 0, dashT: 0, cdT: 0 };
      const players = [{ ...base, id: 'a', x: 0, vx: 8, dashT: 0.2, team: 'A' }, { ...base, id: 'b', x: SUMO_CONFIG.PLAYER_RADIUS * 2 - 0.01, vx: 0, team }];
      stepSumoPlayers(players, 1 / 60);
      return players[1].vx;
    };
    expect(hit('A')).toBeGreaterThan(0);
    expect(hit('A')).toBeLessThan(hit('B') / 2);
  });
});

describe('Đèn Kéo Quân bàn đông', () => {
  const roster = (n) => IDS.slice(0, n).map((id) => ({ id, shoe: 0 }));
  const crowded = (options) => createRace({ roster: roster(10), seed: 3, shape: 1, sections: 6, crowd: true, wide: true, ...options });

  it('đèn vuông giữ 4 làn, lục giác và bát giác thêm một làn, SHAPES không đổi', () => {
    expect(SHAPES.map((_, shape) => makeCourse({ shape, wide: true }).lanes)).toEqual(SHAPES.map((s, i) => s.lanes + (i > 0 ? 1 : 0)));
    expect(SHAPES.map((_, shape) => makeCourse({ shape }).lanes)).toEqual(SHAPES.map((s) => s.lanes));
  });

  it('10 người xuất phát trên 3 vách, không ai trùng chỗ', () => {
    const { runners } = crowded();
    expect(new Set(runners.map((r) => r.f)).size).toBe(3);
    expect(new Set(runners.map((r) => `${r.f}/${r.x}`)).size).toBe(10);
  });

  it('đường rộng vẫn chạy tới đích được', () => {
    for (let shape = 0; shape < SHAPES.length; shape++) {
      for (const seed of [11, 42, 77]) {
        const race = createRace({ roster: roster(1), seed, shape, sections: 8, hard: 0.7, items: false, wide: true, crowd: true });
        const [r] = race.runners;
        const memo = {};
        const rng = mulberry32(seed);
        for (let i = 0; i < 60 * 80 && !r.finish; i++) stepRace(race, r, tunnelBotKeys(race.world, r, memo, rng, { slip: 0 }), []);
        expect(r.finish, `shape ${shape} seed ${seed}`).toBeGreaterThan(0);
        expect(r.falls).toBeLessThan(8);
      }
    }
  }, 60_000);

  it('điểm: 10-6-3-1 tới 4 người, 15 xuống 1 từ 5 người; đội thiếu người được quy đổi', () => {
    expect(pointsFor(4)).toEqual([10, 6, 3, 1]);
    expect(pointsFor(10)).toHaveLength(10);
    expect(teamPoints({ a: 10, b: 10, c: 10, d: 10, e: 10 }, { a: 'A', b: 'A', c: 'A', d: 'B', e: 'B' })).toEqual({ A: 30, B: 30 });
  });
});

describe('Hộp kết quả và tên', () => {
  it('Đèn Kéo Quân chia đội: đội thắng thấy mình thắng, đội kia thấy mình thua', () => {
    const over = { gameType: GAME_TYPES.LANTERN_RUN, winnerId: null, winnerTeam: 'A', winnerName: 'Đội Xanh', teamMap: { a: 'A', b: 'B' }, scores: { a: 10, b: 6 }, stats: { quit: {} }, reason: 'win' };
    expect(buildResultModal({ ...over, myId: 'a' })).toMatchObject({ type: 'win', title: 'Đội bạn vô địch!' });
    expect(buildResultModal({ ...over, myId: 'b' }).type).toBe('lose');
  });

  it('tên giống nhau ở đầu thì hiện phần khác nhau', () => {
    const labels = (...names) => Object.values(tellApart(names.map((name, id) => ({ id, name }))));
    expect(labels('Nguyễn Thị Hoa', 'Nguyễn Thị Huy', 'Minh')).toEqual(['…Hoa', '…Huy', 'Minh']);
    expect(labels('NguyễnThànhViênSố1A', 'NguyễnThànhViênSố2A')).toEqual(['…1A', '…2A']);
    expect(labels('Minh', 'Minh Anh', 'Lan', 'Lan')).toEqual(['Minh', 'Minh Anh', 'Lan', 'Lan']);
  });
});

describe('UNO bàn đông', () => {
  it('bàn đông dùng 2 bộ bài, không lá nào trùng số hay thất lạc', () => {
    expect([deckCount('classic', 6), deckCount('classic', 7), deckCount('nomercy', 7), deckCount('nomercy', 8)]).toEqual([1, 2, 1, 2]);
    for (const mode of ['classic', 'nomercy']) {
      const m = createUnoMatch(IDS, { ...UNO, mode });
      const all = [...Object.values(m.hands).flat(), ...m.deck, ...m.discard];
      expect(all).toHaveLength(deckSize(mode) * 2);
      expect(new Set(all).size).toBe(all.length);
      expect(all.every((id) => cardOf(mode, id))).toBe(true);
    }
  });

  it('10 người đánh tới hết ván, kể cả khi cả bàn ngủ', () => {
    for (const mode of ['classic', 'nomercy']) {
      const m = createUnoMatch(IDS, { ...UNO, mode, cap: 20 });
      let steps = 0;
      while (m.phase !== 'over' && steps < 6_000) {
        expect(applyTimeout(m).out).toBe(false);
        steps += 1;
      }
      expect(m.phase, mode).toBe('over');
      expect(m.winners).toHaveLength(1);
    }
  });

  it('vắng 2 lượt thì bàn đánh hộ, bấm quay lại là tự chơi', () => {
    const m = createUnoMatch(IDS.slice(0, 5), UNO);
    m.idle.a = 1;
    m.turn = 'a';
    applyTimeout(m);
    expect(viewUno(m, 'b').auto.a).toBe(true);
    expect(act(m, 'a', { t: 'back' }).ok).toBe(true);
    expect(viewUno(m, 'b').auto.a).toBe(false);
    expect(act(m, 'a', { t: 'back' }).ok).toBe(false);
  });

  it('bàn 4 người vẫn loại sau 3 lần hết giờ, và không có giới hạn 20 lá', () => {
    const m = createUnoMatch(IDS.slice(0, 4), { ...UNO, cap: 20, handSize: 5 });
    expect(m.hands.a).toHaveLength(7);
    expect(m.limit).toBe(0);
    m.idle[m.turn] = 2;
    expect(applyTimeout(m).out).toBe(true);
  });

  it('ôm đủ 20 lá thì bị loại, lá bài quay về chồng úp', () => {
    const m = createUnoMatch(IDS.slice(0, 5), { ...UNO, cap: 20 });
    const id = m.turn;
    m.hands[id].push(...m.deck.splice(0, 12));
    m.color = 'r';
    m.hands[id] = m.hands[id].filter((c) => !canPlay(m, c));
    while (m.hands[id].length < 19) m.hands[id].push(m.deck.shift());
    act(m, id, { t: 'draw' });
    expect(m.out[id]).toBe(true);
    expect(activeIds(m)).not.toContain(id);
    expect(m.hands[id]).toEqual([]);
  });

  it('đội 2 người thấy bài nhau, đội từ 3 người thì không', () => {
    const teams = (n, count) => balanceTeams(IDS.slice(0, n), {}, count);
    expect(viewUno(createUnoMatch(IDS.slice(0, 4), UNO, { teams: teams(4, 2) }), 'a').partner).toBeTruthy();
    expect(viewUno(createUnoMatch(IDS.slice(0, 6), UNO, { teams: teams(6, 2) }), 'a').partner).toBeNull();
  });

  it('diễn nhanh hơn từ 6 người', () => {
    expect(eventMs({ t: 'swap' }, 6)).toBeLessThan(eventMs({ t: 'swap' }, 5));
    expect(eventMs({ t: 'swap' }, 5)).toBe(eventMs({ t: 'swap' }));
  });

  it('từ 6 người gợi ý lượt 12 giây và cướp lượt, bớt người thì trả lại như cũ', async () => {
    const { ws, state } = await lobby(IDS.slice(0, 6));
    await ws.a.emit(EVENTS.SELECT_GAME, { gameType: GAME_TYPES.UNO });
    expect(state().settings[GAME_TYPES.UNO]).toMatchObject({ turnMs: 12_000, jumpIn: true, tuned: true });
    await ws.f.emit(EVENTS.LEAVE_ROOM);
    expect(state().settings[GAME_TYPES.UNO]).toMatchObject({ turnMs: 20_000, jumpIn: false, tuned: false });
  });

  it('cài đặt chỉnh tay thì giữ nguyên khi có người vào hoặc rời', async () => {
    const small = await lobby(IDS.slice(0, 5));
    const uno = (room) => room.state().settings[GAME_TYPES.UNO];
    const set = (room, change) => room.ws.a.emit(EVENTS.UPDATE_SETTINGS, { gameType: GAME_TYPES.UNO, settings: { ...uno(room), ...change } });
    await small.ws.a.emit(EVENTS.SELECT_GAME, { gameType: GAME_TYPES.UNO });
    await set(small, { turnMs: 30_000 });
    await small.connect('f', EVENTS.JOIN_ROOM, { playerName: 'F' });
    expect(Object.keys(small.state().players)).toHaveLength(6);
    expect(uno(small)).toMatchObject({ turnMs: 30_000, jumpIn: false });

    const big = await lobby(IDS.slice(0, 6));
    await big.ws.a.emit(EVENTS.SELECT_GAME, { gameType: GAME_TYPES.UNO });
    await set(big, { turnMs: 10_000 });
    await big.ws.f.emit(EVENTS.LEAVE_ROOM);
    expect(uno(big)).toMatchObject({ turnMs: 10_000, jumpIn: true });
  });

  it('trong phòng 10 người, không gói tin nào lộ bài người khác', async () => {
    const { ws, state, advance } = await lobby(IDS);
    await ws.a.emit(EVENTS.SELECT_GAME, { gameType: GAME_TYPES.UNO });
    for (const id of IDS) await ws[id].emit(EVENTS.PLAYER_READY);
    await advance(2_500);
    const { match } = state().gameState;
    for (const id of IDS) {
      const { view } = ws[id].last(EVENTS.UNO_STATE);
      expect(view.hand).toEqual(match.hands[id]);
      expect(view.hands).toBeUndefined();
      expect(view.partner).toBeNull();
    }
  });
});
