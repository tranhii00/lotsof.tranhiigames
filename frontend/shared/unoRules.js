// UNO rules for the server and the page: classic (Mattel 42885) and Show 'Em No Mercy (Mattel HWV18),
// plus the house rules stacking, jump-in and 7-0. A match is plain data, so the room can store it.

export const UNO_COLORS = ['r', 'y', 'g', 'b'];
export const UNO_MODES = ['classic', 'nomercy'];
export const HAND_SIZE = 7;
export const MERCY_LIMIT = 25;
export const CATCH_GRACE_MS = 900; // Nobody can say UNO faster than their own card lands
const CATCH_PENALTY = 2;
const CHALLENGE_PENALTY = 2;
const KNOCKOUT_POINTS = 250;
const MAX_IDLE = 3;
const BIG_TABLE = 5; // From here on the rules for a full table: optional short hands and limit, and nobody is thrown out for sleeping
const AUTO_AFTER = 2; // Turns slept through until the table plays for somebody

const DRAW_VALUE = { d2: 2, d4: 4, w4: 4, wr4: 4, w6: 6, w10: 10 };

function buildDeck(mode) {
  const cards = [];
  const add = (c, v, n) => {
    for (let i = 0; i < n; i++) cards.push({ c, v });
  };
  const noMercy = mode === 'nomercy';
  for (const c of UNO_COLORS) {
    for (let n = 0; n <= 9; n++) add(c, String(n), n === 0 && !noMercy ? 1 : 2);
    if (noMercy) {
      for (const v of ['skip', 'rev', 'd2', 'all']) add(c, v, 3);
      for (const v of ['d4', 'skipall']) add(c, v, 2);
    } else {
      for (const v of ['skip', 'rev', 'd2']) add(c, v, 2);
    }
  }
  if (noMercy) {
    add('w', 'wr4', 8);
    add('w', 'roulette', 8);
    add('w', 'w6', 4);
    add('w', 'w10', 4);
  } else {
    add('w', 'wild', 4);
    add('w', 'w4', 4);
  }
  return cards;
}

const DECKS = { classic: buildDeck('classic'), nomercy: buildDeck('nomercy') };

/** One deck is not enough for a full table. */
export const deckCount = (mode, players) => (players > (mode === 'nomercy' ? 7 : 6) ? 2 : 1);
/** A card is a number: its place in the unshuffled deck, or in the second one lying behind it. */
export const cardOf = (mode, id) => DECKS[mode][id % DECKS[mode].length];
export const deckSize = (mode) => DECKS[mode].length;
export const isWild = (card) => card.c === 'w';
export const drawValue = (card) => DRAW_VALUE[card.v] || 0;

export function cardPoints(card) {
  if (isWild(card)) return 50;
  return /^\d$/.test(card.v) ? Number(card.v) : 20;
}

/** Which rules are on. No Mercy always stacks and always swaps on 7 and 0. */
export function houseRules(mode, settings) {
  const noMercy = mode === 'nomercy';
  return { stack: noMercy || settings.stack, sevenZero: noMercy || settings.sevenZero, jumpIn: settings.jumpIn };
}

function shuffle(list, rng) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

// ── Seats and sides ─────────────────────────────────────────────

export const activeIds = (m) => m.order.filter((id) => !m.out[id] && !m.quit[id]);
export const sideOf = (m, id) => (m.teams ? m.teams[id] : id);
const sidesLeft = (m, ids) => new Set(ids.map((id) => sideOf(m, id)));

/** The player `steps` places after `from`, walking over everybody still in the hand. */
export function seatAfter(m, from, steps = 1) {
  const size = m.order.length;
  const active = new Set(activeIds(m));
  if (active.size === 0) return null;
  let at = m.order.indexOf(from);
  let left = steps;
  while (left > 0) {
    at = (at + m.dir + size) % size;
    if (active.has(m.order[at])) left -= 1;
  }
  return m.order[at];
}

// ── What can be played (works on the match and on a player's view) ──

export const topCard = (m) => cardOf(m.mode, m.discard[m.discard.length - 1]);

function fitsPenalty(m, card) {
  const value = drawValue(card);
  if (!m.rules.stack || value === 0) return false;
  return m.mode === 'nomercy' ? value >= m.pendingValue : card.v === topCard(m).v;
}

