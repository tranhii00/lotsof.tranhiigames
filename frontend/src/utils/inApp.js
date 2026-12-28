// Links opened from Zalo or Messenger run in a small browser inside that app. Google refuses to sign anybody in there and
// progress would stay locked inside the app, so people are sent on to their real browser.

const APPS = [
  [/zalo/i, 'Zalo'],
  [/messenger|orca-android/i, 'Messenger'],
  [/FBAN|FBAV|FB_IAB/, 'Facebook'],
  [/instagram/i, 'Instagram'],
  [/tiktok|musical_ly|bytedance/i, 'TikTok'],
  [/\bLine\//, 'LINE'],
];

/** { app, phone: 'android' | 'ios' | '' } inside another app, null in a real browser. */
export function detectInApp(ua, standalone = false) {
  const phone = /android/i.test(ua) ? 'android' : /iphone|ipad|ipod/i.test(ua) ? 'ios' : '';
  const app = APPS.find(([mark]) => mark.test(ua))?.[1];
  if (app) return { app, phone };
  // Apps that do not say their name. A game added to the home screen looks like this on an iPhone, but is fine.
  const nameless = (phone === 'android' && /; wv\)/.test(ua)) || (phone === 'ios' && !standalone && /AppleWebKit/.test(ua) && !/Safari\//.test(ua));
  return nameless ? { app: '', phone } : null;
}

export const inApp = () =>
  detectInApp(navigator.userAgent, navigator.standalone === true || window.matchMedia?.('(display-mode: standalone)').matches);

/** An address that asks the phone to open this page in its real browser, or '' where no such address exists. */
export function outsideUrl(href, phone) {
  const url = new URL(href);
  if (url.protocol !== 'https:') return '';
  const rest = url.host + url.pathname + url.search;
  if (phone === 'android') return `intent://${rest}#Intent;scheme=https;package=com.android.chrome;end`;
  if (phone === 'ios') return `x-safari-https://${rest}`;
  return '';
}
