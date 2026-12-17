import {
  chmodSync,
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Arch } from 'electron-builder';
import { expect, it } from 'vitest';

interface Package {
  pnpm: { overrides: Record<string, string>; onlyBuiltDependencies: string[] };
  scripts: { postinstall: string };
  build: { afterPack: string; asarUnpack: string[] };
}
interface Pack {
  afterPack(context: {
    appOutDir: string;
    electronPlatformName: string;
    packager: { appInfo: { productFilename: string } };
    arch: Arch;
  }): Promise<void>;
}
const root = resolve(import.meta.dirname, '../..');
const config = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as Package;
const load = async () =>
  (await import(/* @vite-ignore */ pathToFileURL(join(root, config.build.afterPack)).href)) as Pack;
const context = (dir: string, platform = 'darwin') => ({
  appOutDir: dir,
  electronPlatformName: platform,
  packager: { appInfo: { productFilename: 'Koda' } },
  arch: Arch.arm64,
});
it('keeps the PTY helper unpacked and excludes all eight optional Copilot runtime binaries', () => {
  expect(config.scripts.postinstall).toBe('node scripts/pty-helper.mjs');
  expect(config.pnpm.onlyBuiltDependencies).toContain('node-pty');
  expect(config.build.asarUnpack).toEqual(
    expect.arrayContaining([
      '**/node_modules/node-pty/prebuilds/**',
      '**/node_modules/node-pty/build/Release/**',
    ]),
  );
  for (const os of ['win32', 'darwin', 'linux', 'linuxmusl'])
    for (const arch of ['arm64', 'x64']) {
      expect(
        config.pnpm.overrides[
          '@microsoft/copilot-sdk@2.0.15>@microsoft/copilot-sdk-' + os + '-' + arch
        ],
      ).toBe('-');
    }
});
it('refuses to ship a missing native helper on macOS and leaves other targets alone', async ({
  onTestFinished,
}) => {
  const out = mkdtempSync(join(tmpdir(), 'koda-pty-stage-'));
  onTestFinished(() => rmSync(out, { recursive: true, force: true }));
  const hook = await load();
  for (const platform of ['linux', 'win32']) await hook.afterPack(context(out, platform));
  expect(existsSync(join(out, 'Koda.app'))).toBe(false);
  await expect(hook.afterPack(context(out))).rejects.toThrow();
});
it.skipIf(process.platform === 'win32')(
  'gives the staged helper execute permission without chmod on the package store',
  async ({ onTestFinished }) => {
    const out = mkdtempSync(join(tmpdir(), 'koda-pty-pack-'));
    onTestFinished(() => rmSync(out, { recursive: true, force: true }));
    const folder = join(
      out,
      'Koda.app',
      'Contents',
      'Resources',
      'app.asar.unpacked',
      'node_modules',
      'node-pty',
      'prebuilds',
      'darwin-arm64',
    );
    mkdirSync(folder, { recursive: true });
    const original = join(out, 'original');
    const helper = join(folder, 'spawn-helper');
    writeFileSync(original, 'fixture');
    chmodSync(original, 0o644);
    writeFileSync(join(folder, 'pty.node'), 'fixture module');
    linkSync(original, helper);
    const hook = await load();
    await hook.afterPack(context(out));
    const staged = statSync(helper);
    expect(staged.mode & 0o777).toBe(0o755);
    expect(statSync(original).mode & 0o777).toBe(0o644);
    expect(staged.ino).not.toBe(statSync(original).ino);
    expect(readFileSync(helper, 'utf8')).toBe('fixture');
    await hook.afterPack(context(out));
    expect(statSync(helper).ino).toBe(staged.ino);
  },
);