/** Can the player whose turn it is put this card down? */
export function canPlay(m, cardId) {
  const card = cardOf(m.mode, cardId);
  if (m.phase === 'drawn') return cardId === m.drawn;
  if (m.phase !== 'play') return false;
  if (m.pending > 0) return fitsPenalty(m, card);
  return isWild(card) || card.c === m.color || card.v === topCard(m).v;
}

/** Jump-in: the very same card (colour and symbol), out of turn. */
export function canJumpIn(m, cardId) {
  if (!m.rules.jumpIn || (m.phase !== 'play' && m.phase !== 'drawn')) return false;
  const card = cardOf(m.mode, cardId);
  const top = topCard(m);
  return !isWild(card) && card.c === top.c && card.v === top.v && (m.pending === 0 || fitsPenalty(m, card));
}

export const needsColor = (card) => isWild(card) && card.v !== 'roulette';
export const needsTarget = (m, card, cardsLeft) => m.rules.sevenZero && card.v === '7' && cardsLeft > 0;

/** Cards left in hand after playing this one; Discard All takes its whole colour along. */
export function leftAfter(m, hand, cardId) {
  const card = cardOf(m.mode, cardId);
  return hand.filter((id) => id !== cardId && !(card.v === 'all' && cardOf(m.mode, id).c === card.c)).length;
}

/** May this player shout UNO now? Early (about to have one card) or late (one card, not said yet). */
export function canCallUno(m, id, hand) {
  if (m.said[id] || m.out[id] || m.quit[id] || m.phase === 'hand_over' || m.phase === 'over') return false;
  if (hand.length <= 2) return hand.length > 0;
  return m.turn === id && hand.some((c) => canPlay(m, c) && leftAfter(m, hand, c) === 1);
}

// ── Setting up ──────────────────────────────────────────────────

export function createUnoMatch(order, settings, { teams = null, starter = 0, rng = Math.random } = {}) {
  const big = order.length >= BIG_TABLE;
  const m = {
    big,
    decks: deckCount(settings.mode, order.length),
    handSize: (big && settings.handSize) || HAND_SIZE,
    limit: settings.mode === 'nomercy' ? MERCY_LIMIT : (big && settings.cap) || 0, // So many cards and you are out; 0 = no limit
    auto: {}, // { [id]: true }: asleep, the table plays for them
    mode: settings.mode,
    settings,
    rules: houseRules(settings.mode, settings),
    order,
    teams,
    starter,
    round: 0,
    scores: Object.fromEntries((teams ? [...new Set(Object.values(teams))].sort() : order).map((side) => [side, 0])),
    quit: {},
    idle: {},
    winners: null,
    how: null,
  };
  startHand(m, rng);
  return m;
}

export function startHand(m, rng = Math.random) {
  const deck = shuffle([...Array(deckSize(m.mode) * (m.decks || 1)).keys()], rng);
  m.out = {};
  m.round += 1;
  const players = activeIds(m);
  m.hands = Object.fromEntries(m.order.map((id) => [id, []]));
  for (let i = 0; i < (m.handSize || HAND_SIZE); i++) for (const id of players) m.hands[id].push(deck.pop());
  // Action and wild cards are not a fair start: turn the first number card
  const first = deck.findLastIndex((id) => /^\d$/.test(cardOf(m.mode, id).v));
  m.discard = deck.splice(first, 1);
  m.deck = deck;
  m.aside = []; // Hands of people who were knocked out; back in the game at the next shuffle
  m.color = topCard(m).c;
  m.dir = 1;
  m.turn = players[(m.starter + m.round - 1) % players.length];
  m.phase = 'play';
  m.drawn = null;
  m.pending = 0;
  m.pendingValue = 0;
  m.challenge = null;
  m.said = {};
  m.risk = null;
  m.result = null;
  m.n = (m.n || 0) + 1;
}

// ── Moving cards ────────────────────────────────────────────────

function takeFromDeck(m, events, rng) {
  if (m.deck.length === 0) {
    const top = m.discard.pop();
    m.deck = shuffle([...m.discard, ...m.aside], rng);
    m.discard = [top];
    m.aside = [];
    if (m.deck.length === 0) return null;
    events.push({ t: 'shuffle' });
  }
  return m.deck.pop();
}

function giveCard(m, id, card) {
  m.hands[id].push(card);
  m.said[id] = false;
  if (m.risk?.id === id) m.risk = null;
}

