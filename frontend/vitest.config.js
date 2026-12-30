import { defineConfig } from 'vitest/config';

export default defineConfig({
  esbuild: { jsx: 'automatic' }, // As the React plugin does for the page
  test: {
    environment: 'node',
    include: ['tests/**/*.test.js'],
  },
});
