/**
 * electron-builder `beforePack` hook (package.json `build.beforePack`): the same check as
 * `pnpm package` runs before electron-builder (`scripts/release-bundle.ts`), so a test build
 * (`--mode test`, test hooks on) cannot be packaged even when electron-builder is called directly.
 * A failing check throws, and electron-builder stops before it writes a package.
 */
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import process from 'node:process';
import { URL, fileURLToPath } from 'node:url';

const checker = fileURLToPath(new URL('./release-bundle.ts', import.meta.url));

/** @param {{ packager: { projectDir?: string; info?: { projectDir: string } } }} context */
export default async function beforePack(context) {
  const projectDir = context.packager.projectDir ?? context.packager.info?.projectDir;
  if (!projectDir) throw new Error('beforePack: no project directory');
  try {
    execFileSync(
      process.execPath,
      ['--experimental-strip-types', checker, join(projectDir, 'out')],
      { stdio: ['ignore', 'inherit', 'pipe'] },
    );
  } catch (error) {
    const detail = String(error && error.stderr ? error.stderr : error).trim();
    throw new Error(`Refusing to package: ${detail}`, { cause: error });
  }
}
