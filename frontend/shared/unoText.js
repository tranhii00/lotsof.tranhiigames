// How long the page needs to show what happened. The server adds it to the turn clock, so watching costs nobody time.

const EVENT_MS = {
  deal: () => 1_500,
  play: (e) => (e.extra?.length ? 900 : 450),
  draw: (e) => 250 + Math.min(e.n, 10) * 90,
  skip: () => 450,
  reverse: () => 450,
  swap: () => 1_100,
  rotate: () => 1_100,
  challenge: () => 2_600,
  roulette: (e) => 700 + Math.min(e.cards.length, 12) * 220,
  shuffle: () => 500,
  out: () => 1_300,
  catch: () => 700,
  uno: () => 0,
  timeout: () => 500,
  quit: () => 500,
  win: () => 0,
};

/** With six people and more everything goes faster, or one round of the table would take forever. */
export const eventMs = (e, players = 2) => Math.round((EVENT_MS[e.t]?.(e) ?? 0) * (players >= 6 ? 0.65 : 1));
export const unoShowMs = (events, players) => events.reduce((sum, e) => sum + eventMs(e, players), 0);
