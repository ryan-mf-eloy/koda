import { defineConfig } from '@playwright/test';

/** The part of `pnpm perf` with a window (L27 §5.4): the built app, one test after the other. */
export default defineConfig({
  testDir: './electron',
  testMatch: /.*\.perf\.ts/,
  outputDir: '../test-results/perf-electron',
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env['CI'],
  // A second try would hide the first number.
  retries: 0,
  timeout: 900_000,
  reporter: [['list']],
});
