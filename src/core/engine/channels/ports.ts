import type { MessageBlockEntity } from '@koda/contracts/entities/message-blocks';
import type { RunState } from '@koda/contracts/entities/session';
import type { WorkerState } from '@koda/contracts/entities/workers';
import type { KodaErrorCode } from '@koda/contracts/errors';
import type { Principal } from '@koda/contracts/principal';
import type { SendInput } from '@koda/contracts/rpc/sessions';
import type { WriteTx } from '../../db';
import type { RunAgent } from '../runs/ports';
import type { RunRow } from '../runs/rows';

/** What channels and workers need from other modules (L19), and what the engine asks of them. */

/** `channels.*` settings (L19 §5.3, L26). */
export interface ChannelLimits {
  assignmentsPerRequest: number;
  activePerConversation: number;
  maxDepth: number;
  delegatesPerRun: number;
}
export const DEFAULT_CHANNEL_LIMITS: ChannelLimits = {
  assignmentsPerRequest: 8,
  activePerConversation: 2,
  maxDepth: 2,
  delegatesPerRun: 8,
};

/** Posts something into another conversation without starting a run (L18 §5.8). */
export interface Deliveries {
  post(
    tx: WriteTx,
    input: {
      conversationId: string;
      agentId: string;
      runId: string;
      taint: 'clean' | 'exposed' | 'tainted';
      content: { fromMessageId: string } | { blocks: readonly MessageBlockEntity[] };
    },
  ):
    | { status: 'posted'; messageId: string; sessionId: string }
    | { status: 'refused'; code: KodaErrorCode };
}

export interface ChannelsDeps {
  limits(): ChannelLimits;
  /** Delimits text that another agent wrote (L08 §5.5). */
  wrap(source: string, text: string): string;
  /** L04 §5.9: a run of the agent on `from` could reach `to` without a crossing. */
  isReachable?(from: string, to: string, agentId: string): boolean;
  /** The user-written prompt of the automation behind a run; null for an agent-written routine. */
  automationPrompt?(automationRunId: string): string | null;
  /** Text that must not leave the Core is taken out before a model or a card gets it. */
  redact?(text: string): string;
}

export type WorkerOrigin = 'channel_assign' | 'delegate' | 'mention';

export interface WorkerRow {
  run_id: string;
  worker_id: string;
  conversation_id: string;
  worker_conversation_id: string | null;
  session_id: string;
  request_id: string | null;
  parent_run_id: string | null;
  root_run_id: string;
  depth: number;
  origin: WorkerOrigin;
  agent_id: string | null;
  name: string;
  provider_id: string;
  model_id: string;
  instruction: string;
  state: WorkerState;
  summary: string | null;
  block_message_id: string | null;
  block_index: number | null;
  synthesize: number;
  detached: number;
  started_at: number | null;
  ended_at: number | null;
}

export interface RequestRow {
  id: string;
  conversation_id: string;
  mode: 'routed' | 'mentioned' | 'everyone';
  root_run_id: string | null;
  auto_assignments: number;
  transferred: number;
  state: 'open' | 'settled' | 'cancelled';
  followup_run_id: string | null;
  followup_round: number;
  created_at: number;
}

export interface Routed {
  agents: RunAgent[];
  mode: RequestRow['mode'] | null;
  /** Mentioned agents that are not members yet. */
  joining: string[];
}

/** The engine's calls into this module. Each one runs inside the caller's transaction. */
export interface ChannelHooks {
  /** Who answers a user message (§5.1). Refuses before anything is written. */
  route(tx: WriteTx, conversationId: string, input: SendInput): Routed;
  /** After the message was appended: the members it brings in. */
  join(tx: WriteTx, sessionId: string, routed: Routed, input: SendInput, by: Principal): void;
  /** After the runs were queued: the request and the direct answers. */
  accepted(tx: WriteTx, messageId: string, routed: Routed, runIds: readonly string[]): void;
  /** A run changed state. `row` is the run before the change. */
  moved(tx: WriteTx, row: RunRow, to: RunState): void;
  /** `runs.stop` is about to cancel the tree of this run. */
  stopping(tx: WriteTx, runId: string): void;
  /** Composer Stop: every run of the request in progress; false when there is none. */
  stopConversation(tx: WriteTx, conversationId: string, principal: Principal): boolean;
  /** `runs.retry` queued `to` in place of `from`. */
  retried(tx: WriteTx, from: string, to: string): void;
  /** The run called a tool that ends it (`channel_transfer`, `channel_result`). */
  endsRun(runId: string): boolean;
}
