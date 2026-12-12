import type { StatusSnapshotEntity, StatusWatchItem } from '@koda/contracts/entities/status';

/**
 * Ports of the status module (L22 §3.1). Frozen at the M3 contract freeze as the name and the
 * methods below; L adds methods but does not rename or remove what other packages consume.
 */

// ---------------------------------------------------------------------------------------------
// Offered

export interface StatusStream {
  snapshot(): StatusSnapshotEntity;
  /** Full item first, then patches; `unsubscribe` ends it. */
  subscribe(onItem: (item: StatusWatchItem) => void): { unsubscribe(): void };
}
