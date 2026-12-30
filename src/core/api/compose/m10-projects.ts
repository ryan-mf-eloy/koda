import { posix } from 'node:path';
import type { ProjectPlace } from '../../code';
import type { HostDriver } from '../../hosts';
import { KodaError, quoted } from '../../kernel';
import { isWithin, rootsGuard, type ScopeGuard } from '../../workspace';
import type { CoveredSigning } from './covered';
import { hostGit } from './m10-project-git';
import { hostProjectTrust } from './m10-project-trust';
import type { HostRunsService } from './m10-host-runs';
import { servesWork } from './m10-host-use';
import type { HostLinks } from './m10-hosts';
import type { AccountDeps, Projects } from './m6-workspace';
import type { Kernel } from './types';

/** The projects of SSH hosts: where they are, what may be read there and who trusts them (L20 §5.1). */

const SCRIPT_MS = 20_000;
/** How long a person waits for the answer of a change whose reply was lost. */
const BACK_MS = 30_000;

export interface HostProjectsDeps {
  hosts: Pick<HostLinks, 'rows' | 'links' | 'drivers'>;
  work: Pick<HostRunsService, 'meet' | 'ground' | 'workspaceOf'>;
  signing: CoveredSigning;
  accounts: AccountDeps;
  projects(): Projects;
}

export function hostProjects(k: Kernel, deps: HostProjectsDeps) {
  const { rows, links, drivers } = deps.hosts;
  const { ground, meet, workspaceOf } = deps.work;
  const { conn } = k.db;
  const checkouts = conn.prepare<[string], { id: string; path: string; state: string }>(
    `select w.id, w.path, w.state from worktrees w join repos r on r.id = w.repo_id
      where r.host_id = ? and w.state in ('ready', 'copying')`,
  );
  const places = new Map<string, ProjectPlace>();

  function placeOf(hostId: string): ProjectPlace {
    function row() {
      const found = rows.find(hostId);
      if (!found || !servesWork(found)) throw new KodaError('host.not_found');
      return found;
    }
    const homeOf = () => {
      const home = row().capabilities?.folders?.home;
      if (!home) throw new KodaError('host.offline');
      return home;
    };
    const known = () => !!row().capabilities?.folders;

    /** Each use has a driver that knows what the denied folders of the host lead to now. */
    async function driver(signal?: AbortSignal): Promise<HostDriver> {
      if (!known()) await meet(hostId);
      signal?.throwIfAborted();
      const found = await drivers.of(hostId).driver(signal);
      await ground.look(hostId, found);
      return found;
    }
    const denylist = () => ground.machine(hostId).denylist();
    const scopeOf = (root: string): ScopeGuard => {
      const { caseInsensitive } = ground.machine(hostId);
      return rootsGuard({
        readRoots: [],
        writeRoots: [root],
        denylist: denylist(),
        caseInsensitive,
      });
    };
    const guard: ScopeGuard = (path, access) => {
      for (const { id, path: root, state } of checkouts.all(hostId)) {
        if (!isWithin(path, root, ground.machine(hostId).caseInsensitive)) continue;
        const projects = deps.projects();
        const checkout = state === 'copying' ? projects.copyTarget(id) : projects.resolve(id);
        if (checkout.hostId !== hostId || checkout.root !== root)
          throw new KodaError('code.path_denied');
        return scopeOf(root)(path, access);
      }
      return 'outside_scope';
    };
    const own = { principal: null, driver, bare: true } as const;
    let workspace: ProjectPlace['workspace'] | undefined;
    let git: ProjectPlace['git'] | undefined;
    const workspaceNow = () => (workspace ??= workspaceOf(hostId, { ...own, guard }));
    const allowed = (path: string) =>
      posix.isAbsolute(path) &&
      posix.normalize(path) === path &&
      known() &&
      rootsGuard({
        readRoots: [path],
        writeRoots: [],
        denylist: denylist(),
        caseInsensitive: ground.machine(hostId).caseInsensitive,
      })(path, 'read') === 'ok';

    return {
      hostId,
      get workspace() {
        return workspaceNow();
      },
      get git() {
        return (git ??= hostGit(k, {
          hostId,
          workspace: workspaceNow(),
          room: (value) => workspaceOf(hostId, { ...own, guard, room: value }),
          denylist,
          driver,
          forwards: () => row().agent_forwarding,
          ...{ accounts: deps.accounts, projects: deps.projects },
        }));
      },
      trust: hostProjectTrust(k, { signing: deps.signing, hostId, driver, allowed }),
      allowed,
      get worktreePath() {
        return posix.join(homeOf(), 'Koda', 'worktrees');
      },
      get projectsPath() {
        return row().default_dir ?? posix.join(homeOf(), 'koda');
      },
      expand: (path) => (path === '~' || path.startsWith('~/') ? homeOf() + path.slice(1) : path),
      up: () => links.status(hostId).state === 'online' && known(),
      async ready(signal) {
        row();
        await driver(signal);
      },
      async back(signal) {
        // Without this, a host that nobody else wants would not be connected again.
        const held = links.hold(hostId);
        const over = new AbortController();
        const cancel = k.clock.setTimer(BACK_MS, () => over.abort());
        const both = AbortSignal.any([over.signal, ...(signal ? [signal] : [])]);
        try {
          if (links.status(hostId).state === 'idle')
            void links.need(hostId, both).catch(() => undefined);
          await drivers.of(hostId).whenUp(both);
        } catch (error) {
          signal?.throwIfAborted();
          throw over.signal.aborted ? new KodaError('host.offline') : error;
        } finally {
          cancel();
          held.release();
        }
      },
      async createParent(path, recheck) {
        const files = workspaceOf(hostId, {
          ...own,
          guard(real, access) {
            recheck();
            // Only what leads to the new folder may be made.
            if (access !== 'write' || !isWithin(path, real)) return 'outside_scope';
            return scopeOf(real)(real, access);
          },
        });
        recheck();
        await files.mkdir(path);
        recheck();
      },
      async privateFolder(task) {
        const signal = AbortSignal.timeout(SCRIPT_MS);
        const { files, script, scratch } = await driver();
        const dir = posix.join(scratch, `idx-${k.ids.ulid()}`);
        await files.mkdir(dir, 0o700);
        try {
          return await task(dir, async (from, to) => {
            const { code } = await script(`cp -p -- ${quoted(from)} ${quoted(to)}\n`, {
              timeoutMs: SCRIPT_MS,
              signal,
            });
            if (code !== 0) throw new KodaError('host.path_denied');
          });
        } finally {
          // Without the link it goes away with the other old files of this desktop.
          await script(`rm -rf -- ${quoted(dir)}\n`, {
            timeoutMs: SCRIPT_MS,
            signal: AbortSignal.timeout(SCRIPT_MS),
          }).catch(() => undefined);
        }
      },
    };
  }

  return (hostId: string): ProjectPlace => {
    const known = places.get(hostId);
    if (known) return known;
    const place = placeOf(hostId);
    places.set(hostId, place);
    return place;
  };
}
