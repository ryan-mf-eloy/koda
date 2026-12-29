import type { Db } from '../../db';
import type { HostWork } from '../../hosts';

const LOCAL = 'hst_local';

/**
 * What works on a host now, and the folders of projects there, the main checkout too (L24b §5.23).
 * This computer is the host of every row without one.
 */
export function hostWorkOf(conn: Db['conn']): HostWork {
  const runs = conn
    .prepare<[string]>(
      `select count(*) from runs where ifnull(host_id, '${LOCAL}') = ?
          and status in ('running', 'waiting_approval', 'waiting_input', 'paused')`,
    )
    .pluck();
  const worktrees = conn
    .prepare<[string]>(
      `select count(*) from worktrees w join repos r on r.id = w.repo_id
        where ifnull(r.host_id, '${LOCAL}') = ?`,
    )
    .pluck();
  return {
    of: (hostId) => ({
      runs: runs.get(hostId) as number,
      worktrees: worktrees.get(hostId) as number,
    }),
  };
}
