import { defineConfig } from 'electron-vite';
import { rendererConfig } from './vite.shared';

export default defineConfig({
  main: {},
  preload: {},
  renderer: rendererConfig,
});