/** Hands out up to n cards and stops at the mercy limit. */
function drawCards(m, id, n, events, rng, why) {
  let got = 0;
  while (got < n && !tooMany(m, id)) {
    const card = takeFromDeck(m, events, rng);
    if (card === null) break;
    giveCard(m, id, card);
    got += 1;
  }
  events.push({ t: 'draw', by: id, n: got, why });
}

const limitOf = (m) => m.limit ?? (m.mode === 'nomercy' ? MERCY_LIMIT : 0);
const tooMany = (m, id) => limitOf(m) > 0 && m.hands[id].length >= limitOf(m);

/** Returns true when somebody was knocked out. */
function mercy(m, id, events) {
  if (!tooMany(m, id)) return false;
  m.out[id] = true;
  m.aside.push(...m.hands[id]);
  m.hands[id] = [];
  events.push({ t: 'out', who: id, n: limitOf(m) });
  return true;
}

// ── Turns ───────────────────────────────────────────────────────

function passTurn(m, to) {
  m.turn = to;
  m.phase = 'play';
  m.drawn = null;
}

function clearPenalty(m) {
  m.pending = 0;
  m.pendingValue = 0;
  m.challenge = null;
}

/** The current player takes every waiting card and loses the turn. */
function takePenalty(m, events, rng, extra = 0) {
  const id = m.turn;
  const next = seatAfter(m, id);
  const total = m.pending + extra;
  clearPenalty(m);
  drawCards(m, id, total, events, rng, 'penalty');
  const alone = mercy(m, id, events) && endIfAlone(m, events);
  if (!alone) passTurn(m, next);
}

/** Nothing to decide (no card to stack, nothing to challenge): the penalty lands at once. */
function settlePenalty(m, events, rng) {
  if (m.phase !== 'play' || m.pending === 0 || m.challenge) return;
  if (!m.hands[m.turn].some((c) => fitsPenalty(m, cardOf(m.mode, c)))) takePenalty(m, events, rng);
}

function endIfAlone(m, events) {
  const active = activeIds(m);
  if (sidesLeft(m, active).size > 1) return false;
  finishHand(m, active[0], 'mercy', events);
  return true;
}

function finishHand(m, winner, how, events) {
  const side = sideOf(m, winner);
  const mates = m.order.filter((id) => !m.quit[id] && sideOf(m, id) === side);
  let points = 0;
  for (const id of m.order) {
    if (sideOf(m, id) === side || m.quit[id]) continue;
    points += m.out[id] ? KNOCKOUT_POINTS : m.hands[id].reduce((sum, c) => sum + cardPoints(cardOf(m.mode, c)), 0);
  }
  m.scores[side] += points;
  m.result = { by: winner, side, winners: mates, how, points, hands: structuredClone(m.hands) };
  m.phase = 'hand_over';
  m.drawn = null;
  m.risk = null;
  clearPenalty(m);
  events.push({ t: 'win', by: winner, how, points });
  if (m.settings.target === 0 || m.scores[side] >= m.settings.target) {
    m.winners = mates;
    m.how = how;
    m.phase = 'over';
  }
}

// ── Actions ─────────────────────────────────────────────────────

const fail = (error) => ({ ok: false, error, events: [] });

