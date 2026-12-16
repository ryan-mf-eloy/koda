import { EventEmitter } from 'node:events';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const contents = Object.assign(new EventEmitter(), { setWindowOpenHandler: vi.fn() });
vi.mock('electron', () => ({
  BrowserWindow: class extends EventEmitter {
    webContents = contents;
    loadURL = vi.fn();
  },
  shell: {},
  protocol: {},
  session: {},
}));
const { createMainWindow } = await import('./window');

function prevented(
  event: 'will-navigate' | 'will-redirect' | 'will-frame-navigate',
  url: string,
  isMainFrame = true,
) {
  const preventDefault = vi.fn();
  contents.emit(event, { url, isMainFrame, preventDefault }, url);
  return preventDefault.mock.calls.length > 0;
}

describe('L03 §5.8: main-window navigation', () => {
  beforeEach(() => {
    contents.removeAllListeners();
  });

  it('keeps the custom app origin, including reloads and local redirects', () => {
    createMainWindow(undefined);
    for (const event of ['will-navigate', 'will-redirect'] as const) {
      expect(prevented(event, 'app://koda/index.html#/home')).toBe(false);
      for (const url of [
        'https://x/',
        'app://koda@x/',
        'app://koda.local/',
        'file:///index.html',
        'blob:app://koda/1',
        'koda-img://proxy/1',
        'koda-frame://one/',
        'koda-artifact://one/',
      ]) {
        expect(prevented(event, url), url).toBe(true);
      }
    }
  });

  it('accepts only the configured origin in development', () => {
    createMainWindow('http://localhost:5173/');
    for (const event of ['will-navigate', 'will-redirect'] as const) {
      expect(prevented(event, 'http://localhost:5173/index.html')).toBe(false);
      expect(prevented(event, 'http://localhost:51730/')).toBe(true);
      expect(prevented(event, 'app://koda/index.html')).toBe(true);
    }
  });

  it('refuses frame navigation and redirects without a live registration', () => {
    createMainWindow(undefined);
    for (const event of ['will-frame-navigate', 'will-redirect'] as const) {
      for (const url of [
        'https://x/',
        'koda-frame://one/',
        'koda-artifact://one/',
        'app://koda/index.html',
      ]) {
        expect(prevented(event, url, false), url).toBe(true);
      }
    }
  });
});
