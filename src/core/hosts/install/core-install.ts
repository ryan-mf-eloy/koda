import { createHash } from 'node:crypto';
import { Transform, type Readable } from 'node:stream';
import type { CoreBundles } from '@koda/contracts/host-builds';
import { isKodaError, KodaError } from '../../kernel';
import { download, inspect, place, unpack, verify, type CoreFiles } from './core-scripts';
import { bundleOf, failed, type InstallerDeps, type RunStep } from './installer';
import type { HostInstaller, InstallHost, InstallOptions } from './ports';
import { HostPathSchema } from './shell';
import { checkRelease } from './signature';

type Bundle = NonNullable<CoreBundles['portable']>;

/** Brings one version to a host: from the release if the host can, else through this computer. */
export function createCoreInstall(
  { builds, ids }: InstallerDeps,
  run: RunStep,
): HostInstaller['ensureCore'] {
  return async (host, version, options) => {
    const { signal } = options;
    const step: NonNullable<InstallOptions['onStep']> = (name, pct) => options.onStep?.(name, pct);
    const bundle = bundleOf(builds, host);
    const files: CoreFiles = {
      version,
      namespace: host.namespace,
      temporary: `${version}.tmp-${host.namespace}-${ids.ulid()}`,
      pin: { size: bundle.size, sha256: bundle.sha256 },
    };
    step('inspect', null);
    const found = await run(host, 'inspect', inspect(files), signal, { minutes: 5 });
    const [state, ...path] = ('words' in found ? found.words : '').split(' ');
    if (state === 'ready') return { reused: true };
    const root = HostPathSchema.safeParse(path.join(' '));
    if (!root.success) throw failed('inspect', 'home');

    if (builds.releasePublicKey !== undefined) {
      step('signature', null);
      if (!(await checkRelease(builds, bundle, signal))) throw failed('signature', 'signature');
    }
    if (!(await fromRelease(host, files, bundle, options))) {
      await throughHere(host, files, bundle, root.data, options);
      step('verify', null);
      await run(host, 'verify', verify(files), signal, { minutes: 10 });
    }
    step('unpack', null);
    await run(host, 'unpack', unpack(files), signal, { minutes: 20 });
    step('place', null);
    await run(host, 'place', place(files), signal, { minutes: 10 });
    return { reused: false };
  };

  /** False when the host cannot fetch it, or got something else: a proxy may answer for GitHub. */
  async function fromRelease(
    host: InstallHost,
    files: CoreFiles,
    bundle: Bundle,
    { signal, onStep }: InstallOptions,
  ): Promise<boolean> {
    onStep?.('download', null);
    const got = await run(host, 'download', download(files, bundle.url), signal, {
      minutes: 60,
      except: ['no_curl', 'download'],
    });
    if ('reason' in got) return false;
    onStep?.('verify', null);
    const right = await run(host, 'verify', verify(files), signal, {
      minutes: 10,
      except: ['mismatch', 'missing'],
    });
    return 'words' in right;
  }

  async function throughHere(
    host: InstallHost,
    files: CoreFiles,
    bundle: Bundle,
    root: string,
    { signal, onStep }: InstallOptions,
  ) {
    onStep?.('upload', 0);
    let body: Readable;
    try {
      body = await builds.download(bundle.url, bundle.size, signal);
    } catch (error) {
      if (signal.aborted || !isKodaError(error)) throw error;
      throw failed('download', 'download');
    }
    const pinned = pinnedStream(bundle, (pct) => onStep?.('upload', pct));
    body.once('error', (error) => pinned.destroy(error));
    pinned.once('close', () => body.destroy());
    try {
      await host.upload(`${root}/core/${files.temporary}.part`, body.pipe(pinned), {
        mode: 0o600,
        signal,
      });
    } catch (error) {
      if (pinned.errored instanceof KodaError) throw pinned.errored;
      throw error;
    }
  }
}

/**
 * Passes on a file of the known size and hash and nothing else. The end is only reached when both
 * are right, so an upload of other bytes fails before the host is asked to look at them.
 */
export function pinnedStream(
  pin: { size: number; sha256: string },
  onPct: (pct: number) => void,
): Transform {
  const hash = createHash('sha256');
  let bytes = 0;
  let last = 0;
  const wrong = () => failed('download', 'mismatch');
  return new Transform({
    transform(chunk: Buffer, _, done) {
      bytes += chunk.length;
      if (bytes > pin.size) return done(wrong());
      hash.update(chunk);
      const pct = Math.floor((bytes / pin.size) * 100);
      if (pct > last) onPct((last = pct));
      done(null, chunk);
    },
    flush(done) {
      done(bytes === pin.size && hash.digest('hex') === pin.sha256 ? null : wrong());
    },
  });
}
