import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { GAME_CATEGORIES, GAME_META, sanitizeAvatar } from '../constants';
import { MAX_GUESTS, PLAN_AHEAD_MS, PLAN_KEEP_MS, PLAN_OPEN_MS } from '../../shared/friends.js';
import { useServerNow } from '../hooks/useServerNow';
import { useRoom } from '../state/RoomContext';
import { useAccount } from '../utils/account';
import {
  answerFriend,
  answerPlan,
  cancelPlan,
  clearPlanned,
  dropFriend,
  hideOnline,
  lookAgain,
  makePlan,
  meetForPlan,
  myAnswer,
  nameOf,
  openQuestions,
  useFriends,
} from '../utils/friends';
import { inviteUrl, shareText } from '../utils/invite';
import { planText, planTime, planTitle, quickTimes, saveToCalendar, toInput } from '../utils/plans';
import Dialog from './Dialog';
import styles from './FriendsSheet.module.css';

const SURE_MS = 3000; // The second tap must follow soon

function Face({ id, on }) {
  const av = sanitizeAvatar({ id });
  return (
    <span className={`${styles.face} ${on ? styles.on : ''}`} style={{ background: av.color }} aria-hidden="true">
      {av.emoji}
    </span>
  );
}

/** A button that asks once more before it does something that cannot be taken back. */
function SureButton({ className, children, onClick }) {
  const [sure, setSure] = useState(false);
  useEffect(() => {
    if (!sure) return undefined;
    const timer = setTimeout(() => setSure(false), SURE_MS);
    return () => clearTimeout(timer);
  }, [sure]);
  return (
    <button type="button" className={className} onClick={() => (sure ? onClick() : setSure(true))}>
      {sure ? 'Chắc chưa?' : children}
    </button>
  );
}

