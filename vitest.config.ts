import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';
import { rendererConfig, rendererRoot } from './vite.shared';

const contracts = resolve(import.meta.dirname, 'src/contracts');

/**
 * Projects (RECONCILIATION R13): `web` runs the renderer tests in jsdom; `node` runs the Core and
 * contract-package and Electron-main (pure parts) tests in plain Node, in forked processes because of the native SQLite driver.
 * `contract` runs the contract suites of `test/contract/**` (L28 §5.4) the same way, mock leg
 * only (`pnpm test:contract`); `contract-real` runs them with the real-Core leg as well
 * (`pnpm test:contract:real`, after a build). `pnpm test` leaves both out.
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
          include: [
            'src/core/**/*.test.ts',
            'src/contracts/**/*.test.ts',
            'src/main/**/*.test.ts',
            'test/{lint,vite,i18n}/**/*.test.ts',
          ],
          pool: 'forks',
        },
      },
      {
        resolve: { alias: { '@koda/contracts': contracts } },
        test: {
          name: 'contract',
          root: import.meta.dirname,
          environment: 'node',
          include: ['test/contract/**/*.contract.ts'],
          pool: 'forks',
        },
      },
      {
        resolve: { alias: { '@koda/contracts': contracts } },
        test: {
          name: 'contract-real',
          root: import.meta.dirname,
          environment: 'node',
          include: ['test/contract/**/*.contract.ts'],
          pool: 'forks',
          // The real-Core leg (L28 §5.4): needs `pnpm build` (`pnpm test:contract:real` runs it).
          env: { KODA_CONTRACT_REAL: '1' },
        },
      },
    ],
  },
});
