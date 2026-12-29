import type { ProcessOwner } from '@koda/contracts/entities/session';

/** Ports of the process sampler (L22 §5.3). */

export interface ProcessSample {
  pid: number;
  parentPid: number;
  /** Resident memory. The working set on Windows. */
  bytes: number;
  /**
   * Processor time used since the process started, or the share of one core on Windows, where the
   * library only answers that. Null: the system did not say.
   */
  cpu: { ms: number } | { coreShare: number } | null;
  /** Of the executable, without a path and never with an argument. */
  name: string;
}

export interface ProcessProbe {
  /**
   * One pass over the process table: `root` with its descendants, at most 2,000. A `KodaError` when
   * the table could not be read in time.
   */
  descendants(root: number, signal: AbortSignal): Promise<readonly ProcessSample[]>;
}

/** The children that Koda started and that still run (L06 §2.6). */
export interface ProcessOwners {
  running(): readonly { pid: number; owner: ProcessOwner }[];
}
