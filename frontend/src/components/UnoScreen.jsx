import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CATCH_GRACE_MS,
  canCallUno,
  canJumpIn,
  canPlay,
  cardOf,
  leftAfter,
  needsColor,
  needsTarget,
  seatAfter,
} from '../../shared/unoRules.js';
import { eventMs } from '../../shared/unoText.js';
import { useElementSize, useFitHeight } from '../hooks/useFitHeight';
import { usePlayback } from '../hooks/usePlayback';
import { useStillTouch } from '../hooks/useStillTouch';
import { useRoom } from '../state/RoomContext';
import { tellApart } from '../utils/names';
import { sfx } from '../utils/sfx';
import { detectTouch } from '../utils/touch';
import { isUiFocused } from '../utils/uiFocus';
import { CARD_COLORS, COLOR_NAMES, applyUnoEvent, cardName, layoutHand, sortHand, unoHint, unoShout } from '../utils/unoPlayback';
import GameShell from './GameShell';
import { QuickEmotes, Shout, useShout, useTableTalk } from './TableTalk';
import { UnoBack, UnoDefs, unoBackHtml } from './UnoCard';
import { ColorPicker, DiscardPile, HandCard, HandResult, Seat, ShowCards, flyIn } from './UnoParts';
import styles from './UnoScreen.module.css';

const EMPTY = [];

/** Less than this of a card in sight and a thumb may hit the one beside it. */
const THUMB_PX = 40;

/** What a team of three and more can tell each other; two partners simply see their cards. */
const TEAM_WORDS = ['Cần màu đỏ', 'Cần màu vàng', 'Cần xanh lá', 'Cần xanh dương'];

/** Seats clockwise from the bottom, for two to four people. More sit in an arc, or in two rows on a phone. */
const PLACES = { 1: ['bottom'], 2: ['bottom', 'top'], 3: ['bottom', 'left', 'right'], 4: ['bottom', 'left', 'top', 'right'] };

