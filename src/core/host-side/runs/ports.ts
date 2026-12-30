import type { Approval } from '@koda/contracts/entities/approval';
import type { LinkFile } from '@koda/contracts/link/shared';
import type { BundleModel, RunBundleV1 } from '@koda/contracts/link/run-bundle';
import type { Db, WriteTx } from '../../db';
import type { EngineRuns } from '../../engine';
import type { Clock, Logger } from '../../kernel';
import type { HeldSecrets } from '../../secrets';
import type { Blobs } from '../../storage';
import type { OutgoingUsage } from '../../usage';

/** What the runs of a desktop need from the rest of the Core of a host (L24b §5.15, §5.24). */

export type HostEngine = Pick<EngineRuns, 'given' | 'service' | 'log'>;

/** Turns what the desktop decided into rows that the modules of a Core read. */
export interface RunSnapshot {
  /** Which of these models answer from this computer. */
  reach(models: readonly BundleModel[]): Promise<ReadonlySet<string>>;
  /**
   * Makes the folders ready and reads the texts. What it returns writes agent, conversation,
   * models, prices, rules, skills and memories in the transaction of the start.
   */
  prepare(bundle: RunBundleV1, chain: readonly BundleModel[]): Promise<(tx: WriteTx) => void>;
}

export interface HostRunsDeps {
  db: Db;
  clock: Clock;
  logger: Logger;
  engine: HostEngine;
  snapshot: RunSnapshot;
  blobs: Pick<Blobs, 'info' | 'put' | 'removeRef' | 'pathOf'>;
  filesOf(messageId: string): readonly LinkFile[];
  credentials: Pick<HeldSecrets, 'lend' | 'drop'>;
  changeSeq(): number;
  usage: OutgoingUsage;
  /** A run that waits for its budget looks again (L24b §5.17). */
  budgetRaised(rootRunId: string): void;
  /** Package C2 fills it. */
  approvals?(): Approval[];
}
