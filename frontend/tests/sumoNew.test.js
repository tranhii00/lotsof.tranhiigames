import { describe, expect, it } from 'vitest';
import { EVENTS, GAME_META, GAME_TYPES, SUMO_CONFIG } from '../shared/protocol.js';
import { SUMO_CARD_IDS, SUMO_ITEM_IDS, SUMO_MAP_IDS, ballAt, beamAt, createSumoWorld } from '../shared/sumoMaps.js';
import { ALL_SUMO_TILES, TILE_GONE, applyBrace, applyDash, chargeOf, isSupported, startTiles, stepSumoPlayers } from '../shared/sumoPhysics.js';
import { braceSumo, createSumoRuntime, crowdGains, dashSumo, pickRules, roundView, stepSumoRuntime, throwSnow, tickView } from '../shared/sumoRound.js';
import { FLOORS } from '../shared/sumoTower.js';
import { eliminateSumoPlayer, handleSumoAlarm, handleSumoEvent, initSumoArena } from '../worker/games/sumoArena.js';
import { sanitizeSettings, validateSumoDash, validateSumoThrow } from '../worker/validators.js';
import { SumoPredictor } from '../src/utils/sumoPredictor.js';

const RULES = { skills: true, items: false, map: 'ice', card: null, mode: 'last' };
const DT = SUMO_CONFIG.TICK_MS / 1000;
const body = (id, over = {}) => ({ id, x: 0, y: 0, vx: 0, vy: 0, mx: 0, my: 0, dashT: 0, cdT: 0, seq: 0, alive: true, ...over });
const rngOf = (seed) => () => {
  seed = (seed + 0x6d2b79f5) >>> 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const botsOf = (n, skill = 0.6) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`b${i}`, { style: ['rusher', 'guard', 'charger', 'thief', 'all'][i % 5], skill }]));

function playRound({ rules = RULES, bots = botsOf(4), seed = 1, teams = null } = {}) {
  const rt = createSumoRuntime(Object.keys(bots), { now: 0, rng: rngOf(seed), rules, bots, teams, round: 1 + (seed % 5) });
  for (let t = SUMO_CONFIG.TICK_MS; t < 150_000; t += SUMO_CONFIG.TICK_MS) {
    const res = stepSumoRuntime(rt, t, DT);
    for (const p of Object.values(rt.players)) if (!Number.isFinite(p.x + p.y + p.vx + p.vy)) throw new Error('lost');
    if (res.roundDone) return { ...res, rt, seconds: (t - rt.fightAt) / 1000 };
  }
  return { roundDone: false, rt };
}

function hit(dasher, target, over = {}) {
  const w = createSumoWorld({ skills: true });
  const a = body('a', { x: -2, ...dasher });
  const b = body('b', { ...target });
  applyDash(a, 1, 0, 0, over.k || 0);
  const bumps = [];
  for (let i = 0; i < 20; i++) bumps.push(...stepSumoPlayers([a, b], 1 / 60, w));
  return { a, b, bumps };
}

