/**
 * Phones play lying on their side. iPhones let no page lock the screen, so on a phone the page puts the app into a frame
 * of its own (same address, same site) and turns that frame while the screen stands upright. Inside, everything is
 * simply a wide screen: sizes, media queries and touches need no special case. Turning the phone only turns the frame
 * back, nothing is loaded again. Android can really lock the screen, but only in full screen and only after a touch.
 */

const SMALL = 500; // The short side of a phone, in CSS pixels. Tablets stay as they are

/** Where the frame goes: { width, height, turned }. */
export function frameBox(width, height, upright) {
  return upright ? { width: height, height: width, turned: true } : { width, height, turned: false };
}

/** The notch and the home bar as the frame sees them. Turned to the right, the top of the phone is its left side. */
export function frameInsets({ top, right, bottom, left }, turned) {
  return turned ? { top: right, right: bottom, bottom: left, left: top } : { top, right, bottom, left };
}

const host = () => {
  try {
    return window.parent !== window ? window.parent.dtmSideways || null : null;
  } catch {
    return null; // Somebody else's page around ours
  }
};

export const inFrame = () => Boolean(host());

export function wantsFrame() {
  if (window.top !== window.self) return false;
  try {
    // The test scripts look for buttons in the page itself; those about the frame ask for it
    if (navigator.webdriver && !localStorage.getItem('dtmFrame')) return false;
  } catch {
    // Storage is blocked: a person, not a script
  }
  return navigator.maxTouchPoints > 0 && Math.min(window.screen.width, window.screen.height) <= SMALL;
}

/** Leaves for another site, such as Google's sign-in: those never open inside a frame. */
export function leaveFor(url) {
  (inFrame() ? window.parent : window).location.assign(url);
}

const isUpright = () => {
  const type = window.screen.orientation?.type;
  if (type) return type.startsWith('portrait');
  if (typeof window.orientation === 'number') return window.orientation % 180 === 0;
  return window.innerHeight > window.innerWidth;
};

/** The page around the app. */
export function holdSideways(root) {
  const { documentElement: html, body } = document;
  html.classList.add('holds-frame');
  const probe = document.createElement('div');
  probe.className = 'frame-probe';
  const frame = document.createElement('iframe');
  frame.title = document.title;
  frame.allow = 'autoplay; microphone; fullscreen; clipboard-write; clipboard-read; web-share; screen-wake-lock';
  frame.className = 'app-frame';

  let box = null;
  const typing = () => /^(INPUT|TEXTAREA)$/.test(frame.contentDocument?.activeElement?.tagName || '');
  const tellInsets = () => {
    const inner = frame.contentDocument?.documentElement;
    if (!inner || !box) return;
    const css = getComputedStyle(probe);
    const px = (side) => parseFloat(css[`padding${side}`]) || 0;
    const insets = frameInsets({ top: px('Top'), right: px('Right'), bottom: px('Bottom'), left: px('Left') }, box.turned);
    for (const [side, size] of Object.entries(insets)) inner.style.setProperty(`--safe-${side}`, `${size}px`);
  };
  const fit = () => {
    const next = frameBox(window.innerWidth, window.innerHeight, isUpright());
    // Some browsers shrink the page for the keyboard: the app must not jump while somebody types
    if (box && typing() && next.turned === box.turned) return;
    box = next;
    frame.style.width = `${box.width}px`;
    frame.style.height = `${box.height}px`;
    frame.style.transform = box.turned ? `translateX(${window.innerWidth}px) rotate(90deg)` : 'none';
    tellInsets();
  };

  let asked = false;
  window.dtmSideways = {
    /** The app has started in the frame. */
    join: tellInsets,
    /** Its address is the one that counts: a reload or a shared link must lead back to the same place. */
    moved(url) {
      if (url !== window.location.href) window.history.replaceState(window.history.state, '', url);
    },
    typed() {
      window.scrollTo(0, 0); // iPhones push the page up for the keyboard and leave it there
      fit();
    },
    /** On a touch. Once per visit: whoever leaves the full screen wants it that way. */
    async lock() {
      if (asked || !window.screen.orientation?.lock) return;
      asked = true;
      try {
        if (!document.fullscreenElement) await html.requestFullscreen({ navigationUI: 'hide' });
      } catch {
        // Installed to the home screen it can work without
      }
      window.screen.orientation.lock('landscape').catch(() => {});
    },
  };

  window.addEventListener('resize', fit);
  window.addEventListener('orientationchange', () => {
    fit();
    setTimeout(fit, 300); // iPhones report the new size late
  });
  window.screen.orientation?.addEventListener?.('change', fit);
  body.append(probe);
  frame.src = window.location.href;
  root.replaceWith(frame);
  fit();
}

/** The app inside the frame. */
export function joinFrame() {
  const outer = host();
  if (!outer) return;
  outer.join();
  const tell = () => outer.moved(window.location.href);
  for (const name of ['pushState', 'replaceState']) {
    const original = window.history[name];
    window.history[name] = function changed(...args) {
      original.apply(this, args);
      tell();
    };
  }
  tell();
  window.addEventListener('popstate', tell);
  window.addEventListener('hashchange', tell);
  window.addEventListener('focusout', () => setTimeout(outer.typed, 60));
  window.addEventListener('click', outer.lock);
}