function playCard(m, id, { card: cardId, color, target }, events, rng) {
  const hand = m.hands[id];
  if (!hand?.includes(cardId)) return 'Bạn không có lá này.';
  const jump = m.turn !== id;
  if (jump ? !canJumpIn(m, cardId) : !canPlay(m, cardId)) return 'Lá này chưa đánh được.';
  const card = cardOf(m.mode, cardId);
  const left = leftAfter(m, hand, cardId);
  if (needsColor(card) && !UNO_COLORS.includes(color)) return 'Bạn chưa chọn màu.';
  const others = activeIds(m).filter((other) => other !== id);
  const swapWith = needsTarget(m, card, left) ? (others.length === 1 ? others[0] : target) : null;
  if (swapWith !== null && !others.includes(swapWith)) return 'Bạn chưa chọn người để đổi bài.';

  // A +4 on top of another +4 is a stack, only the first one can be a bluff
  const bluff = card.v === 'w4' && m.pending === 0;
  const guilty = bluff && hand.some((c) => c !== cardId && cardOf(m.mode, c).c === m.color);

  const extra = card.v === 'all' ? hand.filter((c) => c !== cardId && cardOf(m.mode, c).c === card.c) : [];
  m.hands[id] = hand.filter((c) => c !== cardId && !extra.includes(c));
  m.discard.push(...extra, cardId);
  m.color = needsColor(card) ? color : isWild(card) ? m.color : card.c;
  m.turn = id;
  m.phase = 'play';
  m.drawn = null;
  events.push({ t: 'play', by: id, card: cardId, color: m.color, jump, extra });

  if (left === 1) {
    if (!m.said[id]) m.risk = { id };
  } else m.said[id] = false;

  const value = drawValue(card);
  if (left === 0) {
    if (value > 0 && !(card.v === 'wr4' && others.length === 1)) {
      if (card.v === 'wr4') m.dir = -m.dir;
      const victim = seatAfter(m, id);
      drawCards(m, victim, m.pending + value, events, rng, 'penalty');
      mercy(m, victim, events);
    }
    finishHand(m, id, 'win', events);
    return null;
  }

  if (value > 0) {
    if (card.v === 'wr4') {
      m.dir = -m.dir;
      events.push({ t: 'reverse' });
    }
    m.pending += value;
    m.pendingValue = value;
    m.challenge = bluff ? { by: id, guilty } : null;
    // With two players Wild Reverse Draw 4 comes back to whoever played it
    passTurn(m, card.v === 'wr4' && others.length === 1 ? id : seatAfter(m, id));
    settlePenalty(m, events, rng);
    return null;
  }

  if (card.v === 'rev' && others.length > 1) {
    m.dir = -m.dir;
    events.push({ t: 'reverse' });
    passTurn(m, seatAfter(m, id));
  } else if (card.v === 'skip' || card.v === 'rev') {
    events.push({ t: 'skip', who: [seatAfter(m, id)] });
    passTurn(m, seatAfter(m, id, 2));
  } else if (card.v === 'skipall') {
    events.push({ t: 'skip', who: others });
    passTurn(m, id);
  } else if (card.v === 'roulette') {
    passTurn(m, seatAfter(m, id));
    m.phase = 'roulette';
  } else {
    if (swapWith !== null) {
      [m.hands[id], m.hands[swapWith]] = [m.hands[swapWith], m.hands[id]];
      handsMoved(m, [id, swapWith]);
      events.push({ t: 'swap', by: id, with: swapWith });
    } else if (card.v === '0' && m.rules.sevenZero) {
      const ids = activeIds(m);
      const old = { ...m.hands };
      for (const from of ids) m.hands[seatAfter(m, from)] = old[from];
      handsMoved(m, ids);
      events.push({ t: 'rotate', dir: m.dir });
    }
    passTurn(m, seatAfter(m, id));
  }
  return null;
}

/** Whoever got one card by a swap did not play down to it, so nobody can be caught for it. */
function handsMoved(m, ids) {
  for (const id of ids) m.said[id] = m.hands[id].length === 1;
  if (m.risk && ids.includes(m.risk.id)) m.risk = null;
}

function drawTurn(m, id, events, rng) {
  if (m.turn !== id || m.phase !== 'play') return 'Chưa tới lượt bạn bốc bài.';
  if (m.pending > 0) {
    m.risk = null;
    takePenalty(m, events, rng);
    return null;
  }
  const noMercy = m.mode === 'nomercy';
  if (noMercy && m.hands[id].some((c) => canPlay(m, c))) return 'No Mercy: có lá đánh được thì phải đánh.';
  m.risk = null;
  let card = null;
  let got = 0;
  do {
    card = takeFromDeck(m, events, rng);
    if (card === null) break;
    giveCard(m, id, card);
    got += 1;
  } while (noMercy && !canPlay(m, card) && !tooMany(m, id));
  events.push({ t: 'draw', by: id, n: got, why: 'turn' });
  const next = seatAfter(m, id);
  if (mercy(m, id, events)) {
    if (!endIfAlone(m, events)) passTurn(m, next);
  } else if (card !== null && canPlay(m, card)) {
    m.phase = 'drawn';
    m.drawn = card;
  } else passTurn(m, next);
  return null;
}

function keepCard(m, id) {
  if (m.turn !== id || m.phase !== 'drawn') return 'Bạn chưa bốc lá nào.';
  if (m.mode === 'nomercy') return 'No Mercy: bốc được lá hợp lệ thì phải đánh.';
  passTurn(m, seatAfter(m, id));
  return null;
}