describe('Sumo: charge, brace and heat', () => {
  it('hits harder the longer the button was held, and slows down meanwhile', () => {
    expect(hit({}, {}, { k: 1 }).b.x).toBeGreaterThan(hit({}, {}).b.x + 0.3);
    const w = createSumoWorld({ skills: true });
    const slow = body('a', { mx: 1, ch: true });
    const free = body('b', { mx: 1, y: 5 });
    for (let i = 0; i < 60; i++) stepSumoPlayers([slow, free], 1 / 60, w);
    expect(chargeOf(slow)).toBe(1);
    expect(slow.x).toBeLessThan(free.x * 0.75);
  });

  it('throws back whoever dashes into a braced player', () => {
    const { a, b, bumps } = hit({}, { brT: 0.5, bcT: 2 });
    expect(bumps.some((x) => x.parry === 'b')).toBe(true);
    expect(a.vx).toBeLessThan(-1);
    expect(a.stT).toBeGreaterThan(0);
    expect(Math.abs(b.x)).toBeLessThan(0.6);
    expect(applyDash({ ...a, cdT: 0 }, 1, 0)).toBe(false); // Still dizzy
  });

  it('makes everybody who was hit fly further the next time', () => {
    const cold = hit({}, {});
    expect(cold.b.heat).toBeGreaterThan(0);
    expect(hit({}, { heat: 100 }).b.x).toBeGreaterThan(cold.b.x + 0.4);
  });

  it('lets a bubble take one dash, and a bun make its owner heavy', () => {
    const popped = hit({}, { bub: 1 });
    expect(popped.b.bub).toBe(0);
    expect(popped.b.x).toBeLessThan(hit({}, {}).b.x);
    expect(hit({}, { big: 5, x: 0.4 }).b.vx).toBeLessThan(hit({}, { x: 0.4 }).b.vx);
  });

  it('keeps a brace from being held all the time', () => {
    const p = body('a');
    expect(applyBrace(p)).toBe(true);
    expect(applyBrace(p)).toBe(false);
  });

  it('believes the page about a charge only as far as the button was really down', () => {
    const rt = createSumoRuntime(['a', 'b'], { now: 0, rules: RULES });
    rt.players.a.cdT = 0;
    expect(dashSumo(rt, 'a', 1, 0, { k: 1, now: 5000, lenient: 0.1 })).toBe(true);
    expect(rt.players.a.dk || 0).toBe(0);
    rt.players.b.chT = 0.8;
    dashSumo(rt, 'b', 1, 0, { k: 0.7, now: 5000 });
    expect(rt.players.b.dk).toBe(0.7);
  });
});

describe('Sumo: arenas, cards and items', () => {
  it.each(SUMO_MAP_IDS)('begins on firm tiles and comes to an end on %s', (map) => {
    for (const n of [2, 5, 10]) {
      const rt = createSumoRuntime(Array.from({ length: n }, (_, i) => `p${i}`), { now: 0, rules: { ...RULES, map }, round: n });
      const list = Object.values(rt.players);
      for (const p of list) expect(isSupported(p.x, p.y, rt.tiles)).toBe(true);
      for (const p of list) for (const o of list) if (o !== p) expect(Math.hypot(p.x - o.x, p.y - o.y)).toBeGreaterThan(1.3);
    }
    for (let seed = 1; seed <= 4; seed++) {
      const { roundDone, seconds } = playRound({ rules: { ...RULES, map, items: true }, seed });
      expect(roundDone).toBe(true);
      expect(seconds).toBeLessThan(90);
    }
  });

  it.each(SUMO_CARD_IDS)('plays a round with the card %s', (card) => {
    for (let seed = 1; seed <= 3; seed++) expect(playRound({ rules: { ...RULES, card, items: true, map: SUMO_MAP_IDS[seed] }, seed }).roundDone).toBe(true);
  });

  it('gives the same beam and snowball to everybody who knows the seed', () => {
    const [a, b] = [createSumoWorld({ map: 'beam', seed: 7 }), createSumoWorld({ map: 'beam', seed: 7 })];
    expect(beamAt(a, 12.3)).toEqual(beamAt(b, 12.3));
    expect(beamAt(a, 40).speed ** 2).toBeGreaterThan(beamAt(a, 1).speed ** 2);
    expect(ballAt(a, 1)).toBeNull();
    expect(ballAt(a, 5.5).warn).toBe(true);
  });

  it.each(SUMO_ITEM_IDS)('uses the item %s at once', (kind) => {
    const rt = createSumoRuntime(['a', 'b'], { now: 0, rules: { ...RULES, items: true } });
    const { a, b } = rt.players;
    Object.assign(a, { x: 0, y: 0 });
    Object.assign(b, { x: 2, y: 0 });
    for (const d of rt.dropPlan.slice(0, 20)) Object.assign(d, { warnAt: 0, dropAt: 1 });
    rt.items = [{ id: 1, kind, x: 0, y: 0, at: 0 }];
    const { events } = stepSumoRuntime(rt, 5000, DT);
    expect(events).toContainEqual({ type: 'take', playerId: 'a', kind, x: 0, y: 0 });
    expect(rt.items).toHaveLength(0);
    const holes = rt.tiles.filter((t) => t === TILE_GONE).length;
    if (kind === 'cracker') expect(b.vx).toBeGreaterThan(3);
    else if (kind === 'patch') expect(holes).toBe(20 - SUMO_CONFIG.PATCH_TILES);
    else expect(a.big || a.spr || a.bub || a.spk).toBeTruthy();
  });

  it('never repeats an arena or a card, and has no card in the first round', () => {
    let before = {};
    for (let round = 1; round < 40; round++) {
      const next = pickRules({ play: 'new', map: 'random', items: true, events: true, mode: 'last' }, round, before);
      expect(next.map).not.toBe(before.map);
      if (round === 1) expect(next.card).toBeNull();
      else expect(next.card).not.toBe(before.card);
      before = next;
    }
    expect(pickRules({ play: 'classic' }, 3)).toMatchObject({ skills: false, items: false, map: 'ice', card: null });
  });

  it('has holes where the arena says so', () => {
    expect(startTiles('ring', 2)[0]).toBe(TILE_GONE);
    expect(startTiles('clover', 9)).toHaveLength(ALL_SUMO_TILES.length);
  });
});