export default function UnoScreen({
  roomId,
  uno,
  players,
  playersList = [],
  mePlayer,
  oppPlayer,
  socketId: me,
  chatMsgs,
  onAction,
  onChat,
  onForfeit,
  onLeave,
}) {
  const { awayIds } = useRoom();
  const tableRef = useRef(null);
  const layerRef = useRef(null);
  const deckRef = useRef(null);
  const pileRef = useRef(null);
  const handRef = useRef(null);
  const seatRefs = useRef({});
  const comesFrom = useRef(null); // The card on its way to the pile
  const enterFrom = useRef(null); // Where new cards in my hand come from
  const pressed = useRef(null); // My own card, before the server says yes
  const [touchUi] = useState(detectTouch);
  const [shout, setShout] = useShout();
  const [reveal, setReveal] = useState(null);
  const [toast, setToast] = useState('');
  const [pick, setPick] = useState(null); // { kind: 'color' | 'target', card }
  const [chosen, setChosen] = useState(null); // Card selected with the arrow keys
  const [mayCatch, setMayCatch] = useState(false);
  const talk = useTableTalk(chatMsgs);
  useFitHeight(tableRef);
  useStillTouch(tableRef);
  const size = useElementSize(tableRef, { w: 360, h: 480 });

  const labels = useMemo(() => tellApart(Object.entries(players).map(([id, p]) => ({ id, name: p.name }))), [players]);
  const nameOf = useCallback((id) => (id === me ? 'Bạn' : players[id]?.name || 'Người chơi'), [me, players]);
  const rectOf = useCallback((id) => {
    if (id === 'deck') return deckRef.current?.getBoundingClientRect();
    if (id === me && handRef.current) {
      const r = handRef.current.getBoundingClientRect();
      return { left: r.left + r.width / 2 - 25, top: r.top + r.height / 2 - 37, width: 50, height: 75 };
    }
    return seatRefs.current[id]?.getBoundingClientRect();
  }, [me]);

  /** Card backs that travel over the table and vanish. */
  const flyBacks = useCallback((from, to, n) => {
    const layer = layerRef.current;
    const a = rectOf(from);
    const b = rectOf(to);
    if (!layer || !a || !b || document.hidden) return;
    const box = layer.getBoundingClientRect();
    for (let i = 0; i < Math.min(n, 7); i++) {
      const el = document.createElement('span');
      el.className = styles.flyer;
      el.innerHTML = unoBackHtml();
      el.style.left = `${b.left + b.width / 2 - box.left - 22}px`;
      el.style.top = `${b.top + b.height / 2 - box.top - 33}px`;
      layer.append(el);
      flyIn(el, a, { delay: i * 70, spin: 200, ms: 420 });
      setTimeout(() => el.remove(), 430 + i * 70);
    }
  }, [rectOf]);

  const onEvent = useCallback((e, { before, hurry }) => {
    const text = unoShout(e, nameOf, me);
    if (text) setShout({ ...text, key: Math.random(), color: before?.color });
    enterFrom.current = null;
    setReveal(null);
    if (hurry) return;
    const buzz = (pattern) => touchUi && navigator.vibrate?.(pattern);
    switch (e.t) {
      case 'deal':
        setShout(null);
        enterFrom.current = { rect: rectOf('deck'), n: 0 };
        for (const id of Object.keys(seatRefs.current)) if (id !== me) flyBacks('deck', id, e.few ? 3 : 7);
        sfx.playShuffle();
        break;
      case 'play': {
        const mine = pressed.current?.id === e.card ? pressed.current.rect : null;
        comesFrom.current = { id: e.card, rect: mine || rectOf(e.by) };
        pressed.current = null;
        sfx.playCard(e.extra.length > 0);
        break;
      }
      case 'draw':
        if (e.by === me) enterFrom.current = { rect: rectOf('deck'), n: 0 };
        else flyBacks('deck', e.by, e.n);
        sfx.playCardDraw(e.n);
        if (e.why === 'penalty' && e.n > 0) sfx.playPenalty(e.n);
        if (e.by === me && e.why !== 'turn') buzz([30, 40, 30]);
        break;
      case 'swap':
        flyBacks(e.by, e.with, 5);
        flyBacks(e.with, e.by, 5);
        if (e.by === me || e.with === me) enterFrom.current = { rect: rectOf(e.by === me ? e.with : e.by), n: 0 };
        sfx.playShuffle();
        break;
      case 'rotate': {
        const ids = before.order.filter((id) => !before.out[id] && !before.quit[id]);
        const order = e.dir > 0 ? ids : [...ids].reverse();
        order.forEach((id, i) => {
          const to = order[(i + 1) % order.length];
          flyBacks(id, to, 5);
          if (to === me) enterFrom.current = { rect: rectOf(id), n: 0 };
        });
        sfx.playShuffle();
        break;
      }
      case 'uno':
        sfx.playUno();
        break;
      case 'catch':
        sfx.playCatch();
        if (e.who === me) buzz([40, 50, 90]);
        break;
      case 'skip':
        sfx.playSkip();
        break;
      case 'reverse':
        sfx.playReverse();
        break;
      case 'challenge':
        if (e.hand) setReveal({ title: `Bài của ${nameOf(e.who)}`, cards: e.hand, key: Math.random() });
        if (e.guilty) sfx.playCatch();
        else sfx.playBuzzer();
        break;
      case 'roulette':
        setShout(null);
        setReveal({ title: `${nameOf(e.by)} lật tới khi ra màu ${COLOR_NAMES[e.color].toLowerCase()}: ${e.cards.length} lá`, cards: e.cards, stepMs: before?.order.length >= 6 ? 130 : 200, key: Math.random() });
        sfx.playCardDraw(e.cards.length);
        if (e.by === me) enterFrom.current = { rect: rectOf('deck'), n: 0 };
        break;
      case 'out':
        sfx.playPenalty(10);
        break;
      case 'win':
        sfx.playBombPickup();
        break;
      default:
    }
  }, [flyBacks, me, nameOf, rectOf, setShout, touchUi]);

  const live = uno.packets.at(-1) || null;
  const people = live?.view?.order.length || 2;
  const { shown: view, busy } = usePlayback(
    { list: uno.packets, syncToken: uno.syncToken },
    {
      apply: (v, e, final) => applyUnoEvent(v, e, final, me),
      eventMs: (e) => eventMs(e, people),
      onEvent,
      onSettled: () => setReveal(null),
    }
  );

  // ── What I may do right now ───────────────────────────────────
  const inHand = Boolean(view?.order.includes(me) && !view.out[me] && !view.quit[me]);
  const running = Boolean(view) && view.phase !== 'hand_over' && view.phase !== 'over';
  const steady = running && inHand && !busy;
  const myTurn = steady && view.turn === me;
  const mode = view?.mode || 'classic';
  const hand = useMemo(() => (view ? sortHand(mode, view.hand) : EMPTY), [view, mode]);
  const playable = useMemo(() => new Set(myTurn ? hand.filter((c) => canPlay(view, c)) : EMPTY), [myTurn, hand, view]);
  const jumps = useMemo(() => new Set(steady && !myTurn ? hand.filter((c) => canJumpIn(view, c)) : EMPTY), [steady, myTurn, hand, view]);
  const liveView = live?.view || null;
  const canUno = Boolean(liveView && inHand && canCallUno(liveView, me, liveView.hand));
  const risk = liveView?.risk || null;
  const both = canUno && Boolean(risk) && risk !== me; // BẮT! and UNO! at the same time
  const urgentUno = canUno && (risk === me || (myTurn && playable.size > 0));
  const mustDraw = myTurn && view.phase === 'play' && !(mode === 'nomercy' && view.pending === 0 && playable.size > 0);
  const mayKeep = myTurn && view.phase === 'drawn' && mode === 'classic';

  useEffect(() => {
    setMayCatch(false);
    if (!risk || risk === me || !me) return undefined;
    const id = setTimeout(() => setMayCatch(true), CATCH_GRACE_MS + 60);
    return () => clearTimeout(id);
    // Not on every message: somebody else saying UNO must not start the wait again
  }, [risk, me]);

  const turnKey = view ? `${view.turn}/${view.phase}/${view.discard.at(-1)}` : '';
  useEffect(() => {
    setPick(null);
    setChosen(null);
  }, [turnKey]);

  useEffect(() => {
    if (myTurn) sfx.playPoolTurn();
  }, [myTurn]);

  useEffect(() => {
    if (!live?.error) return undefined;
    pressed.current = null;
    setToast(live.error);
    sfx.playBuzzer();
    const id = setTimeout(() => setToast(''), 2200);
    return () => clearTimeout(id);
  }, [live]);

  const send = useCallback((card, more) => {
    setPick(null);
    onAction({ t: 'play', card, ...more });
  }, [onAction]);

  const playIt = useCallback((id, rect) => {
    if (!playable.has(id) && !jumps.has(id)) return;
    const card = cardOf(mode, id);
    pressed.current = { id, rect: rect || tableRef.current?.querySelector(`[data-card="${id}"]`)?.getBoundingClientRect() };
    const others = view.order.filter((p) => p !== me && !view.out[p] && !view.quit[p]);
    if (needsColor(card)) setPick({ kind: 'color', card: id });
    else if (needsTarget(view, card, leftAfter(view, view.hand, id)) && others.length > 1) setPick({ kind: 'target', card: id });
    else send(id);
  }, [jumps, me, mode, playable, send, view]);

  const drawOrKeep = useCallback(() => {
    if (mayKeep) onAction({ t: 'keep' });
    else if (mustDraw) onAction({ t: 'draw' });
  }, [mayKeep, mustDraw, onAction]);

  // ── Keyboard ──────────────────────────────────────────────────
  const keys = useRef({});
  keys.current = { hand, playable, jumps, chosen, playIt, drawOrKeep, canUno, mayCatch, pick, onAction, view };
  useEffect(() => {
    const onKey = (e) => {
      if (isUiFocused() || e.ctrlKey || e.metaKey || e.altKey) return;
      const k = keys.current;
      const key = e.key.toLowerCase();
      const usable = k.hand.filter((c) => k.playable.has(c) || k.jumps.has(c));
      if (key === 'arrowleft' || key === 'arrowright') {
        if (usable.length === 0) return;
        const at = usable.indexOf(k.chosen);
        const step = key === 'arrowright' ? 1 : -1;
        setChosen(usable[at < 0 ? (step > 0 ? 0 : usable.length - 1) : (at + step + usable.length) % usable.length]);
      } else if (key === 'enter' || key === 'arrowup') {
        if (k.chosen !== null) k.playIt(k.chosen);
      } else if (key === ' ') k.drawOrKeep();
      else if (key === 'u' && k.canUno) k.onAction({ t: 'uno' });
      else if (key === 'b' && k.mayCatch) k.onAction({ t: 'catch' });
      else if (key === 'escape') setPick(null);
      else return;
      e.preventDefault();
      document.activeElement?.blur?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // ── Sizes ─────────────────────────────────────────────────────
  const wide = size.w >= 620;
  const low = size.h < 400;
  const handW = Math.min(size.w - 20, 900);
  const { cardW, cardH, lay } = useMemo(() => {
    const room = size.h * (low ? 0.36 : 0.35);
    const options = { ...(low ? { minStep: 28, maxRows: 2 } : { minStep: 32, maxRows: 3 }), room };
    const fit = (h) => ({ cardH: h, cardW: Math.round(h / 1.5), lay: layoutHand(hand.length, handW, Math.round(h / 1.5), h, options) });
    let best = fit(Math.round(Math.max(60, Math.min(148, size.h * (low ? 0.29 : 0.205), size.w * 0.3))));
    while (best.lay.height > room && best.cardH > 60) best = fit(best.cardH - 2);
    return best;
  }, [hand.length, handW, size, low]);

  // Cards narrower than a thumb: the first tap lifts one, the second plays it. A jump-in is a race and stays one tap.
  const tight = touchUi && lay.cards.length > 1 && lay.cards[1].x - lay.cards[0].x < THUMB_PX;
  const tapCard = (id, rect) => {
    if (tight && chosen !== id && playable.has(id) && playable.size > 1) setChosen(id);
    else playIt(id, rect);
  };

  // The clock runs on the newest message, not on the one being shown
  const clock = useMemo(() => ({ deadline: live?.deadline || 0, turnMs: live?.turnMs || 20_000 }), [live]);
  const tick = useCallback(() => sfx.playTick(), []);

  const bottom = view ? (view.order.includes(me) ? me : view.order[0]) : null;
  const seats = view ? [...view.order.slice(view.order.indexOf(bottom)), ...view.order.slice(0, view.order.indexOf(bottom))] : [];
  const crowd = seats.length > 4;
  const places = PLACES[seats.length] || seats.map((_, i) => (i ? 'crowd' : 'bottom'));
  const nextId = crowd && running ? seatAfter(view, view.turn) : null;
  const mates = view?.teams ? view.order.filter((id) => id !== me && view.teams[id] === view.teams[me]) : [];
  const swapList = pick?.kind === 'target' && crowd ? view.order.filter((id) => id !== me && !view.out[id] && !view.quit[id]).sort((a, b) => view.counts[a] - view.counts[b]) : null;
  const seatProps = (id, place) => ({
    id,
    view,
    me,
    place,
    clock,
    player: players[id],
    label: crowd ? labels[id] : undefined,
    seatRef: (el) => { seatRefs.current[id] = el; },
    said: talk[id],
    away: awayIds.includes(id),
    risk: risk === id,
    score: view.settings.target > 0 ? view.scores[view.teams ? view.teams[id] : id] : null,
    tick: id === me ? tick : undefined,
    next: id === nextId,
    drop: crowd && seats.length > 2 ? Math.round(24 * ((2 * (seats.indexOf(id) - 1)) / (seats.length - 2) - 1) ** 2) : 0,
    onTarget: pick?.kind === 'target' && !crowd && id !== me && !view.out[id] && !view.quit[id] ? (target) => send(pick.card, { target }) : null,
  });

  const bluffing = pick?.kind === 'color' && cardOf(mode, pick.card).v === 'w4' && view.pending === 0 && hand.some((c) => cardOf(mode, c).c === view.color);
  const over = view && (view.phase === 'hand_over' || view.phase === 'over') && view.result && !busy;

  return (
    <GameShell
      title={mode === 'nomercy' ? 'UNO No Mercy' : 'UNO'}
      roomId={roomId}
      playersList={playersList}
      mePlayer={mePlayer}
      oppPlayer={oppPlayer}
      socketId={me}
      chatMsgs={chatMsgs}
      onChat={onChat}
      onForfeit={onForfeit}
      onLeave={onLeave}
      canForfeit={!view?.quit[me] && !view?.out[me]}
      compactLandscape
    >
      <div
        ref={tableRef}
        className={styles.table}
        data-wide={wide || undefined}
        data-low={low || undefined}
        data-narrow={(!wide && !low) || undefined}
        data-short={(!wide && !low && size.h < 520) || undefined}
        data-mercy={mode === 'nomercy' || undefined}
        style={{ '--felt': CARD_COLORS[view?.color] || CARD_COLORS.b, '--note-top': crowd && !wide && !low ? 'max(25%, 172px)' : undefined }}
      >
        <UnoDefs />
        {!view && <p className={styles.waiting}>Đang chia bài...</p>}
        {view && (
          <>
            <span key={view.color} className={styles.glow} aria-hidden="true" />
            <div className={styles.seats} data-n={seats.length - 1} data-crowd={crowd || undefined} style={crowd ? { '--cols': Math.ceil((seats.length - 1) / 2) } : undefined}>
              {seats.slice(1).map((id, i) => <Seat key={id} {...seatProps(id, places[i + 1])} />)}
            </div>

            <div className={styles.middle}>
              <svg className={styles.spin} data-dir={view.dir} viewBox="0 0 200 200" aria-hidden="true">
                {[0, 90, 180, 270].map((a) => (
                  <g key={a} transform={`rotate(${a} 100 100)`}>
                    <path d="M100 8 A92 92 0 0 1 158 29" />
                    <path className={styles.tip} d="M168 37 L152 36 L161 22Z" />
                  </g>
                ))}
              </svg>
              <button
                type="button"
                ref={deckRef}
                className={styles.deck}
                data-hot={(mustDraw && playable.size === 0) || undefined}
                disabled={!mustDraw}
                onClick={drawOrKeep}
                aria-label={`Chồng bài úp, còn ${view.deckLeft} lá`}
              >
                <span><UnoBack /></span>
                <span><UnoBack /></span>
                <small className="tabular-nums">{view.deckLeft}</small>
              </button>
              <DiscardPile view={view} comesFrom={comesFrom} pileRef={pileRef}>
                <span className={styles.colorTag} style={{ background: CARD_COLORS[view.color] }}>{COLOR_NAMES[view.color]}</span>
                {view.pending > 0 && <strong key={view.pending} className={`${styles.pending} tabular-nums`}>+{view.pending}</strong>}
              </DiscardPile>
            </div>

            <Shout shout={shout} high={Boolean(reveal)} low={low} />
            {reveal && <ShowCards key={reveal.key} title={reveal.title} mode={mode} cards={reveal.cards} stepMs={reveal.stepMs} />}

            <div className={styles.bar} data-both={both || undefined}>
              <Seat {...seatProps(bottom, 'bottom')} />
              <span className={styles.hint} data-mine={myTurn || undefined} role="status">
                {toast || (tight && myTurn && chosen !== null ? 'Chạm lần nữa để đánh' : busy || (both && view.mayChallenge && !wide) ? '' : unoHint(view, me, nameOf, { playable: playable.size, isTouch: touchUi }))}
              </span>
              {me && <QuickEmotes onSend={onChat} words={mates.length > 1 && inHand ? TEAM_WORDS : null} />}
              {inHand && running && (
                <span className={styles.buttons}>
                  {liveView?.auto?.[me] && (
                    <button type="button" className={styles.backBtn} onClick={() => onAction({ t: 'back' })}>Tui đây!</button>
                  )}
                  {myTurn && view.mayChallenge && (
                    <button type="button" className={styles.challengeBtn} onClick={() => onAction({ t: 'challenge' })}>Bắt bài</button>
                  )}
                  {(mustDraw || mayKeep) && (
                    <button type="button" className={styles.drawBtn} data-hot={playable.size === 0 || undefined} onClick={drawOrKeep}>
                      {mayKeep ? 'Giữ lại' : view.pending > 0 ? `Nhận +${view.pending}` : 'Bốc bài'}
                    </button>
                  )}
                  {risk && risk !== me && (
                    <button type="button" className={styles.catchBtn} disabled={!mayCatch} onClick={() => onAction({ t: 'catch' })}>BẮT!</button>
                  )}
                  {(canUno || !risk || risk === me) && (
                    <button type="button" className={styles.unoBtn} data-hot={urgentUno || undefined} disabled={!canUno} onClick={() => onAction({ t: 'uno' })}>UNO!</button>
                  )}
                </span>
              )}
            </div>

            {bottom === me && (
              <div ref={handRef} className={styles.hand} style={{ width: handW, height: lay.height }} aria-label="Bài của bạn">
                {hand.map((id, i) => (
                  <HandCard
                    key={id}
                    id={id}
                    card={cardOf(mode, id)}
                    spot={lay.cards[i]}
                    size={{ w: cardW, h: cardH }}
                    playable={playable.has(id)}
                    jump={jumps.has(id)}
                    chosen={chosen === id || pick?.card === id}
                    dim={myTurn && !playable.has(id)}
                    enterFrom={enterFrom}
                    tight={tight}
                    onPlay={tapCard}
                  />
                ))}
              </div>
            )}

            {pick?.kind === 'color' && (
              <ColorPicker
                title={`${cardName(cardOf(mode, pick.card))}: chọn màu`}
                note={bluffing ? `Bạn vẫn còn lá ${COLOR_NAMES[view.color].toLowerCase()}: bị bắt bài là phải bốc 4 lá!` : ''}
                hand={hand.filter((c) => c !== pick.card)}
                mode={mode}
                onPick={(color) => send(pick.card, { color })}
                onCancel={() => setPick(null)}
              />
            )}
            {pick?.kind === 'target' && (
              <div className={styles.targetNote} role="status">
                Chọn người để đổi bài
                {swapList && (
                  <span className={styles.swapList}>
                    {swapList.map((id) => (
                      <button key={id} type="button" onClick={() => send(pick.card, { target: id })}>
                        <span className={styles.name}>{view.teams?.[id] && view.teams[id] === view.teams[me] ? '🤝 ' : ''}{nameOf(id)}</span>
                        <b className="tabular-nums">{view.counts[id]} lá</b>
                      </button>
                    ))}
                  </span>
                )}
                <button type="button" className={styles.cancel} onClick={() => setPick(null)}>Đánh lá khác</button>
              </div>
            )}
            {myTurn && view.phase === 'roulette' && (
              <ColorPicker title="Quay màu: chọn 1 màu để lật" note="Bạn giữ hết các lá lật ra, rồi mất lượt." hand={hand} mode={mode} onPick={(color) => onAction({ t: 'color', color })} />
            )}
            {over && <HandResult view={view} players={players} me={me} until={clock.deadline} />}
          </>
        )}
        <div ref={layerRef} className={styles.layer} aria-hidden="true" />
      </div>
    </GameShell>
  );
}
