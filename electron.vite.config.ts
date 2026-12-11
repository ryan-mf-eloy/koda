import { resolve } from 'node:path';
import { defineConfig } from 'electron-vite';
import { rendererConfig, targetDefine, testHooksDefine } from './vite.shared';

const alias = { '@koda/contracts': resolve(import.meta.dirname, 'src/contracts') };

export default defineConfig(({ mode }) => ({
  main: {
    resolve: { alias },
    // The Core is in this bundle; `--mode test` turns its test hooks on (vite.shared.ts).
    define: testHooksDefine(mode),
    build: {
      rollupOptions: {
        input: {
          index: resolve(import.meta.dirname, 'src/main/index.ts'),
          // The Core, forked by main as a utilityProcess (L01 §9) and run headless by Node.
          core: resolve(import.meta.dirname, 'src/core/host/electron-entry.ts'),
          'core-cli': resolve(import.meta.dirname, 'src/core/host/node-entry.ts'),
        },
      },
    },
  },
  preload: {
    resolve: { alias },
    // Sandboxed preloads must be CommonJS (spike S2 §E).
    build: { rollupOptions: { output: { format: 'cjs', entryFileNames: '[name].cjs' } } },
  },
  // The desktop target: the mock Core and its sentinel are dropped from this bundle (L30 §5.1).
  renderer: {
    ...rendererConfig,
    define: { ...targetDefine('desktop'), ...testHooksDefine(mode) },
  },
}));
