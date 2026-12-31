// Computer players of Sumo Arena. They see what a person sees (no hidden plans of the falling tiles), decide a few
// times a second and miss a little, depending on their skill.
import { AVATARS, SUMO_CONFIG } from './protocol.js';
import { BALL, ballAt, beamAt } from './sumoMaps.js';
import { ALL_SUMO_TILES, TILE_GONE, TILE_WARN, chargeOf, isSliding, tileAt } from './sumoPhysics.js';

/** skill 0..1: speed of thought and aim. charge, brace, greed 0..1: how often. bold: how far from the middle it dares to go. */
export const SUMO_STYLES = {
  rusher: { label: 'Hung hăng', charge: 0.15, brace: 0.15, greed: 0.3, bold: 0.9 },
  guard: { label: 'Thủ chắc', charge: 0.3, brace: 0.85, greed: 0.2, bold: 0.2 },
  charger: { label: 'Húc nặng', charge: 0.95, brace: 0.2, greed: 0.3, bold: 0.6 },
  thief: { label: 'Mê đồ', charge: 0.35, brace: 0.35, greed: 1, bold: 0.5 },
  all: { label: 'Toàn diện', charge: 0.6, brace: 0.6, greed: 0.7, bold: 0.6 },
};
const STYLE_IDS = Object.keys(SUMO_STYLES);

/** Computer players for a room: the names and animals nobody uses yet. count: how many. */
export function makeSumoBots(count, taken = [], rng = Math.random) {
  const used = new Set(taken);
  const free = AVATARS.filter((a) => !used.has(a.id));
  return Array.from({ length: count }, (_, i) => {
    const avatar = (free.length ? free.splice(Math.floor(rng() * free.length), 1)[0] : AVATARS[i % AVATARS.length]);
    return { id: `bot${i + 1}`, name: `Máy ${avatar.name}`, avatar, bot: true, style: STYLE_IDS[i % STYLE_IDS.length], skill: 0.45 + 0.1 * (i % 4) };
  });
}

const good = (rt, id) => id >= 0 && id < rt.tiles.length && rt.tiles[id] !== TILE_GONE && rt.tiles[id] !== TILE_WARN;
const solidAt = (rt, x, y) => good(rt, tileAt(x, y));
const AROUND = Array.from({ length: 6 }, (_, i) => [Math.cos((i * Math.PI) / 3) * 1.75, Math.sin((i * Math.PI) / 3) * 1.75]);
const roomAt = (rt, x, y) => AROUND.reduce((n, [dx, dy]) => n + (solidAt(rt, x + dx, y + dy) ? 1 : 0), 0);

function homeOf(rt, p) {
  let best = null;
  let most = -Infinity;
  for (let id = 0; id < rt.tiles.length; id++) {
    if (!good(rt, id)) continue;
    const t = ALL_SUMO_TILES[id];
    const score = roomAt(rt, t.x, t.y) * 0.9 - t.ring * 0.25 - Math.hypot(t.x - p.x, t.y - p.y) * 0.7;
    if (score > most) [best, most] = [t, score];
  }
  return best || { x: 0, y: 0 };
}

const toward = (from, to) => {
  const [x, y] = [to.x - from.x, to.y - from.y];
  const d = Math.hypot(x, y) || 1;
  return { x: x / d, y: y / d, d };
};

