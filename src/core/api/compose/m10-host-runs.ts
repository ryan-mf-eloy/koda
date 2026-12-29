import { dirname, posix } from 'node:path';
import { workspaceRewindFiles, type EngineRuns, type RewindFiles } from '../../engine';
import { KodaError } from '../../kernel';
import type { Secrets } from '../../secrets';
import type { Storage } from '../../storage';
import { rootsGuard } from '../../workspace';
import { blobReader } from './engine-runs';
import { addedDenyEntries } from './guardrails';
import type { M3Area } from './m3';
import { createHostGround } from './m10-host-ground';
import { servesWork } from './m10-host-use';
import type { HostLinks } from './m10-hosts';
import type { HostRuns } from './m10-tool-scope';
import { buildHostWorkspaces } from './m10-workspaces';
import type { RunnerArea } from './runner';
import type { Kernel } from './types';

/** Runs that work on an SSH host: their folders, their files and their wait for it (L24b §5.7). */

const AT_WORK = `('queued', 'running', 'waiting_approval', 'waiting_input', 'held')`;

export interface HostRunsDeps {
  hosts: HostLinks;
  m3: Pick<M3Area, 'procs'>;
  secrets: Secrets;
  storage: Pick<Storage, 'blobs'>;
  engine: Pick<EngineRuns, 'transitions' | 'scheduler'>;
  runner: Pick<RunnerArea, 'driver' | 'heldByHost'>;
}

export function buildHostRuns(k: Kernel, deps: HostRunsDeps) {
  const { hosts, engine, runner } = deps;
  const { links, rows, drivers } = hosts;
  const { conn } = k.db;
  const hostOf = conn.prepare('select host_id from runs where id = ?').pluck();
  const statusOf = conn.prepare('select status from runs where id = ?').pluck();
  const wanted = conn
    .prepare(`select distinct host_id from runs where host_id is not null and status in ${AT_WORK}`)
    .pluck();

  const ground = createHostGround({
    rows,
    drivers,
    extra: addedDenyEntries(k),
    vaultUnlocked: () => deps.secrets.vault.state() === 'unlocked',
    clock: k.clock,
  });
  const workspaceOf = buildHostWorkspaces(k, {
    hosts,
    targets: deps.m3.procs.targets,
    secrets: deps.secrets.store,
  });

  /** The run gives its place to another one until its host is back (L06 row 31). */
  function holdRun(runId: string): void {
    if (statusOf.get(runId) !== 'running') return;
    engine.transitions.apply(runId, 'condition', 'system', { holdReason: 'offline' });
    runner.heldByHost(runId);
  }

  const reach: HostRuns['reach'] = async ({ id, hostId }, signal) => {
    const source = drivers.of(hostId);
    for (;;) {
      if (!servesWork(rows.find(hostId))) throw new KodaError('host.not_found');
      if (
        await links.need(hostId, signal).then(
          () => true,
          () => false,
        )
      )
        return source.driver(signal);
      if (signal.aborted) throw new KodaError('rpc.cancelled');
      holdRun(id);
      await source.whenUp(signal);
      if ((await runner.driver.untilRunning(id, signal)) !== 'running')
        throw new KodaError('rpc.cancelled');
    }
  };

  /** Runs that already asked for their host. One that a person disconnected stays that way. */
  const asked = new Set<string>();
  const ready = (hostId: string) =>
    links.status(hostId).state === 'online' && !!rows.find(hostId)?.capabilities?.folders;

  /** The first time, Koda also has to learn where the folders of the host are. */
  async function meet(hostId: string): Promise<void> {
    if (rows.find(hostId)?.capabilities?.folders) await links.need(hostId);
    else await hosts.probe(hostId);
  }

  function ask(runId: string, hostId: string): void {
    if (asked.has(runId) || !servesWork(rows.find(hostId))) return;
    asked.add(runId);
    // The scheduler reads this inside its transaction, and a new state of a link is written.
    k.clock.setTimer(0, () => {
      // The host says what is wrong, and the run waits.
      meet(hostId).then(poke, () => undefined);
    });
  }

  const held = new Map<string, () => void>();
  let looking: (() => void) | undefined;
  let stopped = false;
  const poke = () => {
    if (!stopped) engine.scheduler.poke();
  };
  /** While runs work on a host, its link comes back on its own. */
  function look(): void {
    looking = undefined;
    if (stopped || !conn.open) return;
    const now = new Set(wanted.all() as string[]);
    for (const [id, release] of held) {
      if (now.has(id)) continue;
      held.delete(id);
      release();
    }
    for (const id of now) {
      if (held.has(id) || !servesWork(rows.find(id))) continue;
      const hold = links.hold(id);
      held.set(id, () => {
        hold.release();
      });
    }
    for (const id of asked) if (hostOf.get(id) === undefined || ended(id)) asked.delete(id);
  }
  const ended = (id: string) =>
    ['completed', 'failed', 'cancelled'].includes(statusOf.get(id) as string);

  const offs = [
    k.bus.on('feed.appended', () => {
      looking ??= k.clock.setTimer(0, look);
    }),
    links.onStatus((_id, now, before) => {
      if (now.state !== before.state && now.state === 'online') poke();
    }),
  ];
  k.bus.on('core.stopping', stop);
  function stop(): void {
    stopped = true;
    looking?.();
    for (const off of offs.splice(0)) off();
    for (const release of held.values()) release();
    held.clear();
  }

  /** The files of a rewind on a host (L06 §5.13). */
  function rewindFiles(hostId: string): RewindFiles {
    return workspaceRewindFiles({
      readBlob: blobReader(deps.storage),
      workspaceFor(path) {
        if (!posix.isAbsolute(path))
          throw new KodaError('guardrail.outside_scope', { detail: 'rewind path is not absolute' });
        const roots = [dirname(path)];
        return workspaceOf(hostId, {
          // The driver of the call has looked at the folders before the path is compared.
          guard: (real, access) => {
            const { denylist, caseInsensitive } = ground.machine(hostId);
            const now = { readRoots: roots, writeRoots: roots, denylist: denylist() };
            return rootsGuard({ ...now, caseInsensitive })(real, access);
          },
          principal: null,
          driver: async (signal) => {
            const driver = await drivers.of(hostId).driver(signal);
            await ground.look(hostId, driver);
            return driver;
          },
        });
      },
    });
  }

  return {
    /** What an agent that works there is told about its computer (L07 §5.1 row 4). */
    about(hostId: string) {
      const row = rows.find(hostId);
      // Commands run in bash where the host has one.
      return {
        os: row?.capabilities?.os ?? 'unknown',
        shell: 'bash or sh',
        hostAlias: row?.name ?? 'unknown',
      };
    },
    clock: k.clock,
    ground,
    workspaceOf,
    reach,
    holdRun,
    rewindFiles,
    /** Whether the host of a run is away. It is asked for once, for each run. */
    away(runId: string): boolean {
      const hostId = hostOf.get(runId) as string | null | undefined;
      if (!hostId || ready(hostId)) return false;
      ask(runId, hostId);
      return true;
    },
    /** Runs that the last Core left want their hosts back. */
    start: look,
    stop,
  };
}
export type HostRunsService = ReturnType<typeof buildHostRuns>;
