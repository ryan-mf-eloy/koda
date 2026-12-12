import type { Buffer } from 'node:buffer';
import type { Db, WriteTx } from '../../db';
import { KodaError, type CancelTimer, type Clock, type Logger } from '../../kernel';
import type { FaultPoints } from '../../kernel/faults';
import type { CoveredRows } from '../covered-rows';
import { anchorUnavailable, type AnchorStore } from './anchor';
import { rowMacKey, signRow } from './mac';
import { STATE_TABLE, copyVersions, readState, signState, stateHash, writeState } from './state';
import type { CoveredChangeInput, StateRow } from './types';

/**
 * The covered-write protocol (L03 §5.14 "Write protocol", storage-secrets #3). `prepare` takes
 * the in-process mutex, reads the epoch `E` and `row_versions`, computes the next state and its
 * hash `H′` from the changed keys alone and performs anchor step 1 (macOS: a bridge call of ≤ 2 s,
 * else `vault.locked` `anchor_unavailable`). Inside the owner's `db.write`, `sign` / `apply`
 * write the next `guardrail_state` (and, off macOS, the anchor) and fail `db.conflict` when the
 * stored epoch is no longer `E`. Step 3 runs after the commit; the mutex is released then, or 5 s
 * after a ticket that was never used.
 */

export const UNUSED_TICKET_MS = 5_000;

export interface ProtocolKeys {
  requireSigning(): void;
  activeKey(): { id: string; key: Buffer };
}

export interface ProtocolDeps {
  db: Db;
  clock: Clock;
  logger: Logger;
  faults: FaultPoints;
  registry: CoveredRows;
  keys: ProtocolKeys;
  anchor(): Promise<AnchorStore>;
}

export interface PrepareOptions {
  /** The load's rewrite after a reset case or a full failure: `row_versions` starts from `{}`. */
  replaceVersions?: boolean;
}

/** Opaque to owners: they pass it back to `rowMac` / `applyCovered`. */
export interface CoveredTicket {
  readonly epoch: number;
}

interface TicketState {
  epoch: number;
  next: Omit<StateRow, 'mac'>;
  nextHash: string;
  changes: Map<string, CoveredChangeInput['op']>;
  status: 'issued' | 'applied' | 'done';
  store: AnchorStore;
  release: () => void;
  cancel: CancelTimer;
}

const STATE_COLUMNS = ['kill_engaged', 'engaged_at', 'engaged_by', 'review_pending'] as const;

