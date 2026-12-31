import type Database from 'better-sqlite3';
import { KodaError, type Clock } from '../../kernel';
import type { SecretsHostBridge } from '../ports';
import type { CoveredRows } from '../covered-rows';
import { isAnchorUnavailable, resolveAnchorStore, type AnchorStore } from './anchor';
import { createCoveredSanitizer } from './sanitizer';
import { dataEpochOf } from './seal';
import { readState, stateHash } from './state';
import type { Anchor } from './types';

type ReadCurrent = <T>(fn: (conn: Database.Database) => T) => T | undefined;
type Reset = NonNullable<Anchor['pending']>;

// The import job must never retry a failed replacement without a new user confirmation.
const aborted = () =>
  new KodaError('vault.locked', {
    params: { reason: 'anchor_unavailable' },
    retryable: false,
  });

/** A previous commit may still be waiting for step 3. Preserve the slot the live DB relies on. */
export function activeSlot(anchor: Anchor, readCurrent: ReadCurrent): Anchor {
  const pending = anchor.pending;
  if (!pending) return anchor;
  const active = readCurrent(
    (conn) =>
      (pending.reset === undefined || pending.reset === dataEpochOf(conn)) &&
      pending.stateHash === stateHash(readState(conn)),
  );
  return active ? { v: 1, ...pending } : anchor;
}

/**
 * A reservation is scoped to one staged copy. The database transaction computes the digest.
 * Only after it commits may the bridge write the pending slot, with the current slot intact.
 */
export function replacementSeal(deps: {
  registry: CoveredRows;
  now(): number;
  store?: AnchorStore;
  readCurrent: ReadCurrent;
  finish(committed: boolean): void;
}) {
  let reset: Reset | undefined;
  const store = deps.store;
  const externalAnchor = (hash: string, dataEpoch: string) => {
    reset = { epoch: 0, stateHash: hash, reset: dataEpoch };
  };
  return {
    ...createCoveredSanitizer({
      registry: deps.registry,
      now: deps.now,
      ...(store?.kind === 'bridge' ? { externalAnchor } : {}),
    }),
    async stageAnchor(): Promise<void> {
      if (!reset || !store) return;
      const read = await store.read();
      if (read.status === 'unreadable') throw aborted();
      const prior: Anchor =
        read.status === 'ok'
          ? activeSlot(read.anchor, deps.readCurrent)
          : { v: 1, epoch: 0, stateHash: reset.stateHash };
      try {
        await store.writeAsync({ ...prior, pending: reset });
      } catch (error) {
        if (isAnchorUnavailable(error)) throw aborted();
        throw error;
      }
    },
    finish: deps.finish,
  };
}

/** The failed-start dialog runs before the vault opens, under the exclusive directory lock. */
export async function prepareBootSeal(deps: {
  registry: CoveredRows;
  readCurrent: ReadCurrent;
  platform: string;
  bridge: SecretsHostBridge;
  instanceId: string;
  clock: Clock;
}) {
  const store = await resolveAnchorStore({
    platform: deps.platform,
    bridge: deps.bridge,
    clock: deps.clock,
    instanceId: () => deps.instanceId,
    meta: undefined,
  });
  return replacementSeal({
    registry: deps.registry,
    now: () => deps.clock.now(),
    ...(store ? { store } : {}),
    readCurrent: deps.readCurrent,
    finish: () => undefined,
  });
}
