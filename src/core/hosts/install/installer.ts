import { KodaError, type IdGenerator } from '../../kernel';
import { createCoreInstall } from './core-install';
import { createHelperInstall } from './helper-install';
import type { HostBuilds, HostInstaller, InstallHost, InstallStep } from './ports';
import { answerOf, NamespaceSchema, prelude, VersionSchema, type Reason } from './shell';
import * as scripts from './run-scripts';

const MINUTE = 60_000;

export interface InstallerDeps {
  builds: HostBuilds;
  ids: Pick<IdGenerator, 'ulid'>;
}

/** Runs one step on the host. The words are what the script answered after `ok`. */
export type RunStep = (
  host: InstallHost,
  step: InstallStep,
  script: string,
  signal: AbortSignal,
  options?: { minutes?: number; except?: readonly Reason[] },
) => Promise<{ words: string } | { reason: Reason }>;

export const failed = (step: InstallStep, reason: Reason | 'signature' | 'no_answer') =>
  reason === 'disk_full'
    ? new KodaError('host.disk_full')
    : new KodaError('host.install_failed', { params: { step, reason } });

/** The installer of L24b §5.13 for POSIX hosts. */
export function createHostInstaller(deps: InstallerDeps): HostInstaller {
  const run: RunStep = async (host, step, script, signal, { minutes = 1, except = [] } = {}) => {
    signal.throwIfAborted();
    const mark = 'koda-' + deps.ids.ulid();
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
  const core = createCoreInstall(deps, run);
  const helpers = createHelperInstall(deps, run);
  const pruneCores: HostInstaller['pruneCores'] = async (host, signal) => {
    const answer = await run(checked(host), 'inspect', scripts.prune, signal, { minutes: 5 });
    return { removed: 'words' in answer ? answer.words.split(' ').filter(Boolean) : [] };
  };
  return {
    async ensureCore(host, version, options) {
      return core(checked(host), VersionSchema.parse(version), options);
    },
    async ensureHelper(host, name, signal) {
      return helpers(checked(host), name, signal);
    },
    async startCore(host, version, signal) {
      const { sha256 } = bundleOf(deps.builds, checked(host));
      const script = scripts.start(host.namespace, VersionSchema.parse(version), sha256);
      await run(host, 'start', script, signal);
    },
    async stopCore(host, signal) {
      const script = scripts.stop(checked(host).namespace);
      const answer = await run(host, 'stop', script, signal);
      return { running: 'words' in answer && answer.words === 'stopped' };
    },
    async recordVersion(host, version, signal) {
      const temporary = 'core-version.tmp-' + deps.ids.ulid();
      const known = VersionSchema.parse(version);
      await run(host, 'place', scripts.record(checked(host).namespace, known, temporary), signal);
    },
    pruneCores,
    async removeNamespace(host, signal) {
      const script = scripts.remove(checked(host).namespace);
      const answer = await run(host, 'remove', script, signal, { minutes: 5 });
      if ('words' in answer && answer.words === 'last') return { last: true };
      await pruneCores(host, signal);
      return { last: false };
    },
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