export function createProtocol(deps: ProtocolDeps) {
  const tickets = new WeakMap<CoveredTicket, TicketState>();
  let chain: Promise<void> = Promise.resolve();

  function acquire(): Promise<() => void> {
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    const ready = chain.then(() => release);
    chain = chain.then(() => held);
    let released = false;
    return ready.then(() => () => {
      if (released) return;
      released = true;
      release();
    });
  }

  function nextState(
    state: StateRow,
    changes: readonly CoveredChangeInput[],
    replaceVersions: boolean,
  ) {
    const versions = replaceVersions ? {} : copyVersions(state.row_versions);
    const next: Omit<StateRow, 'mac'> = {
      ...state,
      epoch: state.epoch + 1,
      row_versions: versions,
    };
    for (const change of changes) {
      if (change.table === STATE_TABLE) {
        for (const column of STATE_COLUMNS) {
          const value = change.values?.[column];
          if (value !== undefined) (next as Record<string, unknown>)[column] = value;
        }
        continue;
      }
      if (!deps.registry.get(change.table)) {
        throw new KodaError('core.internal', { detail: `not a covered table: ${change.table}` });
      }
      const rows = (versions[change.table] ??= {});
      if (change.op === 'delete') delete rows[change.key];
      else rows[change.key] = next.epoch;
    }
    const { mac: _mac, ...plain } = next as StateRow;
    return plain;
  }

  async function prepare(
    changes: readonly CoveredChangeInput[],
    options: PrepareOptions = {},
  ): Promise<CoveredTicket> {
    deps.keys.requireSigning();
    const release = await acquire();
    try {
      deps.keys.requireSigning(); // the vault may have locked while waiting
      const store = await deps.anchor();
      const state = readState(deps.db.conn);
      const next = nextState(state, changes, options.replaceVersions === true);
      const nextHash = stateHash(next);
      if (store.kind === 'bridge') {
        await store.writeAsync({
          v: 1,
          epoch: state.epoch,
          stateHash: stateHash(state),
          pending: { epoch: next.epoch, stateHash: nextHash },
        });
      }
      deps.faults.hit('rowMac.afterStep1');
      const ticket: CoveredTicket = { epoch: state.epoch };
      const ts: TicketState = {
        epoch: state.epoch,
        next,
        nextHash,
        changes: new Map(changes.map((c) => [`${c.table}\u0000${c.key}`, c.op])),
        status: 'issued',
        store,
        release,
        cancel: () => undefined,
      };
      ts.cancel = deps.clock.setTimer(UNUSED_TICKET_MS, () => {
        if (ts.status !== 'issued') return;
        ts.status = 'done';
        release();
      });
      tickets.set(ticket, ts);
      return ticket;
    } catch (error) {
      release();
      throw error;
    }
  }

  function finish(ts: TicketState, committed: boolean) {
    ts.status = 'done';
    if (!committed || ts.store.kind === 'meta') {
      if (committed) hitAfterStep2();
      ts.release();
      return;
    }
    hitAfterStep2();
    ts.store
      .writeAsync({ v: 1, epoch: ts.next.epoch, stateHash: ts.nextHash })
      .catch((error: unknown) => deps.logger.warn('anchor step 3 failed', { error }))
      .finally(ts.release);
  }

  function hitAfterStep2() {
    try {
      deps.faults.hit('rowMac.afterStep2');
    } catch (error) {
      deps.logger.warn('injected fault after step 2', { error });
    }
  }

  function stateOf(ticket: unknown): TicketState {
    const ts =
      typeof ticket === 'object' && ticket !== null
        ? tickets.get(ticket as CoveredTicket)
        : undefined;
    if (!ts) throw new KodaError('core.internal', { detail: 'not a covered-write ticket' });
    return ts;
  }

  /** Writes the next `guardrail_state` (and the off-macOS anchor) once per ticket. */
  function apply(tx: WriteTx, ticket: unknown): TicketState {
    const ts = stateOf(ticket);
    if (ts.status === 'applied') return ts;
    if (ts.status === 'done' || readState(tx.conn).epoch !== ts.epoch) {
      throw new KodaError('db.conflict', { detail: 'guardrail epoch moved' });
    }
    const active = deps.keys.activeKey();
    writeState(tx.conn, { ...ts.next, mac: signState(active.id, rowMacKey(active.key), ts.next) });
    if (ts.store.kind === 'meta') {
      ts.store.writeTx(tx.conn, { v: 1, epoch: ts.next.epoch, stateHash: ts.nextHash }, active);
    }
    ts.status = 'applied';
    ts.cancel();
    let committed = false;
    tx.afterCommit(() => (committed = true));
    deps.db.whenIdle(() => finish(ts, committed));
    return ts;
  }

  /** Signs one changed row at version `E+1` inside the owner's transaction. */
  function rowMac(table: string, key: string, canonical: Buffer, tx: WriteTx, ticket: unknown) {
    const ts = stateOf(ticket);
    const op = ts.changes.get(`${table}\u0000${key}`);
    if (op === undefined || op === 'delete') {
      throw new KodaError('core.internal', { detail: `row not announced: ${table}` });
    }
    apply(tx, ticket);
    const active = deps.keys.activeKey();
    return signRow(active.id, rowMacKey(active.key), table, key, ts.next.epoch, canonical);
  }

  return {
    prepare,
    rowMac,
    apply: (tx: WriteTx, ticket: unknown) => void apply(tx, ticket),
    anchorUnavailable,
  };
}

export type Protocol = ReturnType<typeof createProtocol>;
