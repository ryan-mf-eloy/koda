import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';
import { rendererConfig, rendererRoot } from './vite.shared';

const contracts = resolve(import.meta.dirname, 'src/contracts');

/**
 * Two projects (RECONCILIATION R13): `web` runs the renderer tests in jsdom; `node` runs the Core
 * and contract tests in plain Node, in forked processes because of the native SQLite driver.
 */
export default defineConfig({
  test: {
    projects: [
      {
        ...rendererConfig,
        test: {
          name: 'web',
          root: rendererRoot,
          environment: 'jsdom',
          globals: true,
          setupFiles: ['./src/test-setup.ts'],
          include: ['src/**/*.test.{ts,tsx}'],
          css: false,
        },
      },
      {
        resolve: { alias: { '@koda/contracts': contracts } },
        test: {
          name: 'node',
          root: import.meta.dirname,
          environment: 'node',
          include: ['src/core/**/*.test.ts', 'src/contracts/**/*.test.ts'],
          pool: 'forks',
        },
      },
    ],
  },
});