function challengeWild(m, id, events, rng) {
  if (m.turn !== id || !m.challenge) return 'Không có lá +4 nào để bắt bài.';
  const { by, guilty } = m.challenge;
  m.risk = null;
  events.push({ t: 'challenge', by: id, who: by, guilty, hand: [...m.hands[by]] });
  if (guilty) {
    const total = m.pending;
    clearPenalty(m);
    drawCards(m, by, total, events, rng, 'caught');
    if (mercy(m, by, events) && endIfAlone(m, events)) return null;
    passTurn(m, id);
  } else takePenalty(m, events, rng, CHALLENGE_PENALTY);
  return null;
}

function spinRoulette(m, id, color, events, rng) {
  if (m.turn !== id || m.phase !== 'roulette') return 'Chưa tới lượt bạn chọn màu.';
  if (!UNO_COLORS.includes(color)) return 'Bạn chưa chọn màu.';
  m.risk = null;
  m.color = color;
  const next = seatAfter(m, id);
  const cards = [];
  while (!tooMany(m, id)) {
    const card = takeFromDeck(m, events, rng);
    if (card === null) break;
    giveCard(m, id, card);
    cards.push(card);
    if (cardOf(m.mode, card).c === color) break;
  }
  events.push({ t: 'roulette', by: id, color, cards });
  const alone = mercy(m, id, events) && endIfAlone(m, events);
  if (!alone) passTurn(m, next);
  return null;
}

function callUno(m, id, events) {
  if (!canCallUno(m, id, m.hands[id] || [])) return 'Chưa tới lúc hô UNO.';
  m.said[id] = true;
  if (m.risk?.id === id) m.risk = null;
  events.push({ t: 'uno', by: id });
  return null;
}

function catchPlayer(m, id, events, rng) {
  const who = m.risk?.id;
  if (!who || who === id) return 'Không bắt kịp rồi.';
  m.risk = null;
  events.push({ t: 'catch', by: id, who });
  drawCards(m, who, CATCH_PENALTY, events, rng, 'caught');
  if (mercy(m, who, events) && !endIfAlone(m, events) && m.turn === who) passTurn(m, seatAfter(m, who));
  return null;
}

/**
 * One thing a player does: play {card,color,target} | draw | keep | challenge | color {color} | uno | catch | back.
 * Returns { ok, error, events }; the events tell the page what to show.
 */
export function act(m, id, action, rng = Math.random) {
  if (m.phase === 'hand_over' || m.phase === 'over') return fail('Ván này xong rồi.');
  if (!activeIds(m).includes(id)) return fail('Bạn không còn trong ván này.');
  const events = [];
  const riskBefore = m.risk;
  let error;
  switch (action.t) {
    case 'play':
      error = playCard(m, id, action, events, rng);
      // The next player started: too late to catch the one before
      if (!error && m.risk === riskBefore) m.risk = null;
      break;
    case 'draw':
      error = drawTurn(m, id, events, rng);
      break;
    case 'keep':
      error = keepCard(m, id);
      break;
    case 'challenge':
      error = challengeWild(m, id, events, rng);
      break;
    case 'color':
      error = spinRoulette(m, id, action.color, events, rng);
      break;
    case 'uno':
      error = callUno(m, id, events);
      break;
    case 'catch':
      error = catchPlayer(m, id, events, rng);
      break;
    case 'back': // Awake again: no more playing for me
      if (m.auto?.[id]) events.push({ t: 'back', by: id });
      else error = 'Bạn đang tự chơi mà.';
      break;
    default:
      error = 'Thao tác không hợp lệ.';
  }
  if (error) return fail(error);
  if (action.t !== 'uno' && action.t !== 'catch') {
    m.idle[id] = 0;
    if (m.auto) m.auto[id] = false;
  }
  m.n += 1;
  return { ok: true, error: null, events };
}

export function favouriteColor(m, hand) {
  const count = (c) => hand.filter((id) => cardOf(m.mode, id).c === c).length;
  return UNO_COLORS.reduce((best, c) => (count(c) > count(best) ? c : best), m.color);
}

/**
 * The clock ran out: do the plainest legal thing. `out` means they slept too often. At a full table nobody is thrown
 * out: after two turns the table plays for them, sensibly enough not to spoil the game for the others.
 */
