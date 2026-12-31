// The words for times on the owner's page.
export const timeText = (ms) => new Date(ms).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });

export function dayText(ms, now = Date.now()) {
  const day = new Date(ms);
  if (day.toDateString() === new Date(now).toDateString()) return 'Hôm nay';
  const sameYear = day.getFullYear() === new Date(now).getFullYear();
  return day.toLocaleDateString('vi-VN', { day: 'numeric', month: 'numeric', year: sameYear ? undefined : 'numeric' });
}

export function spanText(ms) {
  const minutes = Math.floor(Math.max(0, ms) / 60_000);
  if (minutes < 1) return 'dưới 1 phút';
  const hours = Math.floor(minutes / 60);
  return [hours && `${hours} giờ`, minutes % 60 && `${minutes % 60} phút`].filter(Boolean).join(' ');
}

/** When somebody was last here. Before visits were written down only the day is known. */
export function agoText({ here, seen, day }, now = Date.now()) {
  if (here) return 'Đang online';
  if (seen) return `Online ${dayText(seen, now).toLowerCase()} lúc ${timeText(seen)}`;
  return day ? `Vào gần nhất ${dayText(day * 86_400_000, now).toLowerCase()}` : 'Chưa đăng nhập lại';
}
