import { resolve } from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import type { UserConfig } from 'vite';

/**
 * The renderer's build target (L30 §5.1), fixed at build time by the `__KODA_TARGET__` define:
 * `web` here (the web build, `dev:web`, e2e, Vitest), `pwa` with `KODA_PWA=1` (M10), `desktop` in
 * the electron-vite renderer (`electron.vite.config.ts`). Never detected at run time.
 */
export type KodaTarget = 'desktop' | 'web' | 'pwa';

export function targetDefine(target: KodaTarget): Record<string, string> {
  return { __KODA_TARGET__: JSON.stringify(target) };
}

/** Renderer config shared by the Electron build, the web build and Vitest. */
export const rendererRoot = resolve(import.meta.dirname, 'src/renderer');

export const rendererConfig: UserConfig = {
  root: rendererRoot,
  resolve: {
    alias: {
      '@koda/contracts': resolve(import.meta.dirname, 'src/contracts'),
      '@': resolve(rendererRoot, 'src'),
    },
  },
  plugins: [react(), tailwindcss()],
  define: targetDefine(process.env['KODA_PWA'] ? 'pwa' : 'web'),
};