function FriendList({ onClose }) {
  const { friends, asks, hidden, called } = useFriends();
  const { roomId, players, spectators, awayIds, callFriend } = useRoom();
  const connected = new Set([...players, ...spectators].filter((p) => !awayIds.includes(p.id)).map((p) => p.acc));
  // Somebody may be back in a new tab while the seat of the old one still waits
  const lost = new Set(players.filter((p) => awayIds.includes(p.id) && !connected.has(p.acc)).map((p) => p.acc));
  const here = new Set([...players, ...spectators].map((p) => p.acc).filter(Boolean));
  const sorted = [...friends].sort((a, b) => b.on - a.on || nameOf(a).localeCompare(nameOf(b), 'vi'));

  return (
    <>
      <div className={styles.scroll}>
        {asks.length > 0 && (
          <section>
            <h3>Muốn kết bạn với bạn</h3>
            <ul>
              {asks.map((p) => (
                <li key={p.pub} className={styles.item}>
                  <Face id={p.avatar} />
                  <strong className={styles.who}>{nameOf(p)}</strong>
                  <span className={styles.btns}>
                    <button type="button" className={`${styles.btn} ${styles.yes}`} onClick={() => answerFriend(p.pub, true)}>
                      Đồng ý
                    </button>
                    <button type="button" className={styles.btn} onClick={() => answerFriend(p.pub, false)}>
                      Không
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {sorted.length > 0 ? (
          <ul>
            {sorted.map((p) => (
              <li key={p.pub} className={styles.item}>
                <Face id={p.avatar} on={p.on} />
                <span className={styles.who}>
                  <strong>{nameOf(p)}</strong>
                  <span className={styles.small}>{lost.has(p.pub) ? 'Mất mạng, đang chờ...' : here.has(p.pub) ? 'Đang ở phòng này' : p.on ? 'Đang online' : 'Không online'}</span>
                </span>
                <span className={styles.btns}>
                  {p.on && !here.has(p.pub) && (
                    <button
                      type="button"
                      className={`${styles.btn} ${styles.yes}`}
                      disabled={called[p.pub]}
                      onClick={() => {
                        if (!roomId) onClose(); // A room opens for the two of us
                        callFriend(p.pub);
                      }}
                    >
                      {called[p.pub] ? 'Đã mời' : 'Mời'}
                    </button>
                  )}
                  <SureButton className={`${styles.btn} ${styles.quiet}`} onClick={() => dropFriend(p.pub)}>
                    Bỏ bạn
                  </SureButton>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className={styles.note}>Chưa có bạn nào. Vào chung phòng với người đã đăng nhập (có dấu ✓ cạnh tên), bấm vào nhân vật của người đó rồi bấm Kết bạn.</p>
        )}
        {sorted.length > 0 && !roomId && <p className={styles.note}>Bấm Mời bạn đang online là phòng tự mở và bạn đó được gọi vào.</p>}
      </div>
      <button type="button" className={styles.switch} role="switch" aria-checked={hidden} onClick={() => hideOnline(!hidden)}>
        <span>
          <strong>Ẩn trạng thái online</strong>
          <span className={styles.small}>{hidden ? 'Đang ẩn: bạn bè thấy bạn không online và không mời thẳng được.' : 'Bạn bè chỉ thấy bạn đang online, không thấy bạn chơi gì.'}</span>
        </span>
        <span className={styles.knob} aria-hidden="true" />
      </button>
    </>
  );
}

function Plan({ plan, me, now, onClose }) {
  const [told, setTold] = useState('');
  useEffect(() => {
    if (!told) return undefined;
    const timer = setTimeout(() => setTold(''), 2500);
    return () => clearTimeout(timer);
  }, [told]);
  const { roomId } = useRoom();
  const mine = plan.by === me;
  const answer = myAnswer(plan, me);
  const names = (say) =>
    plan.who
      .filter((w) => w.say === say)
      .map((w) => (w.pub === me ? 'Bạn' : nameOf(w)))
      .join(', ');
  const link = plan.room ? inviteUrl(plan.room) : `${window.location.origin}/`;
  const inIt = plan.room && plan.room === roomId;
  const lines = [
    ['Đi', names('yes')],
    ['Chưa trả lời', names('ask')],
    ['Bận', names('no')],
  ].filter(([, who]) => who);

  return (
    <li className={styles.plan}>
      <strong>{planTitle(plan)}</strong>
      <span className={styles.when}>{planTime(plan.at, now)}</span>
      {lines.map(([label, who]) => (
        <span key={label} className={styles.small}>
          {label}: {who}
        </span>
      ))}
      <span className={`${styles.btns} ${styles.planBtns}`}>
        {inIt && <span className={styles.small}>Bạn đang ở phòng này rồi.</span>}
        {!inIt && answer !== 'no' && now >= plan.at - PLAN_OPEN_MS && (
          <button
            type="button"
            className={`${styles.btn} ${styles.yes}`}
            onClick={() => {
              if (meetForPlan(plan.id)) onClose();
            }}
          >
            Vào phòng kèo
          </button>
        )}
        {!mine && answer !== 'yes' && (
          <button type="button" className={`${styles.btn} ${answer === 'ask' ? styles.yes : ''}`} onClick={() => answerPlan(plan.id, true)}>
            {answer === 'no' ? 'Đi được rồi' : 'Đi'}
          </button>
        )}
        {!mine && answer !== 'no' && (
          <button type="button" className={styles.btn} onClick={() => answerPlan(plan.id, false)}>
            Bận rồi
          </button>
        )}
        {answer !== 'no' && plan.at > now && (
          <button type="button" className={styles.btn} onClick={() => saveToCalendar(plan, link)}>
            Thêm vào lịch
          </button>
        )}
        {answer !== 'no' && (
          <button
            type="button"
            className={styles.btn}
            onClick={async () => {
              const result = await shareText(planText(plan, link));
              if (result === 'copied' || result === 'failed') setTold(result);
            }}
          >
            {told === 'copied' ? 'Đã chép, dán gửi nha' : told === 'failed' ? 'Không chép được' : 'Gửi Zalo, Mess'}
          </button>
        )}
        {mine && (
          <SureButton className={`${styles.btn} ${styles.quiet}`} onClick={() => cancelPlan(plan.id)}>
            Hủy kèo
          </SureButton>
        )}
      </span>
    </li>
  );
}

const MAY_BE_PLAYED = GAME_CATEGORIES.flatMap((c) => c.games);

/** Starts with the friends who are in the room with me, and the game we have just played. */
function PlanForm({ now, onDone }) {
  const { friends, planned } = useFriends();
  const { players, spectators, lastGame } = useRoom();
  const [game, setGame] = useState(lastGame || '');
  const [at, setAt] = useState(() => quickTimes(now)[1].at);
  const [who, setWho] = useState(() => {
    const here = new Set([...players, ...spectators].map((p) => p.acc));
    return friends.filter((f) => here.has(f.pub)).map((f) => f.pub).slice(0, MAX_GUESTS);
  });
  const quick = quickTimes(now);
  const chosen = who.filter((pub) => friends.some((f) => f.pub === pub));
  const tooEarly = !(at >= now - 60_000);
  const tooLate = at > now + PLAN_AHEAD_MS;

  useEffect(() => {
    if (!planned) return;
    clearPlanned();
    onDone();
  }, [planned, onDone]);

  const toggle = (pub) => setWho(chosen.includes(pub) ? chosen.filter((p) => p !== pub) : [...chosen, pub]);

  return (
    <>
      <div className={`${styles.scroll} ${styles.form}`}>
        <label>
          <span>Chơi game gì</span>
          <select value={game} onChange={(e) => setGame(e.target.value)}>
            <option value="">Tới đó tính</option>
            {MAY_BE_PLAYED.map((gt) => (
              <option key={gt} value={gt}>
                {GAME_META[gt].title}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Lúc nào</span>
          <input type="datetime-local" value={at ? toInput(at) : ''} min={toInput(now)} max={toInput(now + PLAN_AHEAD_MS)} onChange={(e) => setAt(new Date(e.target.value).getTime() || 0)} />
        </label>
        <div className={styles.quickTimes}>
          {quick.map((q) => (
            <button key={q.label} type="button" className={`${styles.btn} ${q.at === at ? styles.picked : ''}`} onClick={() => setAt(q.at)}>
              {q.label}
            </button>
          ))}
        </div>
        <fieldset>
          <legend>
            Rủ ai ({chosen.length}/{MAX_GUESTS})
          </legend>
          {friends.map((f) => (
            <label key={f.pub} className={styles.check}>
              <input type="checkbox" checked={chosen.includes(f.pub)} disabled={!chosen.includes(f.pub) && chosen.length >= MAX_GUESTS} onChange={() => toggle(f.pub)} />
              <Face id={f.avatar} on={f.on} />
              <span className={styles.who}>
                <strong>{nameOf(f)}</strong>
              </span>
            </label>
          ))}
        </fieldset>
      </div>
      {(tooEarly || tooLate) && (
        <p className={styles.problem} role="alert">
          {tooEarly ? 'Giờ này qua rồi, chọn giờ khác nha.' : 'Chỉ hẹn được trong 60 ngày tới.'}
        </p>
      )}
      <div className={styles.row}>
        <button type="button" className={styles.main} disabled={chosen.length === 0 || tooEarly || tooLate} onClick={() => makePlan({ game, at, who: chosen })}>
          {chosen.length === 0 ? 'Chọn người để rủ' : 'Lên kèo'}
        </button>
        <button type="button" className={styles.btn} onClick={onDone}>
          Thôi
        </button>
      </div>
    </>
  );
}

function PlanList({ now, me, onNew, onClose }) {
  const { plans, friends } = useFriends();
  const shown = plans.filter((p) => p.at + PLAN_KEEP_MS > now).sort((a, b) => a.at - b.at);
  return (
    <>
      <div className={styles.scroll}>
        {shown.length === 0 && <p className={styles.note}>Chưa có kèo nào. Hẹn giờ với bạn bè, tới giờ trang đang mở sẽ nhắc cả nhóm.</p>}
        <ul>
          {shown.map((p) => (
            <Plan key={p.id} plan={p} me={me} now={now} onClose={onClose} />
          ))}
        </ul>
        {shown.length > 0 && <p className={styles.note}>Trang đóng thì không nhắc được. Bấm Thêm vào lịch để điện thoại nhắc.</p>}
      </div>
      <button type="button" className={styles.main} disabled={friends.length === 0} onClick={onNew}>
        {friends.length === 0 ? 'Có bạn bè rồi mới lên kèo được' : 'Lên kèo mới'}
      </button>
    </>
  );
}

/** Friends and dates to play. planning: straight to making a new date. */
export default function FriendsSheet({ planning = false, first = planning ? 'plans' : 'friends', onClose }) {
  const friends = useFriends();
  const { user } = useAccount();
  const now = useServerNow();
  const [tab, setTab] = useState(first);
  const [making, setMaking] = useState(planning && friends.friends.length > 0);
  const [stopMaking] = useState(() => () => setMaking(false)); // The same function every time
  useEffect(() => {
    clearPlanned();
    lookAgain(); // Who fell asleep without saying goodbye is noticed now
  }, []);

  const me = user?.pub;
  const newPlans = openQuestions({ asks: [], plans: friends.plans }, me);
  const tabs = [
    ['friends', 'Bạn bè', friends.asks.length],
    ['plans', 'Kèo', newPlans],
  ];

  // In the body itself: the front door is a form, where Enter in one of my fields would open a room
  return createPortal(
    <Dialog className={styles.backdrop} onClose={onClose} aria-label="Bạn bè và kèo">
      <div className={styles.sheet}>
        <div className={styles.head}>
          <div className={styles.tabs} role="group" aria-label="Xem gì">
            {tabs.map(([id, label, count]) => (
              <button
                key={id}
                type="button"
                aria-pressed={tab === id}
                className={tab === id ? styles.tabOn : ''}
                onClick={() => {
                  setTab(id);
                  setMaking(false);
                }}
              >
                {label}
                {count > 0 && <span className={`${styles.badge} tabular-nums`}>{count}</span>}
              </button>
            ))}
          </div>
          <button type="button" className={styles.close} onClick={onClose} aria-label="Đóng">
            ×
          </button>
        </div>
        {!friends.on && (
          <p className={styles.note} role="status">
            Đang nối tới danh sách bạn bè...
          </p>
        )}
        {tab === 'friends' && friends.on && <FriendList onClose={onClose} />}
        {tab === 'plans' && friends.on && (making ? <PlanForm now={now} onDone={stopMaking} /> : <PlanList now={now} me={me} onNew={() => setMaking(true)} onClose={onClose} />)}
      </div>
    </Dialog>,
    document.body
  );
}