describe('Sumo: those who fell, and the crown', () => {
  it('lets them throw snowballs that push but never score', () => {
    const rt = createSumoRuntime(['a', 'b', 'c'], { now: 0, rules: RULES });
    expect(throwSnow(rt, 'a', 0, 0, 5000)).toBe(false); // Still in
    rt.players.a.alive = false;
    Object.assign(rt.players.b, { x: 0.5, y: 0 });
    expect(throwSnow(rt, 'a', 0, 0, 5000)).toBe(true);
    expect(throwSnow(rt, 'a', 0, 0, 5100)).toBe(false); // One at a time
    stepSumoRuntime(rt, 5000 + SUMO_CONFIG.SNOW_FLIGHT_MS + 1, DT);
    expect(rt.players.b.vx).toBeGreaterThan(1);
    expect(rt.players.b.lastHitBy).toBeNull();
    rt.players.a.out = true;
    expect(throwSnow(rt, 'a', 0, 0, 20_000)).toBe(false); // Gave up
  });

  it('takes the crown by touching it, loses it to a dash, and wins by keeping it', () => {
    const rt = createSumoRuntime(['a', 'b'], { now: 0, rules: { ...RULES, mode: 'crown' } });
    const { a, b } = rt.players;
    Object.assign(a, { x: rt.crown.x, y: rt.crown.y });
    stepSumoRuntime(rt, 5000, DT);
    expect(rt.crown.by).toBe('a');
    Object.assign(b, { x: a.x - 1.6, y: a.y });
    applyDash(b, 1, 0);
    for (let t = 6000; t < 6400; t += 33) stepSumoRuntime(rt, t, DT);
    expect(rt.crown.by).toBe('b');
    rt.hold = { b: SUMO_CONFIG.CROWN_HOLD_S };
    expect(stepSumoRuntime(rt, 6500, DT)).toMatchObject({ roundDone: true, winnerId: 'b' });
    expect(crowdGains(rt).b.place).toBe(1);
  });

  it('never leaves the crown over the water', () => {
    const rt = createSumoRuntime(['a', 'b'], { now: 0, rules: { ...RULES, mode: 'crown', map: 'bumper' } });
    rt.dropPlan = ALL_SUMO_TILES.filter((t) => t.ring <= 1).map((t) => ({ id: t.id, warnAt: 0, dropAt: 1 }));
    stepSumoRuntime(rt, 5000, DT);
    expect(isSupported(rt.crown.x, rt.crown.y, rt.tiles)).toBe(true);
  });

  it('brings people back into a crown round, and ends it in time', () => {
    const rt = createSumoRuntime(['a', 'b'], { now: 0, rules: { ...RULES, mode: 'crown' } });
    rt.players.a.x = 50;
    stepSumoRuntime(rt, 5000, DT);
    expect(rt.players.a.alive).toBe(false);
    stepSumoRuntime(rt, 5000 + SUMO_CONFIG.RESPAWN_MS + 1, DT);
    expect(rt.players.a.alive).toBe(true);
    expect(isSupported(rt.players.a.x, rt.players.a.y, rt.tiles)).toBe(true);
    for (const n of [2, 6]) expect(playRound({ rules: { ...RULES, mode: 'crown', map: 'ring', items: true }, bots: botsOf(n), seed: n }).roundDone).toBe(true);
  });
});

