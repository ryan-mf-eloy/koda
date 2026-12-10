import { defineConfig } from 'vitest/config';
import { rendererConfig, rendererRoot } from './vite.shared';

export default defineConfig({
  ...rendererConfig,
  test: {
    root: rendererRoot,
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test-setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    css: false,
  },
});
