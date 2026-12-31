import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { expect, test } from '@playwright/test';
import { record } from '../../test/fixtures/perf-record';

/** B19 and L27 AC 8, from the files that the app loads. */
const DIST = resolve(import.meta.dirname, '../../out/renderer');
const KB = 1_000;

const html = readFileSync(join(DIST, 'index.html'), 'utf8');
const source = (file: string) => readFileSync(join(DIST, file), 'utf8');
const gzip = (file: string) => gzipSync(readFileSync(join(DIST, file))).length;

/** The scripts a file imports before it runs. `import()` is not one of them. */
function imports(file: string): string[] {
  const found = source(file).matchAll(
    /(?:^|[;}])\s*import\s*(?:[^"'()]*?from\s*)?["']\.\/([^"']+\.js)["']/g,
  );
  return [...found].map(([, name]) => `assets/${String(name)}`);
}

function closure(files: readonly string[]): Set<string> {
  const all = new Set<string>();
  const add = (file: string) => {
    if (all.has(file)) return;
    all.add(file);
    imports(file).forEach(add);
  };
  files.forEach(add);
  return all;
}

test('B19: the JavaScript before the first screen and of each part', () => {
  const first = [...html.matchAll(/(?:src|href)="(?:\.?\/)?(assets\/[^"]+\.js)"/g)].map(
    ([, file]) => String(file),
  );
  expect(first.length).toBeGreaterThan(0);
  const entry = closure(first);
  const size = [...entry].reduce((sum, file) => sum + gzip(file), 0);
  record('B19.entry', size, 1, { files: entry.size });

  const parts = readdirSync(join(DIST, 'assets'))
    .filter((name) => name.endsWith('.js'))
    .map((name) => `assets/${name}`)
    .filter((file) => !entry.has(file))
    .map((file) => ({ file, size: gzip(file) }))
    .toSorted((a, b) => b.size - a.size);
  record('B19.route', parts[0]?.size ?? 0, Math.max(1, parts.length), {
    largest: parts[0]?.file.replace(/-[\w-]{8}\.js$/, '') ?? 'none',
    'over 250 KB': parts.filter((part) => part.size > 250 * KB).length,
  });
  // The names of the classes of the library stay in every build of it.
  expect([...entry].filter((file) => source(file).includes('$ZodType'))).toEqual([]);
});
