import { inspectHelper, placeHelper, type HelperFiles } from './helper-scripts';
import { pinnedStream } from './core-install';
import { failed, type InstallerDeps, type RunStep } from './installer';
import type { HelperName, HostInstaller } from './ports';
import { HostPathSchema } from './shell';

const FILES: Record<HelperName, string> = {
  kodaHook: 'koda-hook',
  kodaNetbridge: 'koda-netbridge',
  kodaDesk: 'koda-desk',
  kodaWinsup: 'koda-winsup.exe',
  gitCredentialHelper: 'koda-git-credential.exe',
};

/** Brings one helper to a host. It ships in the desktop app, so nothing is downloaded. */
export function createHelperInstall(
  { builds, ids }: InstallerDeps,
  run: RunStep,
): HostInstaller['ensureHelper'] {
  return async (host, name, signal) => {
    const pin = builds.manifest.hostHelpers[host.target]?.[name];
    if (!pin) return undefined;
    const file = FILES[name];
    const files: HelperFiles = {
      file,
      temporary: `${file}.tmp-${host.namespace}-${ids.ulid()}`,
      namespace: host.namespace,
      pin,
    };
    const found = await run(host, 'inspect', inspectHelper(files), signal);
    const [state, ...rest] = ('words' in found ? found.words : '').split(' ');
    const root = HostPathSchema.safeParse(rest.join(' '));
    if (!root.success) throw failed('inspect', 'home');
    const folder = `${root.data}/bin/${pin.sha256}`;
    if (state === 'unusable') return undefined;
    if (state !== 'ready') {
      const body = await builds.helper(host.target, name);
      const pinned = pinnedStream(pin, () => undefined);
      body.once('error', (error) => pinned.destroy(error));
      pinned.once('close', () => body.destroy());
      await host.upload(`${folder}/${files.temporary}`, body.pipe(pinned), {
        mode: 0o700,
        signal,
      });
      const placed = await run(host, 'place', placeHelper(files), signal);
      if (!('words' in placed) || placed.words !== 'ready') return undefined;
    }
    return `${folder}/${file}`;
  };
}
