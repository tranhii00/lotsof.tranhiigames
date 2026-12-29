import { bindings, defineConfig, exports } from 'cf/config';

export default defineConfig({
  worker: {
    name: 'tranhiigame',
    compatibilityDate: '2026-11-26',
    entrypoint: './worker/index.js',
    workersDev: true,
    assets: {
      notFoundHandling: 'single-page-application',
      runWorkerFirst: ['/api/*', '/ws/*'],
    },
    exports: {
      GameRoom: exports.durableObject({
        storage: 'sqlite',
      }),
      FriendsHub: exports.durableObject({
        storage: 'sqlite',
      }),
    },
    env: {
      ASSETS: bindings.assets(),
      // Accounts, saved progress and match history. Made by the first deploy; separate from every other project's database.
      // GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are secrets, set by hand: see HUONG_DAN_BAT_DANG_NHAP.md
      DB: bindings.d1({ name: 'raymondgame' }),
      GAME_ROOMS: bindings.durableObject({
        worker: 'tranhiigame',
        exportName: 'GameRoom',
      }),
      // Friends, invites and dates to play: a single object for the whole site
      FRIENDS: bindings.durableObject({
        worker: 'tranhiigame',
        exportName: 'FriendsHub',
      }),
    },
  },
});
