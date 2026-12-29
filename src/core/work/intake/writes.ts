import type { WriteTx } from '../../db';
import type { EventIntakeDeps, EventResource } from './ports';
import type { Conn, VendorWriteRow } from './rows';

/** What runs wrote to a vendor, so its echo starts no loop (L18 §5.12, §5.7.3 steps 2 and 5). */

const MINUTE = 60_000;
/** Vendor clocks may be behind this computer's. */
const CLOCK_ALLOWANCE = MINUTE;
const AFTER_RUN = 2 * MINUTE;

type Account = Pick<EventResource, 'source' | 'accountId'>;

export interface Cause {
  runId: string;
  automationId: string | null;
  /** Of the event: one more than the run's. */
  chainDepth: number;
}

/** One integration tool call of a run that can create an item. */
export interface VendorCall extends Account {
  stepId: string;
  runId: string;
  timeoutMs: number;
}

export function createVendorWrites(
  deps: Pick<EventIntakeDeps, 'db' | 'clock' | 'runs' | 'accounts'>,
) {
  const { db, clock } = deps;
  interface Open extends VendorCall {
    startedAt: number;
    /** Undefined until the vendor answered. */
    vendorItemId?: string | null;
    cancel(): void;
  }
  const open = new Map<string, Open>();
  const listeners = new Set<() => void>();
  const byId = db.conn.prepare<[string, string, string], VendorWriteRow>(
    `select * from vendor_writes where source = ? and account_id = ? and vendor_id = ?`,
  );
  const byActor = db.conn.prepare<[string, string, string, number], VendorWriteRow>(
    `select * from vendor_writes
      where source = ? and account_id = ? and actor_id = ? and at <= ? order by at desc`,
  );

  function settle(stepId: string): void {
    const call = open.get(stepId);
    if (!call) return;
    call.cancel();
    open.delete(stepId);
    for (const listener of listeners) listener();
  }

  function insert(conn: Conn, call: Open, vendorId: string, actorId: string | null): void {
    const run = deps.runs.get(call.runId);
    conn
      .prepare(
        `insert into vendor_writes
           (source, account_id, vendor_id, run_id, automation_id, chain_depth, at, actor_id)
         values (?, ?, ?, ?, ?, ?, ?, ?) on conflict do nothing`,
      )
      .run(
        call.source,
        call.accountId,
        vendorId,
        call.runId,
        run?.automationId ?? null,
        run?.chainDepth ?? 0,
        actorId === null ? clock.now() : call.startedAt - CLOCK_ALLOWANCE,
        actorId,
      );
  }

  /** The vendor named no item, so the echo is known by who wrote it and when. */
  function insertActor(conn: Conn, call: Open): void {
    const actorId = deps.accounts.actorOf(call.accountId);
    if (actorId !== null) insert(conn, call, `actor:${call.runId}`, actorId);
  }

  const causeOf = (row: VendorWriteRow): Cause => ({
    runId: row.run_id,
    automationId: row.automation_id,
    chainDepth: row.chain_depth + 1,
  });

  return {
    /** Before the request leaves: its echo can arrive before its answer does. */
    started(call: VendorCall): void {
      settle(call.stepId);
      open.set(call.stepId, {
        ...call,
        startedAt: clock.now(),
        cancel: clock.setTimer(call.timeoutMs, () => settle(call.stepId)),
      });
    },
    /** The vendor made something. Null when its answer does not say what. */
    created(stepId: string, vendorItemId: string | null): void {
      const call = open.get(stepId);
      if (call) call.vendorItemId = vendorItemId;
    },
    /** In the transaction that keeps the tool result. Nothing for a call that wrote nothing. */
    record(tx: WriteTx, stepId: string): void {
      const call = open.get(stepId);
      if (!call) return;
      if (typeof call.vendorItemId === 'string') insert(tx.conn, call, call.vendorItemId, null);
      else if (call.vendorItemId === null) insertActor(tx.conn, call);
      tx.afterCommit(() => settle(stepId));
    },
    /**
     * The answer was lost or an error. The vendor may have done it all the same, so an answer that
     * says nothing (`unknown`) leaves the same trace as one without an id.
     */
    failed(stepId: string, unknown: boolean): void {
      const call = open.get(stepId);
      if (call && unknown) db.write((tx) => insertActor(tx.conn, call));
      settle(stepId);
    },
    /** Whether a run of an automation is writing there right now. */
    pending({ source, accountId }: Account): boolean {
      return [...open.values()].some(
        (call) =>
          call.source === source &&
          call.accountId === accountId &&
          typeof deps.runs.get(call.runId)?.automationId === 'string',
      );
    },
    onSettled(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    causeOf(
      { source, accountId }: Account,
      item: { id: string; actorId: string | null; occurredAt: number; runId?: string },
    ): Cause | null {
      const named = byId.get(source, accountId, item.id);
      if (named) return causeOf(named);
      const run = item.runId === undefined ? undefined : deps.runs.get(item.runId);
      if (item.runId !== undefined && run)
        return {
          runId: item.runId,
          automationId: run.automationId,
          chainDepth: run.chainDepth + 1,
        };
      if (item.actorId === null) return null;
      for (const row of byActor.all(source, accountId, item.actorId, item.occurredAt)) {
        const endedAt = deps.runs.get(row.run_id)?.endedAt;
        if (endedAt === null || (endedAt !== undefined && item.occurredAt <= endedAt + AFTER_RUN))
          return causeOf(row);
      }
      return null;
    },
    stop(): void {
      for (const call of open.values()) call.cancel();
      open.clear();
      listeners.clear();
    },
  };
}

export type VendorWrites = ReturnType<typeof createVendorWrites>;
