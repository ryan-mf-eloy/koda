import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import { kodaAttach } from './scripts/vite-koda-attach';
import { rendererConfig } from './vite.shared';

/**
 * Runs the renderer as a plain web app — used for UI development, e2e and screenshots. The target
 * is `web` (`__KODA_TARGET__`, from `vite.shared.ts`). `kodaAttach()` exists only in the dev
 * server: `?core=attach` reaches the `pnpm dev:core` Core (L30 §5.1 rule 2).
 */
export default defineConfig({
  ...rendererConfig,
  plugins: [...(rendererConfig.plugins ?? []), kodaAttach(import.meta.dirname)],
  base: './',
  server: { port: 5173, strictPort: true },
  build: { outDir: resolve(import.meta.dirname, 'dist-web'), emptyOutDir: true },
});
