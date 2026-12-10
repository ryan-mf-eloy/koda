import { resolve } from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import type { UserConfig } from 'vite';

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
};
