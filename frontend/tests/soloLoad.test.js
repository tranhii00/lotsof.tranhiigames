import { describe, expect, it, vi } from 'vitest';
import { createSoloLoader } from '../src/utils/soloLoad';

/** Like a browser: a script that failed once keeps failing until the page is reloaded */
function setup() {
  const net = { up: true, knows: true };
  let failed = false;
  const fetchGame = vi.fn(async () => {
    if (!net.up) failed = true;
    if (failed) throw new Error('Failed to fetch dynamically imported module');
  });
  const loader = createSoloLoader(
    { lantern: fetchGame },
    { isOffline: () => !net.up && net.knows, isReachable: async () => net.up }
  );
  return { net, loader, fetchGame };
}

describe('opening a solo game on a shaky connection', () => {
  it('opens games that are part of the page at any time', async () => {
    const { net, loader } = setup();
    net.up = false;
    expect(await loader.open('2048')).toBe('open');
  });

  it('opens offline what was fetched before', async () => {
    const { net, loader } = setup();
    await loader.prefetch();
    net.up = false;
    expect(await loader.open('lantern')).toBe('open');
  });

  it('does not try while offline, so it still works once the network is back', async () => {
    const { net, loader, fetchGame } = setup();
    net.up = false;
    await loader.prefetch();
    expect(await loader.open('lantern')).toBe('offline');
    expect(fetchGame).not.toHaveBeenCalled();
    net.up = true;
    expect(await loader.open('lantern')).toBe('open');
  });

  it('asks for a fresh page after a failed fetch, but only when the site answers', async () => {
    const { net, loader } = setup();
    net.knows = false; // Wifi without internet: the browser believes it is online
    net.up = false;
    expect(await loader.open('lantern')).toBe('offline');
    net.up = true;
    expect(await loader.open('lantern')).toBe('reload');
  });
});
