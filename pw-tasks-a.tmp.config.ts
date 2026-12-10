import { existsSync } from 'node:fs';
import { defineConfig } from '@playwright/test';
const sandboxChromium = '/opt/pw-browsers/chromium';
export default defineConfig({
  testDir: './e2e',
  reporter: [['list']],
  workers: 4,
  use: {
    baseURL: 'http://localhost:5198',
    viewport: { width: 1440, height: 900 },
    launchOptions: { executablePath: existsSync(sandboxChromium) ? sandboxChromium : undefined },
    reducedMotion: 'reduce',
  },
  projects: [{ name: 'e2e', testMatch: /(a11y|flows)\.spec\.ts/ }],
});
