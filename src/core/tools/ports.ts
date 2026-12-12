import type { ToolCallState, ToolClass, ToolDefinitionView } from '@koda/contracts/entities/tool';
import type { WriteTx } from '../db';

/**
 * Ports of the tools module (L08). Frozen at the M3 contract freeze as names and the
 * cross-package methods below; T (registry, pipeline, files, shell) and U (web, ui, secret tools)
 * add methods but do not rename or remove what other packages consume.
 */

// ---------------------------------------------------------------------------------------------
// Offered

/** One model-requested call, after the provider's id is attached (L08 §5.3 step 1). */
export interface ToolCallRequest {
  runId: string;
  stepId: string;
  sessionId: string;
  agentId: string;
  toolName: string;
  providerCallId: string | null;
  args: unknown;
}

export interface ToolCallOutcome {
  status: ToolCallState;
  /** What goes back to the model (enveloped, truncated, redacted). */
  modelResult: string;
  errorCode: string | null;
}

/** T: the registry (L08 §2.1, §5.1). U registers its tools through it. */
export interface ToolRegistry {
  list(): readonly ToolDefinitionView[];
  /** The definitions a run's model sees (deferral and guardrail visibility applied). */
  definitionsFor(runId: string, visible: readonly ToolClass[]): readonly ToolDefinitionView[];
}

/** T: the pipeline of L08 §5.3 (validate, classify, decide, persist, execute, truncate, envelope). */
export interface ToolPipeline {
  run(call: ToolCallRequest, signal: AbortSignal): Promise<ToolCallOutcome>;
}

/** U: pending `ask_user` / `request_decision` requests (L08 §2.5). */
export interface AgentInputs {
  cancelForRun(runId: string, tx: WriteTx): number;
}