describe('Sumo: computer players in a room', () => {
  const mockCtx = () => {
    const ctx = {
      sumoRuntime: null, sent: [], alarm: null, loop: null, wins: [],
      saveRoom: (room) => { ctx.room = room; },
      loadRoom: () => ctx.room,
      broadcast: (event, payload) => ctx.sent.push({ event, payload }),
      sysMsg: (message) => ({ message }),
      clearAlarm: async () => { ctx.alarm = null; },
      scheduleAlarm: async (ms, meta) => { ctx.alarm = { ms, meta }; },
      startTankLoop: (fn) => { ctx.loop = fn; },
      stopTankLoop: () => { ctx.loop = null; },
      recordWin: (_room, id) => ctx.wins.push(id),
      last: (event) => ctx.sent.filter((m) => m.event === event).at(-1)?.payload,
    };
    return ctx;
  };
  const roomOf = (ids, settings) => ({
    status: 'playing',
    selectedGame: GAME_TYPES.SUMO_ARENA,
    settings: { sumo_arena: settings },
    players: Object.fromEntries(ids.map((id, i) => [id, { id, name: id.toUpperCase(), slotIndex: i, avatar: { id: i ? 'cat' : 'fox' } }])),
  });
  const knockOut = (ctx, ids) => {
    ctx.sumoRuntime.fightAt = 0;
    for (const id of ids) ctx.sumoRuntime.players[id].x = 50;
    ctx.loop();
  };

  it('fills the ice up, with names, animals and colours of their own', async () => {
    const ctx = mockCtx();
    const room = roomOf(['a', 'b'], { bots: 6 });
    await initSumoArena(ctx, room);
    const start = ctx.last(EVENTS.SUMO_ROUND_STARTED);
    expect(Object.keys(start.players)).toHaveLength(6);
    expect(start.style).toBe('classic');
    const everyone = [...Object.values(room.players), ...Object.values(start.bots)];
    expect(new Set(everyone.map((p) => p.slotIndex)).size).toBe(6);
    expect(new Set(everyone.map((p) => p.avatar.id)).size).toBe(6);
  });

  it('can be won by one of them, without a win on the books', async () => {
    const ctx = mockCtx();
    const room = roomOf(['a', 'b'], { bots: 4, targetScore: 3 });
    await initSumoArena(ctx, room);
    room.gameState.scores.bot1 = 2;
    knockOut(ctx, ['a', 'b', 'bot2']);
    expect(ctx.last(EVENTS.SUMO_GAME_OVER)).toMatchObject({ winnerId: 'bot1', winnerName: room.gameState.bots.bot1.name });
    expect(ctx.wins).toEqual([]);
  });

  it('ends when only one person is left, however many computers still run around', async () => {
    const ctx = mockCtx();
    const room = roomOf(['a', 'b'], { bots: 6 });
    await initSumoArena(ctx, room);
    await eliminateSumoPlayer(ctx, room, 'b', 'forfeit');
    expect(room.status).toBe('finished');
    expect(ctx.wins).toEqual(['a']);
  });

  it('ends for a team when the last person of the other side leaves, but friends go on against computers', async () => {
    const ctx = mockCtx();
    const room = roomOf(['a', 'b', 'c', 'd'], { bots: 6, teamMode: 'teams', teamCount: 2 });
    await initSumoArena(ctx, room);
    Object.assign(room.gameState.teamMap, { a: 'A', b: 'A', c: 'B', d: 'B', bot1: 'A', bot2: 'B' });
    await eliminateSumoPlayer(ctx, room, 'c');
    expect(room.status).toBe('playing');
    expect(ctx.sumoRuntime && roundView(ctx.sumoRuntime).players.c.out).toBe(true);
    await eliminateSumoPlayer(ctx, room, 'd');
    expect(room.status).toBe('finished');
    expect(ctx.wins).toEqual(['a', 'b']);

    const friends = roomOf(['a', 'b', 'c', 'd'], { bots: 6, teamMode: 'teams', teamCount: 2 });
    const ctx2 = mockCtx();
    await initSumoArena(ctx2, friends);
    Object.assign(friends.gameState.teamMap, { a: 'A', b: 'A', c: 'A', d: 'A', bot1: 'B', bot2: 'B' });
    await eliminateSumoPlayer(ctx2, friends, 'c');
    expect(friends.status).toBe('playing');
  });

  it('plays the same arena again when the server lost its memory, and another one next round', async () => {
    const ctx = mockCtx();
    const room = roomOf(['a', 'b'], {});
    await initSumoArena(ctx, room);
    const { map } = room.gameState.rules;
    ctx.sumoRuntime = null;
    await handleSumoEvent(ctx, room, 'a', EVENTS.SUMO_INPUT, { mx: 0, my: 0, seq: 1 });
    expect(room.gameState.rules.map).toBe(map);
    knockOut(ctx, ['b']);
    await handleSumoAlarm(ctx, room, ctx.alarm.meta);
    expect(room.gameState.rules.map).not.toBe(map);
    expect(room.gameState.rules.card).toBeTruthy();
  });

  it('takes a brace, a charge and a snowball from the page', async () => {
    const ctx = mockCtx();
    const room = roomOf(['a', 'b', 'c'], {});
    await initSumoArena(ctx, room);
    ctx.sumoRuntime.fightAt = 0;
    await handleSumoEvent(ctx, room, 'a', EVENTS.SUMO_INPUT, { mx: 1, my: 0, ch: true, seq: 1 });
    expect(ctx.sumoRuntime.players.a.ch).toBe(true);
    await handleSumoEvent(ctx, room, 'a', EVENTS.SUMO_BRACE, { seq: 2 });
    expect(ctx.sumoRuntime.players.a).toMatchObject({ ch: false, seq: 2 });
    expect(ctx.sumoRuntime.players.a.brT).toBeGreaterThan(0);
    ctx.sumoRuntime.players.b.alive = false;
    await handleSumoEvent(ctx, room, 'b', EVENTS.SUMO_THROW, { x: 1, y: 1 });
    expect(ctx.sumoRuntime.snow).toHaveLength(1);
  });

  it('only accepts settings and numbers it knows', () => {
    expect(sanitizeSettings(GAME_TYPES.SUMO_ARENA, { play: 'x', mode: 'crown', map: 'moon', bots: 99, items: false })).toMatchObject({ play: 'new', mode: 'crown', map: 'random', bots: 0, items: false });
    expect(validateSumoDash({ dx: 1, dy: 0, k: 50, seq: 1 }).k).toBe(1);
    expect(validateSumoThrow({ x: NaN, y: 1 }).ok).toBe(false);
    expect(validateSumoThrow({ x: 1e9, y: 1 }).x).toBe(30);
    expect(GAME_META[GAME_TYPES.SUMO_ARENA].getRules()).toHaveLength(2);
  });
});

