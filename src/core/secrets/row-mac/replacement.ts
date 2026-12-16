import type Database from 'better-sqlite3';
import { KodaError } from '../../kernel';
import type { CoveredRows } from '../covered-rows';
import { isAnchorUnavailable, type AnchorStore } from './anchor';
import { createCoveredSanitizer } from './sanitizer';
import { dataEpochOf } from './seal';
import { readState, stateHash } from './state';
import type { Anchor } from './types';

type Reset = NonNullable<Anchor['pending']>;

// The import job must never retry a failed replacement without a new user confirmation.
const aborted = () =>
  new KodaError('vault.locked', {
    params: { reason: 'anchor_unavailable' },
    retryable: false,
  });

/** A previous commit may still be waiting for step 3. Preserve the slot the live DB relies on. */
function activeSlot(anchor: Anchor, current?: Database.Database): Anchor {
  const pending = anchor.pending;
  if (!current || !pending) return anchor;
  if (pending.reset !== undefined && pending.reset !== dataEpochOf(current)) return anchor;
  if (pending.stateHash !== stateHash(readState(current))) return anchor;
  return { v: 1, ...pending };
}

/**
 * A reservation is scoped to one staged copy. The database transaction computes the digest.
 * Only after it commits may the bridge write the pending slot, with the current slot intact.
 */
export function replacementSeal(deps: {
  registry: CoveredRows;
  now(): number;
  store?: AnchorStore;
  current?: Database.Database;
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
          ? activeSlot(read.anchor, deps.current)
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
