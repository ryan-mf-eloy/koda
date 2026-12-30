import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { SHELL_CSP, answerHeaders } from './headers';

it('L24 §5.3: sends the policy of the desktop renderer, and lets the browser read the manifest', () => {
  const source = readFileSync(new URL('../../main/protocol.ts', import.meta.url), 'utf8')
    // A checkout on Windows has other ends of a line.
    .replaceAll('\r\n', '\n');
  const list = /PRODUCTION_CSP = \[(.*?)\]/s.exec(source)?.[1] ?? '';
  const parts = [...list.matchAll(/"([^"]*)"|'([^']*)'(?=,\n)/g)].map((m) => m[1] ?? m[2] ?? '');
  expect(parts.length).toBeGreaterThan(8);
  // `default-src 'none'` would refuse it: the desktop has no manifest.
  const own = SHELL_CSP.split('; ').filter((part) => !parts.includes(part));
  expect(own).toEqual(["manifest-src 'self'"]);
  expect(SHELL_CSP.split('; ').filter((part) => parts.includes(part))).toEqual(parts);
});

it('keeps the start page and the code page out of every cache', () => {
  const cache = (path: string) => answerHeaders({ secure: true, path })['Cache-Control'];
  expect([cache('/'), cache('/pair')]).toEqual(['no-store', 'no-store']);
  expect(cache('/assets/app-1234.js')).toContain('immutable');
  expect(cache('/sw.js')).toBe('no-cache');
  expect(answerHeaders({ secure: false })).not.toHaveProperty('Strict-Transport-Security');
});
