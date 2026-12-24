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
    },
    env: {
      ASSETS: bindings.assets(),
      GAME_ROOMS: bindings.durableObject({
        worker: 'tranhiigame',
        exportName: 'GameRoom',
      }),
    },
  },
});
