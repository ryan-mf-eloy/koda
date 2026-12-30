import { Readable } from 'node:stream';
import { KodaError, type IdGenerator } from '../../kernel';
import { createCoreInstall } from './core-install';
import { createHelperInstall } from './helper-install';
import { createRuntimeInstall } from './runtime-install';
import { pruneRuntimes } from './runtime-scripts';
import type { HostBuilds, HostInstaller, InstallHost, InstallStep } from './ports';
import {
  answerOf,
  HostPathSchema,
  NamespaceSchema,
  PortSchema,
  prelude,
  VersionSchema,
  type Reason,
} from './shell';
import * as scripts from './run-scripts';

const MINUTE = 60_000;

export interface InstallerDeps {
  builds: HostBuilds;
  ids: Pick<IdGenerator, 'ulid'>;
}

/** Runs one step on the host. The words are what the script answered after `ok`. */
export type RunStep = (
  host: Pick<InstallHost, 'script'>,
  step: InstallStep,
  script: string,
  signal: AbortSignal,
  options?: { minutes?: number; except?: readonly Reason[] },
) => Promise<{ words: string } | { reason: Reason }>;

export const failed = (step: InstallStep, reason: Reason | 'signature' | 'no_answer') =>
  reason === 'disk_full'
    ? new KodaError('host.disk_full')
    : new KodaError('host.install_failed', { params: { step, reason } });

const createRunStep =
  (ids: InstallerDeps['ids']): RunStep =>
  async (host, step, script, signal, { minutes = 1, except = [] } = {}) => {
    signal.throwIfAborted();
    const mark = 'koda-' + ids.ulid();
    const result = await host.script(prelude(mark) + script, {
      timeoutMs: minutes * MINUTE,
      signal,
    });
    const answer = answerOf(result.stdout, mark);
    if (!answer) throw failed(step, 'no_answer');
    if (answer.ok) return { words: answer.words };
    if (except.includes(answer.reason)) return { reason: answer.reason };
    throw failed(step, answer.reason);
  };

/** Takes Koda off a host. It needs no file of this version, so any POSIX host will do (§5.23). */
export function createHostRemoval({ ids }: Pick<InstallerDeps, 'ids'>) {
  const run = createRunStep(ids);
  const pruneCores = async (host: Pick<InstallHost, 'script'>, signal: AbortSignal) => {
    const answer = await run(host, 'inspect', scripts.prune, signal, { minutes: 5 });
    return { removed: 'words' in answer ? answer.words.split(' ').filter(Boolean) : [] };
  };
  return {
    pruneCores,
    async stopCore(
      host: Pick<InstallHost, 'script' | 'namespace'>,
      signal: AbortSignal,
    ): Promise<{ running: boolean }> {
      const script = scripts.stop(NamespaceSchema.parse(host.namespace));
      const answer = await run(host, 'stop', script, signal);
      return { running: 'words' in answer && answer.words === 'stopped' };
    },
    async removeNamespace(
      host: Pick<InstallHost, 'script' | 'namespace'>,
      signal: AbortSignal,
    ): Promise<{ last: boolean }> {
      const script = scripts.remove(NamespaceSchema.parse(host.namespace));
      const answer = await run(host, 'remove', script, signal, { minutes: 5 });
      if ('words' in answer && answer.words === 'last') return { last: true };
      await pruneCores(host, signal);
      await run(host, 'remove', pruneRuntimes, signal, { minutes: 5 });
      return { last: false };
    },
  };
}

/** The installer of L24b §5.13 for POSIX hosts. */
export function createHostInstaller(deps: InstallerDeps): HostInstaller {
  const run = createRunStep(deps.ids);
  const removal = createHostRemoval(deps);
  const core = createCoreInstall(deps, run);
  const helpers = createHelperInstall(deps, run);
  const runtimes = createRuntimeInstall(deps, run);
  return {
    async ensureCore(host, version, options) {
      return core(checked(host), VersionSchema.parse(version), options);
    },
    async ensureHelper(host, name, signal) {
      return helpers(checked(host), name, signal);
    },
    ensureRuntime: async (host, ...rest) => runtimes.ensureRuntime(checked(host), ...rest),
    claimRuntimes: async (host, ...rest) => runtimes.claimRuntimes(checked(host), ...rest),
    async startCore(host, version, { signal, loopback, other = false, path = null }) {
      checked(host);
      const sha256 = other ? undefined : bundleOf(deps.builds, host).sha256;
      const known = VersionSchema.parse(version);
      const script = scripts.start(host.namespace, known, sha256, { loopback, path });
      const answer = await run(host, 'start', script, signal, { except: ['newer'] });
      if ('reason' in answer) throw new KodaError('host.core_newer');
    },
    async placeKey(host, key, signal) {
      const { namespace } = checked(host);
      const answer = await run(host, 'place', scripts.keyFolder(namespace), signal);
      const folder = HostPathSchema.safeParse('words' in answer ? answer.words : '');
      if (!folder.success) throw failed('place', 'home');
      const temporary = 'link.key.tmp-' + deps.ids.ulid();
      const body = Readable.from([Buffer.from(key)]);
      await host.upload(`${folder.data}/${temporary}`, body, { mode: 0o600, signal });
      await run(host, 'place', scripts.key(namespace, temporary), signal);
    },
    async recorded(host, signal) {
      const answer = await run(host, 'inspect', scripts.recorded(checked(host).namespace), signal);
      const [current, previous] = ('words' in answer ? answer.words : '')
        .split(' ')
        .map((word) => VersionSchema.safeParse(word).data);
      return { ...(current ? { current } : {}), ...(previous ? { previous } : {}) };
    },
    async corePort(host, signal) {
      const answer = await run(host, 'inspect', scripts.port(checked(host).namespace), signal);
      const port = PortSchema.safeParse('words' in answer ? answer.words : undefined);
      return port.success ? port.data : undefined;
    },
    stopCore: async (host, signal) => removal.stopCore(checked(host), signal),
    async recordVersion(host, version, signal) {
      const temporary = 'core-version.tmp-' + deps.ids.ulid();
      const known = VersionSchema.parse(version);
      await run(host, 'place', scripts.record(checked(host).namespace, known, temporary), signal);
    },
    pruneCores: (host, signal) => removal.pruneCores(checked(host), signal),
    removeNamespace: (host, signal) => removal.removeNamespace(checked(host), signal),
  };
}

/** The scripts here are for a POSIX host. A Windows host has its own driver (L24b §5.30). */
function checked(host: InstallHost): InstallHost {
  if (host.target.startsWith('win32'))
    throw new KodaError('host.unsupported_platform', { params: { target: host.target } });
  NamespaceSchema.parse(host.namespace);
  return host;
}

export function bundleOf(builds: HostBuilds, host: InstallHost) {
  const bundle = builds.manifest.coreBundles[host.target];
  if (!bundle)
    throw new KodaError('host.unsupported_platform', { params: { target: host.target } });
  return bundle;
}
