/** The steps of `index.ts`. */
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import * as z from 'zod';
import {
  BuildManifestSchema,
  ManagedRuntimeSchema,
} from '../../../src/contracts/build-manifest.ts';
import { TARGETS } from '../../host-bundle/targets.ts';
import { browserArchives } from './browsers.ts';
import { releaseProblems } from './check.ts';
import { fetchBrowsers, fetchRuntimes, overHttps } from './fetch.ts';
import { nodePinProblems } from './node-pins.ts';

const root = resolve(import.meta.dirname, '../../..');
const keys = join(root, 'resources/keys/nodejs');
const json = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'));

function report(problems: readonly string[]) {
  if (problems.length > 0) throw new Error('This cannot be released:\n' + problems.join('\n'));
  process.stdout.write('everything is there\n');
}

/** `index.ts` calls it with the words of its command line. */
export async function main([step, folder = '']: readonly string[]): Promise<void> {
  if (step === 'fetch' && folder) {
    const base = process.env['KODA_RELEASE_BASE_URL'];
    if (!base) throw new Error('KODA_RELEASE_BASE_URL is not set');
    const write = (name: string, value: unknown) =>
      writeFileSync(join(root, 'resources', name), JSON.stringify(value, null, 2) + '\n');
    const pins = z.array(ManagedRuntimeSchema);
    const runtimes = pins.parse(json(join(root, 'resources/managed-runtimes.json')));
    write('managed-runtimes.json', await fetchRuntimes(folder, runtimes, base));
    write('browser-builds.json', await fetchBrowsers(folder, browserArchives(root), base));
  } else if (step === 'check' && folder) {
    const manifest = BuildManifestSchema.parse(json(join(folder, 'build-manifest.json')));
    const [chromium] = browserArchives(root);
    report(
      releaseProblems({
        folder,
        manifest,
        publicKey: manifest.releasePublicKey,
        revision: chromium?.revision ?? '',
        keys,
        machine: root,
      }),
    );
  } else if (step === 'node-pins') {
    const targets = TARGETS.filter((target) => target !== 'portable');
    report(
      await nodePinProblems(
        json(join(root, 'scripts/host-bundle/node.json')),
        targets,
        keys,
        overHttps,
      ),
    );
  } else {
    throw new Error('Say `fetch <folder>`, `check <folder>` or `node-pins`');
  }
}
