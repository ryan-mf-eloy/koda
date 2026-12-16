import type { Db } from '../../db';
import type { EgressRequest } from '../../engine';

/**
 * Blocked hosts per run, each asked about once per run: P reports them while the command runs;
 * an expired approval can be retried on the next blocked connection (L09 §5.8.2).
 */
export function egressCollector(db: Db) {
  const pending = new Map<string, Map<string, EgressRequest>>();
  const requested = db.conn.prepare(
    `select 1 from approvals where run_id = ? and kind = 'egress' and target = ?
       and state in ('pending', 'answered') limit 1`,
  );
  return {
    add(runId: string, request: EgressRequest) {
      const hosts = pending.get(runId) ?? new Map<string, EgressRequest>();
      if (hosts.has(request.host) || requested.get(runId, request.host)) return;
      hosts.set(request.host, request);
      pending.set(runId, hosts);
    },
    next(runId: string) {
      return pending.get(runId)?.values().next().value;
    },
    asked(runId: string, host: string) {
      const hosts = pending.get(runId);
      hosts?.delete(host);
      if (!hosts?.size) pending.delete(runId);
    },
    end(runId: string) {
      pending.delete(runId);
    },
  };
}