describe('Sumo: what the page predicts', () => {
  it.each(SUMO_MAP_IDS)('stays with the server on %s', (map) => {
    const rules = { ...RULES, map, card: 'wind' };
    const rt = createSumoRuntime(['a', 'b'], { now: 0, rules, seed: 5 });
    const view = structuredClone(roundView(rt));
    const predictor = new SumoPredictor('a');
    predictor.reset(view.players, { ...view, rules, fightAt: rt.fightAt });
    let worst = 0;
    // The same input on both sides; the server's word arrives 90 ms late
    const late = [];
    for (let t = rt.fightAt; t < rt.fightAt + 6000; t += 33) {
      const mx = Math.floor(t / 600) % 2 ? 0.6 : -0.6;
      rt.players.a.mx = mx;
      stepSumoRuntime(rt, t, DT);
      if (!rt.players.a.alive || !rt.players.b.alive) break;
      late.push({ at: t + 45, view: structuredClone(tickView(rt, t)) });
      predictor.step(t, DT, mx, 0);
      while (late.length && late[0].at <= t) predictor.onServerState(late.shift().view, t, 90);
      const off = predictor.offsets.a;
      if (off) worst = Math.max(worst, Math.hypot(off.x, off.y));
    }
    expect(worst).toBeLessThan(1.2);
  });
});

