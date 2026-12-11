import { statSync } from 'node:fs';
import { release } from 'node:os';
import { fileURLToPath } from 'node:url';
import type { BuildInfo } from './ports';

/**
 * `app.about`'s build part before L29's build manifest exists (M11): only what this process
 * really knows. `commit` is `unknown`; the build date is when this Core file was built (its
 * modification time); a build without a manifest is a development build: unsigned, channel
 * `dev`, updates `off` (§5.10 "Updates are off in development builds").
 */
export function localBuildInfo(args: {
  version: string;
  platform: string;
  node: string;
  electron?: string | undefined;
  schemaHead: string | null;
}): BuildInfo {
  let built: Date;
  try {
    built = statSync(fileURLToPath(import.meta.url)).mtime;
  } catch {
    built = new Date(0);
  }
  return {
    version: args.version,
    commit: 'unknown',
    buildDate: built.toISOString(),
    channel: 'dev',
    signingTrack: 'unsigned',
    updateMode: 'off',
    electron: args.electron ?? null,
    chromium: process.versions['chrome'] ?? null,
    node: args.node,
    os: `${args.platform} ${release()}`,
    arch: process.arch,
    schemaVersion: args.schemaHead,
  };
}
