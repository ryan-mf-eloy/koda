import type { HoldReason } from '@koda/contracts/entities/session';
import type { EngineRuns } from '../../engine';
import type { Providers } from '../../providers';
import type { Storage } from '../../storage';
import type { M3Area } from './m3';
import type { Late } from './late';
import type { Kernel } from './types';

/**
 * The hold conditions of L06 §4.2 that other modules own, wired onto S (adv-m3 engine #5):
 *
 * - the `HoldProbe` the scheduler reads at dispatch and on every pass: L02's disk state
 *   `critical` → `storage`; a missing, rejected or locked credential without an authorised
 *   replacement → `credentials` (a local server's credential has no secret and needs no vault); a run held `offline` stays so for 60 s after it was held,
 *   then the next pass lets it try again (§4.2 "a probe succeeds (every 60 s)": the retry is the
 *   probe);
 * - row 29: after every committed `budget.changed` (a limit raised, a budget disabled, the period
 *   rollover), each `held(budget)` run whose agent-day and workspace-month budgets no longer hold
 *   it returns to `queued` in place;
 * - row 27's `hold_until` when the provider sent no reset hint: L04 `limitResetAt` of the run's
 *   last chat credential, or its connection's default before the first call.
 */

/** §4.2: how long an `offline` hold waits before the run tries again. */
export const OFFLINE_RETRY_MS = 60_000;

export interface RunHolds {
  usageReset: { resetAt(runId: string): number | null };
  close(): void;
}

export function wireRunHolds(
  k: Pick<Kernel, 'db' | 'clock' | 'logger'>,
  deps: {
    m3: M3Area;
    engineRuns: EngineRuns;
    storage: Pick<Storage, 'diskGuard'>;
    providers: Late<Providers>;
    credentialReady(runId: string): boolean;
  },
): RunHolds {
  const held = k.db.conn.prepare('select status, hold_reason, held_since from runs where id = ?');
  const charged = k.db.conn
    .prepare(
      "select credential_id from usage_events where run_id = ? and purpose = 'chat' order by rowid desc limit 1",
    )
    .pluck();
  const connectionOf = k.db.conn
    .prepare('select provider_connection_id from runs where id = ?')
    .pluck();
  const credentialOf = (connectionId: string): string | null => {
    if (!deps.providers.isSet()) return null;
    return deps.providers.get().directory.connection(connectionId)?.defaultCredentialId ?? null;
  };

  deps.engineRuns.attachHolds({
    blocking(run): HoldReason | null {
      if (deps.storage.diskGuard.state() === 'critical') return 'storage';
      if (!deps.credentialReady(run.id)) return 'credentials';
      const row = held.get(run.id) as
        { status: string; hold_reason: string | null; held_since: number | null } | undefined;
      if (
        row?.status === 'held' &&
        row.hold_reason === 'offline' &&
        row.held_since !== null &&
        k.clock.now() - row.held_since < OFFLINE_RETRY_MS
      ) {
        return 'offline';
      }
      return null;
    },
  });

  const heldOnBudget = k.db.conn.prepare(
    `select id, agent_id, model_id, root_run_id from runs
      where status = 'held' and hold_reason = 'budget'`,
  );
  const offBudget = deps.m3.safety.budgets.onChanged(() => {
    const rows = heldOnBudget.all() as {
      id: string;
      agent_id: string;
      model_id: string;
      root_run_id: string | null;
    }[];
    if (rows.length === 0 || !k.db.conn.open) return;
    k.db.write((tx) => {
      for (const row of rows) {
        // Spend alone (no call projected): a budget still exceeded keeps the run held.
        const verdict = deps.m3.safety.budgets.evaluate({
          rootRunId: row.root_run_id ?? row.id,
          agentId: row.agent_id,
          modelId: row.model_id,
          inputTokens: 0,
          maxOutputTokens: 0,
        });
        if (verdict.kind === 'hold') continue;
        deps.engineRuns.transitions.apply(row.id, 'budget_clear', 'system', {}, tx);
      }
    });
  });

  return {
    usageReset: {
      resetAt(runId) {
        const connectionId = connectionOf.get(runId) as string | undefined;
        const billed = charged.get(runId) as string | null | undefined;
        const credential =
          billed ?? (connectionId === undefined ? null : credentialOf(connectionId));
        if (credential === null || !deps.providers.isSet()) return null;
        return deps.providers.get().selection.limitResetAt(credential);
      },
    },
    close() {
      offBudget();
      deps.engineRuns.attachHolds(undefined);
    },
  };
}