describe('Sumo: the tower', () => {
  it('only uses arenas, cards and animals that exist', () => {
    for (const floor of FLOORS) {
      expect(SUMO_MAP_IDS).toContain(floor.map);
      if (floor.card) expect(SUMO_CARD_IDS).toContain(floor.card);
      expect(floor.foes.length).toBeGreaterThan(0);
    }
  });

  it('can be played to an end on every floor', () => {
    FLOORS.forEach((floor, i) => {
      const bots = { me: { style: 'all', skill: 0.6 }, ...Object.fromEntries(floor.foes.map((foe, k) => [`bot${k}`, foe])) };
      const teams = floor.gang ? Object.fromEntries(Object.keys(bots).map((id) => [id, id === 'me' ? 'A' : 'B'])) : null;
      expect(playRound({ rules: { ...RULES, map: floor.map, card: floor.card || null, items: floor.items }, bots, teams, seed: i + 1 }).roundDone).toBe(true);
    });
  });
});

describe('Sumo: grip, the size of the ice and where items land', () => {
  const glide = (over = {}, card = null) => {
    const p = body('a', { vx: 6, ...over });
    const w = createSumoWorld({ skills: true, card });
    for (let i = 0; i < 240; i++) stepSumoPlayers([p], 1 / 60, w);
    return p.x;
  };

  it('stops a walker soon, but not somebody who was thrown', () => {
    expect(glide()).toBeLessThan(2);
    expect(glide({ slT: 0.8 })).toBeGreaterThan(glide() + 0.6);
    expect(glide({}, 'slick')).toBeGreaterThan(glide() * 1.6);
    expect(glide({ spk: 5 })).toBeLessThan(glide() * 0.75);
  });

  it('takes the grip from the one who is hit and leaves it to the one who hits', () => {
    const w = createSumoWorld({ skills: true });
    const [a, b] = [body('a', { x: -1.6 }), body('b')];
    applyDash(a, 1, 0);
    for (let i = 0; i < 6; i++) stepSumoPlayers([a, b], 1 / 60, w);
    expect(b.slT).toBeGreaterThan(0.3);
    expect(a.slT || 0).toBe(0);
    const rt = createSumoRuntime(['a', 'b'], { now: 0, rules: RULES });
    rt.players.a.slT = 0.5;
    expect(tickView(rt, 1).players.a.slT).toBe(0.5); // The page has to know, or it predicts a stop
  });

  it('gives more ice to more people', () => {
    const size = (n) => createSumoRuntime(Array.from({ length: n }, (_, i) => `p${i}`), { now: 0, rules: RULES }).tiles.length;
    expect([2, 4, 5, 7, 8, 10].map(size)).toEqual([91, 91, 127, 127, 169, 169]);
  });

  it.each(SUMO_MAP_IDS)('never drops an item at the rim or beside a hole on %s', (map) => {
    for (const n of [2, 6, 10]) {
      const rt = createSumoRuntime(Array.from({ length: n }, (_, i) => `p${i}`), { now: 0, rules: { ...RULES, map, items: true }, rng: rngOf(n) });
      let landed = 0;
      for (let i = 0; i < 40; i++) {
        Object.assign(rt, { items: [], nextItemAt: 0 });
        stepSumoRuntime(rt, rt.fightAt + 1, 0.001);
        for (const it of rt.items) {
          landed++;
          const tile = ALL_SUMO_TILES.reduce((a, b) => (Math.hypot(b.x - it.x, b.y - it.y) < Math.hypot(a.x - it.x, a.y - it.y) ? b : a));
          expect(tile.ring).toBeLessThanOrEqual(rt.world.rings - 2);
          for (let k = 0; k < 6; k++) expect(isSupported(it.x + Math.cos(k) * 1, it.y + Math.sin(k) * 1, rt.tiles)).toBe(true);
        }
      }
      expect(landed).toBeGreaterThan(30);
    }
  });
});