/** Where it hurts to stand in a moment: the way out as a direction, or null. */
function dodge(rt, p) {
  const w = rt.world;
  if (w?.map === 'beam') {
    const { angle, speed, reach } = beamAt(w, w.t + 0.35);
    const r = Math.hypot(p.x, p.y);
    if (r > reach + 1.2) return null;
    const mine = Math.atan2(p.y, p.x);
    let ahead = (mine - angle) * Math.sign(speed || 1);
    ahead = ((ahead % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    if (ahead * Math.max(r, 1) > 2.4) return null;
    const s = Math.sign(speed || 1);
    return { x: (-p.y / (r || 1)) * s - (p.x / (r || 1)) * 0.25, y: (p.x / (r || 1)) * s - (p.y / (r || 1)) * 0.25 };
  }
  if (w?.map === 'snowball') {
    const ball = ballAt(w, w.t + 0.2);
    if (!ball) return null;
    const side = (p.x - ball.x) * -ball.dy + (p.y - ball.y) * ball.dx;
    const along = (p.x - ball.x) * ball.dx + (p.y - ball.y) * ball.dy;
    if (along < -1 || Math.abs(side) > BALL.RADIUS + 1.1 || (!ball.warn && along > 9)) return null;
    const s = side >= 0 ? 1 : -1;
    return { x: -ball.dy * s, y: ball.dx * s };
  }
  return null;
}

/**
 * One computer player's turn. bot: { style, skill, foeOnly }, memo: what it remembers.
 * Returns { mx, my, ch, dash: {dx, dy, k} | null, brace, throwAt: {x, y} | null }.
 */
export function thinkSumo(rt, p, bot, memo, now, rng) {
  const style = SUMO_STYLES[bot.style] || SUMO_STYLES.all;
  const skill = bot.skill ?? 0.5;
  const out = { mx: p.mx, my: p.my, ch: Boolean(p.ch), dash: null, brace: false, throwAt: null };
  const mine = (o) => Boolean(rt.teams && rt.teams[o.id] === rt.teams[p.id]);
  const foes = Object.values(rt.players).filter((o) => o.alive && o.id !== p.id && !mine(o));

  if (!p.alive) {
    if (now < (memo.throwAt || 0) || foes.length === 0) return out;
    if (memo.throwAt) {
      const foe = foes[Math.floor(rng() * foes.length)];
      const miss = (1 - skill) * 2.4;
      out.throwAt = { x: foe.x + foe.vx * 0.5 + (rng() - 0.5) * miss, y: foe.y + foe.vy * 0.5 + (rng() - 0.5) * miss };
    }
    memo.throwAt = now + 3500 + rng() * 3500;
    return out;
  }

  // Somebody flies at me: seen once per dash, answered after a moment
  if (rt.rules.skills && !(p.bcT > 0)) {
    for (const foe of foes) {
      const comes = foe.dashT > 0 && toward(foe, p);
      if (!comes || comes.d > 3.4 || foe.vx * comes.x + foe.vy * comes.y < 6) continue;
      if (memo.saw?.[foe.id] > now) continue;
      memo.saw = { ...memo.saw, [foe.id]: now + 600 };
      if (rng() < style.brace * (0.35 + 0.65 * skill)) memo.braceAt = now + 150 - 120 * skill;
    }
    if (memo.braceAt && now >= memo.braceAt) {
      memo.braceAt = 0;
      return { ...out, ch: false, brace: true };
    }
  }

  if (now < (memo.nextAt || 0)) return out;
  memo.nextAt = now + (330 - 230 * skill) * (0.8 + rng() * 0.4);

  const steer = (d, k = 1) => {
    out.mx = d.x * k;
    out.my = d.y * k;
  };
  // How far ahead it looks for the edge: braking takes longer without grip
  const coast = isSliding(p) || !rt.rules.skills ? 0.3 + 0.12 * skill : 0.2 + 0.08 * skill;
  const [ax, ay] = [p.x + p.vx * coast, p.y + p.vy * coast];
  if (!solidAt(rt, p.x, p.y) || !solidAt(rt, ax, ay)) {
    const home = homeOf(rt, p);
    const back = toward({ x: ax, y: ay }, home);
    steer(back);
    out.ch = false;
    // Too late to brake: a dash back onto the ice
    if (!solidAt(rt, ax, ay) && p.cdT <= 0 && skill > 0.35 && Math.hypot(p.vx, p.vy) > 4 && back.d > 1.2) out.dash = { dx: back.x, dy: back.y, k: 0 };
    return out;
  }
  const away = dodge(rt, p);
  if (away && rng() < 0.35 + skill * 0.65) {
    steer(away);
    return out;
  }

  const crown = rt.crown;
  const holding = crown?.by === p.id;
  const edge = (o) => 6 - roomAt(rt, o.x, o.y);
  let target = null;
  let most = -Infinity;
  for (const foe of foes) {
    if (foe.safe > 0) continue;
    const score = -Math.hypot(foe.x - p.x, foe.y - p.y) + edge(foe) * 0.7 + (crown?.by === foe.id ? 9 : 0) + (foe.heat || 0) * 0.015 + (memo.target === foe.id ? 1 : 0) - (foe.brT > 0 ? 3 : 0);
    if (score > most) [target, most] = [foe, score];
  }
  memo.target = target?.id;

  if (holding && target) {
    const nearest = foes.reduce((a, b) => (Math.hypot(b.x - p.x, b.y - p.y) < Math.hypot(a.x - p.x, a.y - p.y) ? b : a));
    const run = toward(nearest, p);
    const home = toward(p, homeOf(rt, p));
    const k = run.d < 4.5 ? 0.9 : 0.2;
    steer(toward({ x: 0, y: 0 }, { x: run.x * k + home.x * 0.8, y: run.y * k + home.y * 0.8 }));
    out.ch = false;
    return out;
  }
  if (crown && !crown.by) {
    steer(toward(p, crown));
    out.ch = false;
    return out;
  }
  const item = rt.items
    .filter((it) => good(rt, tileAt(it.x, it.y)))
    .map((it) => ({ it, d: Math.hypot(it.x - p.x, it.y - p.y) }))
    .sort((a, b) => a.d - b.d)[0];
  if (item && item.d < 2 + 4.5 * style.greed && !(target && Math.hypot(target.x - p.x, target.y - p.y) < 1.8)) {
    steer(toward(p, item.it));
    out.ch = false;
    return out;
  }
  if (!target) {
    steer(toward(p, homeOf(rt, p)), 0.4);
    out.ch = false;
    return out;
  }

  const gap = Math.hypot(target.x - p.x, target.y - p.y);
  const lead = Math.min(0.45, gap / 12) * (0.4 + skill * 0.6);
  const aim = toward(p, { x: target.x + target.vx * lead, y: target.y + target.vy * lead });
  const turn = (rng() - 0.5) * (1 - skill) * 0.9;
  const dir = { x: aim.x * Math.cos(turn) - aim.y * Math.sin(turn), y: aim.y * Math.cos(turn) + aim.x * Math.sin(turn) };
  const reach = 3.3 + 1.3 * chargeOf(p) + (p.spr ? 1 : 0);
  // Not over the edge myself: the way behind the target has to hold unless the hit is certain
  const past = Math.min(reach, gap + 1);
  const sure = solidAt(rt, p.x + dir.x * past * 0.75, p.y + dir.y * past * 0.75) || (gap < 2 && rng() < style.bold);
  const ready = p.cdT <= 0 && !(p.stT > 0);
  const waitForIt = rt.rules.skills && ready && (p.ch || (gap > 2.2 && gap < 6.5 && rng() < style.charge * (0.4 + skill * 0.6)));

  if (waitForIt) {
    if (!p.ch) {
      memo.want = 0.45 + rng() * 0.55;
      memo.holdUntil = now + 1700;
    }
    out.ch = true;
    steer(aim, 1);
    const full = chargeOf(p) >= memo.want;
    if (((full && gap < reach) || (gap < 1.9 && chargeOf(p) > 0.2)) && sure) {
      out.dash = { dx: dir.x, dy: dir.y, k: chargeOf(p) };
      out.ch = false;
    } else if (now > memo.holdUntil) out.ch = false;
    return out;
  }
  out.ch = false;
  if (ready && gap < reach && sure && rng() < 0.45 + skill * 0.5) {
    out.dash = { dx: dir.x, dy: dir.y, k: 0 };
    steer(dir);
    return out;
  }
  // Between dashes: stay on the inside of the other one, or keep off while the dash comes back
  const home = homeOf(rt, p);
  const inner = { x: target.x + (home.x - target.x) * 0.35, y: target.y + (home.y - target.y) * 0.35 };
  const to = toward(p, ready ? (edge(p) > edge(target) ? inner : target) : home);
  const near = ready ? 0.95 : 0.55;
  steer(to, near);
  if (!ready && gap < 2.6) steer(toward({ x: 0, y: 0 }, { x: to.x - aim.x * 0.8, y: to.y - aim.y * 0.8 }));
  return out;
}

/** Everybody who is not steered by a person. Returns what happened, for the events of the round. */
export function runSumoBots(rt, now, { dash, brace, throwSnow }) {
  for (const [id, bot] of Object.entries(rt.bots)) {
    const p = rt.players[id];
    if (!p) continue;
    const memo = (rt.memos[id] ??= {});
    const act = thinkSumo(rt, p, bot, memo, now, rt.rng);
    if (act.throwAt) throwSnow(id, act.throwAt.x, act.throwAt.y);
    if (!p.alive) continue;
    p.mx = act.mx;
    p.my = act.my;
    p.ch = act.ch;
    if (act.brace) brace(id);
    else if (act.dash) dash(id, act.dash.dx, act.dash.dy, act.dash.k);
  }
}
