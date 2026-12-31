import { isAbsolute, relative } from 'node:path';
import type { BuildManifest } from '@koda/contracts/build-manifest';

export type Mode = 'install' | 'notify';
export interface UpdatableBuild {
  mode: Mode;
  publicKey: string;
  manifest: BuildManifest;
  /** Linux in install mode: the file that is this app. */
  appImage?: string;
}

export interface Running {
  manifest: BuildManifest | undefined;
  /** `APPIMAGE` and `APPDIR`, which the start program of an AppImage sets. */
  env: Readonly<Record<string, string | undefined>>;
  execPath: string;
}

/**
 * How this build is updated: what its manifest says and never a guess (L29 §5.5). Undefined for a build
 * of a developer. The `deb` holds the same files as the AppImage, so there the question is which of
 * them runs. Another AppImage that started Koda leaves its own `APPIMAGE` in the environment, and
 * that file is not ours to replace.
 */
export function updatable({ manifest, env, execPath }: Running): UpdatableBuild | undefined {
  if (!manifest || manifest.updateMode === 'off' || !manifest.releasePublicKey) return undefined;
  const build = { manifest, publicKey: manifest.releasePublicKey };
  if (manifest.platform !== 'linux' || manifest.updateMode === 'notify')
    return { ...build, mode: manifest.updateMode };
  const { APPIMAGE: file, APPDIR: folder } = env;
  if (!file || !folder || !isAbsolute(file) || !isAbsolute(folder))
    return { ...build, mode: 'notify' };
  const inside = relative(folder, execPath);
  const ours = inside !== '' && !inside.startsWith('..') && !isAbsolute(inside);
  return ours ? { ...build, mode: 'install', appImage: file } : { ...build, mode: 'notify' };
}
