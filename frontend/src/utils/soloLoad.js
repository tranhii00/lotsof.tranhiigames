/**
 * Opens games that are fetched on demand, on a connection that comes and goes.
 * A browser never fetches a script again once it failed: every later import() of it fails too, until the page reloads.
 * `loaders`: { id: () => import(...) }; ids without a loader are part of the page.
 */
export function createSoloLoader(loaders, { isOffline, isReachable }) {
  const ready = new Set();
  const broken = new Set();

  const load = async (id) => {
    if (!loaders[id] || ready.has(id)) return true;
    if (broken.has(id)) return false; // A second try may "work" without the styles that failed
    try {
      await loaders[id]();
      ready.add(id);
      return true;
    } catch {
      broken.add(id);
      return false;
    }
  };

  return {
    /** In the background, while there is a connection */
    prefetch: () => (isOffline() ? Promise.resolve() : Promise.all(Object.keys(loaders).map(load))),
    /** 'open', 'offline' (nothing to do but wait) or 'reload' (only a fresh page can fetch it now) */
    async open(id) {
      if (loaders[id] && !ready.has(id) && !broken.has(id) && isOffline()) return 'offline';
      if (await load(id)) return 'open';
      return (await isReachable()) ? 'reload' : 'offline';
    },
  };
}
