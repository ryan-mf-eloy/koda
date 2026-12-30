import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { onTestFinished } from 'vitest';
import * as z from 'zod';
import { version } from '../../package.json';
import { readTarGz, tarGz } from '../../scripts/host-bundle/archive';
import { tempDir } from '../../src/core/kernel/testing';
import type { SshContainer } from '../ssh-container';

const root = resolve(import.meta.dirname, '../..');
const TARGET = 'linux-x64';
const BUILT = join(root, 'out/host', `${TARGET}.json`);
const Pin = z.object({ file: z.string(), size: z.number(), sha256: z.string() });
const RELEASES = 'https://releases.koda.invalid';

/**
 * True where `pnpm bundle:host` made the Core for a Linux host from this commit. The CI job
 * `host-bundle` does, and sets `KODA_REQUIRE_HOST_BUNDLE`, so that no test is left out there.
 */
export const hasHostBundle =
  process.platform === 'linux' && (!!process.env.KODA_REQUIRE_HOST_BUNDLE || existsSync(BUILT));

/** One release of Koda: its version, the Core for a host and the resources of its app. */
export interface Release {
  version: string;
  archive: Buffer;
  resourcesDir: string;
}

/** The release that this commit would be. */
export function thisRelease(): Release {
  const pin = Pin.parse(JSON.parse(readFileSync(BUILT, 'utf8')));
  return release(version, readFileSync(join(root, 'out/host', pin.file)));
}

/** The same program under the name of an earlier release. */
export function earlierRelease(of: Release, name: string): Release {
  const entries = readTarGz(of.archive).map((entry) => {
    if (entry.path !== 'bin/koda-core') return entry;
    const script = entry.data.toString().replace('"$@"', `"$@" --app-version ${name}`);
    return { ...entry, data: Buffer.from(script) };
  });
  return release(name, tarGz(entries, 0, 1));
}

function release(name: string, archive: Buffer): Release {
  const { path, cleanup } = tempDir('koda-release-');
  onTestFinished(cleanup);
  for (const file of readdirSync(join(root, 'resources')))
    if (file !== 'build-manifest.json')
      symlinkSync(join(root, 'resources', file), join(path, file));
  mkdirSync(join(path, 'host-helpers'));
  const pin = {
    url: `${RELEASES}/${name}.tar.gz`,
    size: archive.length,
    sha256: createHash('sha256').update(archive).digest('hex'),
  };
  writeFileSync(
    join(path, 'build-manifest.json'),
    JSON.stringify({ coreBundles: { [TARGET]: pin } }),
  );
  return { version: name, archive, resourcesDir: path };
}

/** The network of a container that has none: only its `curl` gets to the releases. */
const CURL = `#!/bin/sh
while [ $# -gt 0 ]; do
  case $1 in -o) shift; out=$1 ;; ${RELEASES}/*) name=\${1##*/} ;; esac
  shift
done
cp "/srv/releases/$name" "$out"
`;

/** Puts releases where the container finds them. */
export async function publish(container: SshContainer, ...releases: Release[]): Promise<void> {
  const write = 'mkdir -p "$(dirname "$1")" && cat > "$1" && chmod "$2" "$1"';
  const put = (path: string, input: string | Buffer, mode: string) =>
    container.run(['sh', '-c', write, 'put', path, mode], { input });
  await put('/usr/local/bin/curl', CURL, '755');
  for (const { version: name, archive } of releases)
    await put(`/srv/releases/${name}.tar.gz`, archive, '644');
}
