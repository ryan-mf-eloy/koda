import type { ContextUsageEntity } from '@koda/contracts/entities/context';

/**
 * Ports of the context module (L07, the M3 half of §1.4). Frozen at the M3 contract freeze as
 * names and the methods below; X adds methods but does not rename or remove what others consume.
 */

// ---------------------------------------------------------------------------------------------
// Offered

/** One assembled model call: the frozen sections and the history (L07 §5.1). */
export interface AssembledTurn {
  /** `turn.context` blob of the run (sections 1–11, byte-identical within a run). */
  turnContextBlobId: string;
  estimateTokens: number;
}

export interface ContextAssembler {
  assemble(runId: string, stepId: string): Promise<AssembledTurn>;
}

export interface TokenAccounting {
  estimate(text: string): number;
  /** Feeds reported usage back into `token_calibration` (L07 AC 6). */
  calibrate(modelSlug: string, estimated: number, reported: number): void;
  contextUsage(sessionId: string): ContextUsageEntity | null;
}
