import type {
  InterruptReason,
  RuntimeCapabilities,
  RuntimeEvent,
  RuntimeKind,
} from '@koda/contracts/entities/runtime';

/**
 * Ports of the runtimes module (L05; Q1: frozen at M3, only `native` is built before M6). N adds
 * methods but does not rename or remove what other packages consume.
 */

// ---------------------------------------------------------------------------------------------
// Offered

export interface RuntimeTurn {
  runId: string;
  stepId: string;
  signal: AbortSignal;
}

export interface Runtime {
  kind: RuntimeKind;
  capabilities(): RuntimeCapabilities;
  /** Streams the runtime's events for one model step. */
  turn(input: RuntimeTurn): AsyncIterable<RuntimeEvent>;
  interrupt(runId: string, reason: InterruptReason): void;
}

export interface RuntimeRegistry {
  get(kind: RuntimeKind): Runtime | undefined;
}
