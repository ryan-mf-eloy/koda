import { forgeSource } from './forge-source';
import { agentGitTools } from './agent-tools';
import { schedule } from './maintenance';
import { watchForgeDefault } from './retention';
import { KodaError } from '../../kernel';
import type { ProjectAccess, ProjectService, WorkingCopy } from '../ports';
import type { ProjectsDeps } from './ports';
import { catalog, grant } from './catalog';
import { checkpoints } from './checkpoints';
import { createBranch, creation } from './creation';
import { removal } from './removal';
import { registry } from './registry';
import { profiles } from './profiles';
import { transfer } from './start';
import { notes } from './notes';
import { panel } from './panel';
import { monitor } from './watch';
export type { ProjectsDeps } from './ports';

export function createProjects(d: ProjectsDeps) {
  const c = catalog(d);
  const stop = new AbortController();
  const watch = monitor(d, c, stop.signal);
  const stopDefaults = watchForgeDefault(d);
  const service: ProjectService = {
    ...registry(d, c, watch.forget),
    ...profiles(d),
    ...notes(d, c),
    ...creation(d, c),
    removeWorktree: removal(d, c, watch.forget),
    ...panel(d, c, watch),
  };
  let cancel: ReturnType<typeof schedule> | undefined;
  const local = d.db.conn.prepare<[], { id: string; path: string }>(
    "SELECT id,path FROM repos WHERE trust='trusted' AND host_id IS NULL ORDER BY id",
  );
  function sessionTarget(id: string) {
    const w = c.resolve(id);
    if (!c.trusted(c.row(w.repoId))) throw new KodaError('code.untrusted');
    return w;
  }
  const access: ProjectAccess & {
    scriptTarget(id: string): WorkingCopy;
    assertAccount(repoId: string, accountId: string): void;
    copyTarget(id: string): WorkingCopy;
    sessionTarget(id: string): WorkingCopy;
  } = {
    ...checkpoints(d, sessionTarget, c.index),
    assertAccount(repoId, accountId) {
      const row = c.row(repoId);
      if (!c.trusted(row) || row.host_id !== null) throw new KodaError('code.untrusted');
      if (transfer(d, row, 'fetch').accountId !== accountId)
        throw new KodaError('git.credential_host_mismatch');
    },
    copyTarget: (id) => c.resolve(id, 'copy'),
    resolve: (id) => c.resolve(id),
    primary: c.primary,
    scriptTarget: (id) => c.resolve(id, true),
    sessionTarget,
    async authorizeSession(id, signal) {
      const checkout = sessionTarget(id);
      const expected = grant(c.row(checkout.repoId));
      const review = await c.reviewed(checkout, signal);
      signal.throwIfAborted();
      const valid = () => {
        try {
          const current = sessionTarget(id);
          return (
            current.repoId === checkout.repoId &&
            current.root === checkout.root &&
            grant(c.row(current.repoId)) === expected
          );
        } catch {
          return false;
        }
      };
      if (!valid()) throw new KodaError('code.untrusted');
      return { ...checkout, valid, remoteHosts: review.remoteHosts ?? [] };
    },
    createBranch: (id, name, start) =>
      c.projects.run(id, () => createBranch(d, c, id, name, start)),
    async forkCheckpoint(id, ref, signal) {
      const { repoId } = sessionTarget(id);
      return (
        await service.createWorktree(
          { repoId, from: { checkpoint: ref } },
          { principal: 'system', clientId: 'engine', signal },
        )
      ).value;
    },
    withWriter(id, write) {
      return c.writers.run(id, () => {
        sessionTarget(id);
        return write();
      });
    },
  };
  return {
    access,
    gitTools: agentGitTools(d, c),
    forgeSource: forgeSource(d, c),
    /** The head of a worktree while a window shows it (L22 §5.2). */
    heads: { hold: watch.hold, head: watch.head, onChanged: watch.onHeadChanged },
    trustedProjects() {
      return local.all().filter(({ id }) => c.trusted(c.row(id)));
    },
    start() {
      if (!stop.signal.aborted) cancel ??= schedule(d, c, service, stop.signal);
    },
    service,
    async close() {
      stopDefaults();
      stop.abort();
      await cancel?.();
      await watch.close();
    },
  };
}
