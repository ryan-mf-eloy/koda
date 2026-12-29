import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { tempDir } from '../../kernel/testing';
import { installedChromium } from './chromium-fixture';

/**
 * R4520: between the start of the browser and its row in `processes` nothing knows it. A Core that
 * dies there leaves no browser, because the browser ends with the pipe of its parent.
 */
const executable = await installedChromium();
const library = createRequire(import.meta.url).resolve('playwright-core');

const PARENT = `
const { default: { chromium } } = await import(process.argv[2]);
const context = await chromium.launchPersistentContext(process.argv[4], {
  executablePath: process.argv[3], headless: true, chromiumSandbox: false,
  handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false,
});
const session = await context.browser().newBrowserCDPSession();
const { processInfo } = await session.send('SystemInfo.getProcessInfo');
console.log(JSON.stringify(processInfo.map(({ id }) => id)));
setInterval(() => {}, 1000);
`;

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

describe.skipIf(executable === null || process.platform === 'win32')('a Core that dies', () => {
  let t: ReturnType<typeof tempDir>;
  beforeEach(() => (t = tempDir()));
  afterEach(() => t.cleanup());

  it('leaves no browser, also before the browser is in the table (R4520)', async () => {
    const script = join(t.path, 'parent.mjs');
    writeFileSync(script, PARENT);
    const parent = spawn(
      process.execPath,
      [script, pathToFileURL(library).href, executable ?? '', join(t.path, 'profile')],
      { stdio: ['ignore', 'pipe', 'inherit'] },
    );
    const pids = await new Promise<number[]>((resolve, reject) => {
      let text = '';
      parent.stdout.on('data', (chunk: Buffer) => {
        text += chunk.toString();
        if (text.endsWith('\n')) resolve(JSON.parse(text) as number[]);
      });
      parent.once('exit', (code) => reject(new Error(`the parent ended with ${String(code)}`)));
    });
    expect(pids.length).toBeGreaterThan(1);
    expect(pids.every(alive)).toBe(true);
    parent.kill('SIGKILL');
    await vi.waitFor(() => expect(pids.filter(alive)).toEqual([]), { timeout: 10_000 });
  });
});
