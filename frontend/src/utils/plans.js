// Dates to play in words, as text for a chat, and as a file for the calendar.
import { GAME_META } from '../constants';

const HOUR = 3_600_000;
export const planTitle = (plan) => GAME_META[plan.game]?.title || 'Chơi gì tính sau';

const clock = (ms) => new Date(ms).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
const dayStart = (ms) => new Date(ms).setHours(0, 0, 0, 0);

export function planTime(ms, now = Date.now()) {
  const days = Math.round((dayStart(ms) - dayStart(now)) / (24 * HOUR)); // Rounded: a day with a clock change has 23 or 25 hours
  if (days === 0) return `${clock(ms)} hôm nay`;
  if (days === 1) return `${clock(ms)} ngày mai`;
  const day = new Date(ms);
  return `${clock(ms)} ${['Chủ nhật', 'thứ 2', 'thứ 3', 'thứ 4', 'thứ 5', 'thứ 6', 'thứ 7'][day.getDay()]} ${day.getDate()}/${day.getMonth() + 1}`;
}

/** Dates by name, not "today": who reads it tomorrow must not come on the wrong day. */
export function planText(plan, link) {
  const day = new Date(plan.at);
  const game = GAME_META[plan.game]?.title;
  return `Lên kèo ${game ? `chơi ${game}` : 'chơi game'} lúc ${clock(plan.at)} ngày ${day.getDate()}/${day.getMonth() + 1} nha! Vào đây: ${link}`;
}

const pad = (n) => String(n).padStart(2, '0');

/** For <input type="datetime-local">, in the time of this device. */
export function toInput(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Times to pick with one tap. */
export function quickTimes(now = Date.now()) {
  const at = (days) => {
    const d = new Date(now);
    d.setDate(d.getDate() + days);
    return d.setHours(20, 0, 0, 0);
  };
  const list = [{ label: '30 phút nữa', at: Math.ceil((now + HOUR / 2) / 60_000) * 60_000 }];
  if (at(0) > now + HOUR / 2) list.push({ label: '20:00 tối nay', at: at(0) });
  list.push({ label: '20:00 tối mai', at: at(1) });
  return list;
}

const stamp = (ms) => new Date(ms).toISOString().replace(/[-:]|\.\d{3}/g, '');
const escapeIcs = (text) => text.replace(/[\\;,]/g, '\\$&').replace(/\n/g, '\\n');

/** One appointment with an alarm ten minutes before, readable by the calendar of every phone. */
export function planIcs(plan, link, now = Date.now()) {
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Dau Truong Mini//VI',
    'BEGIN:VEVENT',
    `UID:${plan.id}@raymondgame`,
    `DTSTAMP:${stamp(now)}`,
    `DTSTART:${stamp(plan.at)}`,
    `DTEND:${stamp(plan.at + HOUR)}`,
    `SUMMARY:${escapeIcs(`Kèo game: ${planTitle(plan)}`)}`,
    `DESCRIPTION:${escapeIcs(link)}`,
    `URL:${link}`,
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    'DESCRIPTION:Đấu Trường Mini',
    'TRIGGER:-PT10M',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].join('\r\n');
}

export function saveToCalendar(plan, link) {
  const url = URL.createObjectURL(new Blob([planIcs(plan, link)], { type: 'text/calendar;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'keo-game.ics';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
