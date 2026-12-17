import { publishEvent } from '../db';
import { KodaError } from '../kernel';

import type { Client } from './client';
export class Sync {
  private active = new Map<string, number>();
  private failed = new Map<string, string>();
  async poll<T>(c: Client, resource: string, run: () => Promise<T>): Promise<T> {
    const { repoId, accountId } = c.t;
    const { db, clock } = c.d;
    const id = 'forge:' + repoId;
    const start = clock.now();
    const prev = db.conn
      .prepare('select backoff_ms from forge_sync where repo_id=? and resource=? and account_id=?')
      .pluck()
      .get(repoId, resource, accountId);
    const active = this.active.get(id) ?? 0;
    this.active.set(id, active + 1);
    if (!active)
      db.write((tx) => {
        tx.conn
          .prepare(
            `insert into sync_jobs(id,kind,target_id,state,last_started_at) values(?,'forge',?,'running',?) on conflict(id) do update set state='running',last_started_at=excluded.last_started_at`,
          )
          .run(id, repoId, start);
        publishEvent(c.d, tx, 'sync_job.changed', 'system', { id });
      });
    try {
      const result = await run();
      c.check();
      return result;
    } catch (e) {
      this.failed.set(id, e instanceof KodaError ? e.code : 'forge.unavailable');
      throw e;
    } finally {
      const count = (this.active.get(id) ?? 1) - 1;
      this.active.set(id, count);
      const now = clock.now(),
        until = c.pool.until(c.t);
      const error = this.failed.get(id) ?? c.stale ?? (until ? 'rpc.rate_limited' : null);
      const backoff =
        error && !until ? Math.min(900000, Math.max(30000, Number(prev ?? 0) * 2)) : 0;
      const interval = c.pool.low(c.t)
        ? 300000
        : resource === 'checks' || resource.startsWith('pipeline:')
          ? 10000
          : resource.startsWith('pull:')
            ? 30000
            : 60000;
      if (!count) this.failed.delete(id);
      db.write((tx) => {
        if (!tx.conn.prepare('select 1 from repos where id=?').get(repoId)) {
          tx.conn.prepare('delete from sync_jobs where id=?').run(id);
          return;
        }
        tx.conn
          .prepare(
            `insert or replace into forge_sync(repo_id,resource,account_id,next_poll_at,interval_ms,backoff_ms,last_error,rate_reset_at,last_status,rate_remaining) values(?,?,?,?,?,?,?,?,?,?)`,
          )
          .run(
            repoId,
            resource,
            accountId,
            until || now + (backoff || interval),
            interval,
            backoff,
            error,
            until || null,
            c.lastStatus,
            c.remaining,
          );
        if (count) return;
        tx.conn
          .prepare(
            `update sync_jobs set state=?,last_error=?,network_error=?,last_success_at=coalesce(?,last_success_at),next_due_at=(select min(next_poll_at) from forge_sync where repo_id=?) where id=?`,
          )
          .run(error ? 'failing' : 'idle', error, backoff ? 1 : 0, error ? null : now, repoId, id);
        publishEvent(c.d, tx, 'sync_job.changed', 'system', { id });
      });
    }
  }
}
