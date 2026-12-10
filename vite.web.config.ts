import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import { rendererConfig } from './vite.shared';

/** Runs the renderer as a plain web app — used for UI development, e2e and screenshots. */
export default defineConfig({
  ...rendererConfig,
  base: './',
  server: { port: 5173, strictPort: true },
  build: { outDir: resolve(import.meta.dirname, 'dist-web'), emptyOutDir: true },
});