export function applyTimeout(m, rng = Math.random) {
  const by = m.turn;
  const count = (m.idle[by] || 0) + 1;
  const auto = Boolean(m.big) && count >= AUTO_AFTER;
  const events = [{ t: 'timeout', by, count, ...(m.big ? { auto } : {}) }];
  if (count >= MAX_IDLE && !m.big) return { by, count, out: true, events };
  const run = (action) => events.push(...act(m, by, action, rng).events);
  const color = favouriteColor(m, m.hands[by]);
  const forced = () => {
    const others = activeIds(m).filter((id) => id !== by);
    const target = others.reduce((a, b) => (m.hands[b].length < m.hands[a].length ? b : a));
    run({ t: 'play', card: m.drawn, color, target });
  };
  if (m.phase === 'roulette') run({ t: 'color', color });
  else if (m.phase === 'drawn' && (auto || m.mode === 'nomercy')) forced();
  else if (m.phase === 'drawn') run({ t: 'keep' });
  else {
    const can = (auto || m.mode === 'nomercy') && m.pending === 0 ? m.hands[by].filter((c) => canPlay(m, c)) : [];
    const playable = (auto ? can.find((c) => !isWild(cardOf(m.mode, c))) : undefined) ?? can[0]; // Never a bluff in somebody else's name
    if (playable !== undefined) {
      if (auto && m.hands[by].length === 2) run({ t: 'uno' });
      m.phase = 'drawn';
      m.drawn = playable;
      forced();
    } else {
      run({ t: 'draw' });
      if (m.turn === by && m.phase === 'drawn') {
        if (auto || m.mode === 'nomercy') forced();
        else run({ t: 'keep' });
      }
    }
  }
  m.idle[by] = count;
  if (auto) m.auto = { ...m.auto, [by]: true };
  return { by, count, out: false, events };
}

/** Somebody left for good. Returns null when there was nothing to do. */
export function removeUnoPlayer(m, id, reason) {
  if (m.winners || m.quit[id] || !m.order.includes(id)) return null;
  const events = [{ t: 'quit', who: id }];
  const next = m.turn === id && !m.out[id] ? seatAfter(m, id) : m.turn;
  m.quit[id] = reason;
  m.aside.push(...m.hands[id]);
  m.hands[id] = [];
  if (m.risk?.id === id) m.risk = null;
  const here = m.order.filter((p) => !m.quit[p]);
  if (sidesLeft(m, here).size <= 1) {
    m.winners = here;
    m.how = reason;
    m.phase = 'over';
  } else if (m.phase !== 'hand_over') {
    if (m.turn === id) {
      clearPenalty(m);
      passTurn(m, next);
    } else if (m.challenge?.by === id) m.challenge = null;
    if (!endIfAlone(m, events)) settlePenalty(m, events, Math.random);
  }
  m.n += 1;
  return events;
}

// ── What one person may see ─────────────────────────────────────

/** Two partners see each other's cards. In a bigger team that would give too much away: they only have the team chat. */
function partnerOf(m, id) {
  const mates = m.teams ? m.order.filter((p) => p !== id && m.teams[p] === m.teams[id]) : [];
  return mates.length === 1 ? mates[0] : undefined;
}

export function viewUno(m, viewer) {
  const partner = partnerOf(m, viewer);
  const mayChallenge = Boolean(m.challenge) && m.turn === viewer;
  return {
    mode: m.mode,
    settings: m.settings,
    rules: m.rules,
    order: m.order,
    teams: m.teams,
    counts: Object.fromEntries(m.order.map((id) => [id, m.hands[id].length])),
    hand: m.hands[viewer] || [],
    partner: partner ? { id: partner, hand: m.hands[partner] } : null,
    discard: m.discard.slice(-5),
    deckLeft: m.deck.length,
    color: m.color,
    dir: m.dir,
    turn: m.turn,
    phase: m.phase,
    drawn: m.turn === viewer ? m.drawn : null,
    pending: m.pending,
    pendingValue: m.pendingValue,
    mayChallenge,
    said: m.said,
    risk: m.risk?.id ?? null,
    out: m.out,
    quit: m.quit,
    auto: m.auto || {},
    limit: limitOf(m),
    scores: m.scores,
    round: m.round,
    result: m.result,
    winners: m.winners,
    n: m.n,
  };
}

/** Hides the hand shown in a challenge from everybody but the two people in it. */
export function viewEvents(events, viewer) {
  return events.map((e) => (e.t === 'challenge' && viewer !== e.by && viewer !== e.who ? { ...e, hand: null } : e));
}
