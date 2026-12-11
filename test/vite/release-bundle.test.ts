import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  BUNDLES,
  TEST_BUILD_MARKER,
  releaseBundleProblems,
  testBuildMarker,
} from '../../scripts/release-bundle';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function outDir(testBundles: readonly string[] = []): string {
  const dir = mkdtempSync(join(tmpdir(), 'koda-out-'));
  dirs.push(dir);
  for (const bundle of BUNDLES) {
    mkdirSync(join(dir, bundle));
    writeFileSync(join(dir, bundle, 'index.js'), '// bundle\n');
    if (testBundles.includes(bundle)) writeFileSync(join(dir, bundle, TEST_BUILD_MARKER), 'test');
  }
  return dir;
}

function emitted(mode: string): string[] {
  const files: string[] = [];
  testBuildMarker(mode).generateBundle.call({ emitFile: (file) => files.push(file.fileName) });
  return files;
}

describe('release package guard (L28 AC 12)', () => {
  it('passes a complete release build', () => {
    expect(releaseBundleProblems(outDir())).toEqual([]);
  });

  it('refuses a test build, or a mix of test and release bundles', () => {
    expect(releaseBundleProblems(outDir(['main']))).toEqual(['main: test build']);
    expect(releaseBundleProblems(outDir(BUNDLES))).toEqual([
      'main: test build',
      'preload: test build',
      'renderer: test build',
    ]);
  });

  it('refuses a missing bundle', () => {
    const dir = outDir();
    rmSync(join(dir, 'preload'), { recursive: true });
    expect(releaseBundleProblems(dir)).toEqual(['preload: missing']);
  });

  it('marks test-mode bundles only', () => {
    expect(emitted('test')).toEqual([TEST_BUILD_MARKER]);
    expect(emitted('production')).toEqual([]);
    expect(emitted('development')).toEqual([]);
  });

  it('`pnpm package` runs the guard between the build and electron-builder', () => {
    const pkg = JSON.parse(
      readFileSync(resolve(import.meta.dirname, '../../package.json'), 'utf8'),
    ) as {
      scripts: Record<string, string>;
    };
    expect(pkg.scripts['package']).toBe(
      'electron-vite build && node --experimental-strip-types scripts/release-bundle.ts && electron-builder',
    );
  });
});
