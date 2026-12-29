import { basename, posix } from 'node:path';
import {
  builtInDenylist,
  expandDenyEntries,
  hostMachine,
  type HostGround,
  type MachineFacts,
} from '../../guardrails';
import type { HostDriver, HostWorkSource } from '../../hosts';
import { KodaError, quoted, type Clock } from '../../kernel';
import { realpathOnHost } from '../../workspace';
import type { HostLinks } from './m10-hosts';

/** Where the work of an agent on an SSH host is, and what the policy knows of that host (L09 §5.9). */

const LOOK_AGAIN_MS = 60_000;
const SCRIPT_MS = 20_000;
/** The one folder for temporary files that every POSIX system has. */
const TEMP = '/tmp';

export interface HostGroundDeps {
  rows: Pick<HostLinks['rows'], 'find'>;
  drivers: { of(hostId: string): Pick<HostWorkSource, 'driver'> };
  /** The entries that a person added to the denylist. */
  extra(): string[];
  vaultUnlocked(): boolean;
  clock: Clock;
}

interface Seen {
  driver: HostDriver;
  at: number;
  entries: string;
  denylist: string[];
}

/**
 * The folder of an agent on a host. It keeps the name of the folder here, and a part of the id
 * tells two agents with folders of one name apart.
 */
const nameOf = (agent: { id: string; outputDir: string }) =>
  `${basename(agent.outputDir.replace(/\\/g, '/')) || 'agent'}-${agent.id.slice(-6).toLowerCase()}`;

export function createHostGround(deps: HostGroundDeps) {
  const seen = new Map<string, Seen>();
  const links = new Map<string, Map<string, string>>();
  /** Folders of runs that were made over a connection. */
  const made = new WeakMap<HostDriver, Set<string>>();

  function rowOf(hostId: string) {
    const row = deps.rows.find(hostId);
    if (!row) throw new KodaError('host.not_found');
    return row;
  }
  /** What the host said at its last probe. Nothing works on a host before the first one. */
  function homeOf(hostId: string) {
    const caps = rowOf(hostId).capabilities;
    if (!caps?.folders) throw new KodaError('host.offline');
    return { ...caps.folders, darwin: caps.os.startsWith('Darwin') };
  }

  function entriesOf(hostId: string): string[] {
    const { home, darwin, config, data } = homeOf(hostId);
    const env = { XDG_CONFIG_HOME: config, XDG_DATA_HOME: data };
    return [
      ...builtInDenylist(home, darwin ? 'darwin' : 'linux', `${home}/.koda`, env),
      ...expandDenyEntries(deps.extra(), home).filter((path) => posix.isAbsolute(path)),
    ];
  }

  function groundOf(hostId: string): HostGround {
    const { home, darwin } = homeOf(hostId);
    const entries = entriesOf(hostId);
    return {
      home,
      darwin,
      links: [...(links.get(hostId) ?? [])],
      denylist: [...new Set([...entries, ...(seen.get(hostId)?.denylist ?? [])])],
    };
  }

  /** The folder of an agent, and the one for the temporary files of a run. */
  function folders(hostId: string, agent: { id: string; outputDir: string }, runId: string | null) {
    // An old session of a host that is gone can still be read, and nothing works there.
    const row = deps.rows.find(hostId);
    const home = row?.capabilities?.folders?.home ?? '/nonexistent';
    const work = row?.default_dir ?? `${home}/koda`;
    return {
      outputDir: posix.join(work, 'agents', nameOf(agent)),
      tempDir: runId === null ? null : `${TEMP}/koda-${runId}`,
    };
  }

  async function look(hostId: string, driver: HostDriver): Promise<void> {
    const entries = entriesOf(hostId);
    const key = entries.join('\n');
    const last = seen.get(hostId);
    const at = deps.clock.now();
    if (last?.driver === driver && last.entries === key && at - last.at < LOOK_AGAIN_MS) return;
    const denylist = await Promise.all(entries.map((path) => realpathOnHost(driver.files, path)));
    seen.set(hostId, { driver, at, entries: key, denylist });
  }

  return {
    look,
    machine: (hostId: string): MachineFacts => hostMachine(groundOf(hostId), deps.vaultUnlocked),
    folders,
    /**
     * Before a call of a run: what the folders of the host lead to now, and the folders of the run.
     * A denied folder that became a link elsewhere is known within a minute.
     */
    async ready(
      hostId: string,
      run: { outputDir: string | null; tempDir: string | null },
      driver: HostDriver,
      signal: AbortSignal,
    ): Promise<void> {
      await look(hostId, driver);
      const known = made.get(driver) ?? new Set<string>();
      made.set(driver, known);
      const wanted = [run.outputDir, run.tempDir].filter((path) => path !== null);
      const key = wanted.join('\n');
      if (known.has(key)) return;
      const { outputDir, tempDir } = run;
      const text = `umask 077
${outputDir === null ? '' : `mkdir -p -- ${quoted(outputDir)} || exit 1`}
${tempDir === null ? 'exit 0' : `t=${quoted(tempDir)}`}
mkdir -- "$t" 2> /dev/null || { [ -d "$t" ] && [ ! -h "$t" ] && chmod 700 -- "$t"; } || exit 1
`;
      const { code } = await driver.script(text, { timeoutMs: SCRIPT_MS, signal });
      if (code !== 0) throw new KodaError('host.path_denied', { detail: wanted[0] ?? '' });
      const leads = links.get(hostId) ?? new Map<string, string>();
      links.set(hostId, leads);
      const places = [TEMP, ...(outputDir === null ? [] : [outputDir])];
      const real = await Promise.all(places.map((path) => realpathOnHost(driver.files, path)));
      places.forEach((path, i) => {
        if (real[i] === undefined || real[i] === path) leads.delete(path);
        else leads.set(path, real[i]);
      });
      known.add(key);
    },
  };
}
export type HostGroundService = ReturnType<typeof createHostGround>;
