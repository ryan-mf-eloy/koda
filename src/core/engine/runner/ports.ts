/**
 * Ports of the run driver (`engine/runner`, L06 §5 with L05's native runtime; package N). It is a
 * subdirectory of `engine` with its own surface, imported only by `core/api/compose`.
 */

// ---------------------------------------------------------------------------------------------
// Offered

export interface RunDriver {
  /** Drives a dispatched run until it leaves `running` (scheduler calls it). */
  start(runId: string): Promise<void>;
}
