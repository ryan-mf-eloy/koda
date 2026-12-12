import type { EffortLevel } from '@koda/contracts/entities/common';
import { isId } from '@koda/contracts/ids';
import type { UsageCounts } from '@koda/contracts/entities/usage';
import { KodaError, isKodaError } from '../../kernel';
import type { AssembledTurn } from '../../context';
import type { ToolCallRequest } from '../../tools';
import type { EngineCtx } from '../runs/context';
import type { MessageWriter } from '../runs/ports';
import type { RunnerPorts } from './ports';
import { finishModelStep, openModelStep } from './step-rows';

/**
 * One model step of a run (L06 §5 with L05 §5.2): assemble (L07 §5.1), open the `steps` row with
 * `step.started` (and the run's first `turn.context`, L07 §5.1.1 item 1) in one transaction, stream
 * the call through the native runtime into the run's agent message, close the step with its
 * ledger row, and hand the reported usage to L07. A transient provider failure before any text
 * is retried (L04 §5.10): at most 3 attempts, 1 s then 2 s apart on the Core clock, each its own
 * ledger row (attempt in the key).
 */

export interface RunFacts {
  runId: string;
  rootRunId: string;
  parentRunId: string | null;
  sessionId: string;
  conversationId: string;
  agentId: string;
  modelId: string;
  effort: EffortLevel;
  unattended: boolean;
  maxOutputTokens: number | null;
}

export type StepOutcome =
  | { kind: 'calls'; calls: ToolCallRequest[] }
  | { kind: 'final' }
  /** The stream was cut: a steer (the run goes on) or an abort (stop, kill, quit). */
  | { kind: 'cut' }
  /** The budget gate stopped the call before it was made (held, or answered on an approval). */
  | { kind: 'gated' }
  /**
   * The call failed (after its retries): the step is closed `failed` with its ledger row; the run
   * fails (row 26) or is held (rows 27, 31). `resetAt`: when the provider said its window resets.
   */
  | { kind: 'failed'; error: KodaError; resetAt: number | null };

/** L07 §5.4 default output reserve when the agent sets none. */
const DEFAULT_MAX_OUTPUT = 16_000;

export interface StepControl {
  signal: AbortSignal;
  /**
   * A's budgets for the call about to be made (L09 §5.13): `false` = do not call now; `true` = go;
   * a number = go with the output cap lowered to it (the output clamp, AC 44).
   */
  gate(estimate: { inputTokens: number; maxOutputTokens: number }): Promise<boolean | number>;
}

const ATTEMPTS = 3;
const BACKOFF_MS = [1_000, 2_000];

export interface StepDeps {
  ctx: EngineCtx;
  writer: MessageWriter;
  ports: RunnerPorts;
}

function slugOf(modelId: string): string {
  const i = modelId.indexOf(':');
  return i < 0 ? modelId : modelId.slice(i + 1);
}

function sleep(ctx: EngineCtx, ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const cancel = ctx.clock.setTimer(ms, done);
    function done() {
      cancel();
      signal.removeEventListener('abort', done);
      resolve();
    }
    signal.addEventListener('abort', done);
  });
}

interface Progress {
  streamed: boolean;
  /** The ledger row of the call, also when it failed or was cut (L21 AC 8). */
  usageEventId: string | null;
  resetAt: number | null;
}

/** How a finished call ended other than normally (L05 §5.2 stop reasons; adv-m3 engine #8). */
function abnormalEnd(stopReason: string | null, calls: number): KodaError | undefined {
  if (stopReason === 'error') {
    return new KodaError('provider.bad_response', {
      detail: 'the model stream ended with an error',
    });
  }
  if (stopReason === 'refusal') return new KodaError('provider.content_filtered');
  // `length` (output cap) with no complete tool call: the answer is cut, never a silent success.
  if (stopReason === 'max-steps' && calls === 0) {
    return new KodaError('limit.reached', { params: { limit: 'max_output_tokens' } });
  }
  return undefined;
}

async function stream(
  d: StepDeps,
  run: RunFacts,
  input: { stepId: string; messageId: string; assembled: AssembledTurn; attempt: number },
  signal: AbortSignal,
  progress: Progress,
) {
  const calls: ToolCallRequest[] = [];
  let usageEventId: string | null = null;
  let usage: UsageCounts | null = null;
  let streamed = false;
  let interrupted = false;
  let stopReason: string | null = null;
  const slug = slugOf(run.modelId);
  for await (const event of d.ports.runtime.step({
    runId: run.runId,
    stepId: input.stepId,
    signal,
    model: {
      modelId: run.modelId,
      slug,
      effort: run.effort,
      maxOutputTokens: run.maxOutputTokens,
    },
    request: input.assembled.request,
    attribution: {
      ...(isId('agt', run.agentId) ? { agentId: run.agentId } : {}),
      conversationId: run.conversationId,
      sessionId: run.sessionId,
      runId: run.runId,
      stepId: input.stepId,
      rootRunId: run.rootRunId,
      ...(run.parentRunId === null ? {} : { parentRunId: run.parentRunId }),
    },
    idempotencyKey: `${run.runId}:${input.stepId}:${input.attempt}:${slug}:0`,
    purpose: 'chat',
  })) {
    switch (event.type) {
      case 'text.delta':
        streamed = true;
        progress.streamed = true;
        d.writer.delta(input.messageId, 'text', event.text);
        d.ports.context.streamed?.(input.stepId, event.text);
        break;
      case 'reasoning.delta':
        d.writer.delta(input.messageId, 'reasoning', event.text);
        d.ports.context.streamed?.(input.stepId, event.text);
        break;
      case 'tool.requested':
        calls.push({
          runId: run.runId,
          stepId: d.ctx.ids.next('stp'),
          sessionId: run.sessionId,
          agentId: run.agentId,
          toolName: event.tool,
          providerCallId: event.callId,
          args: event.input,
        });
        break;
      case 'usage.recorded':
        usageEventId = event.usageEventId;
        progress.usageEventId = event.usageEventId;
        usage = event.usage;
        break;
      case 'call.failed':
        usageEventId = event.usageEventId;
        progress.usageEventId = event.usageEventId;
        progress.resetAt = event.resetAt;
        break;
      case 'turn.completed':
        interrupted = event.stopReason === 'interrupted';
        stopReason = event.stopReason;
        break;
      default:
        break;
    }
  }
  const abnormal = interrupted ? undefined : abnormalEnd(stopReason, calls.length);
  if (abnormal) throw abnormal;
  return { calls, usageEventId, usage, streamed, interrupted };
}

/** Runs one model step; a provider failure closes the step `failed` and returns `failed`. */
export async function modelStep(
  d: StepDeps,
  run: RunFacts,
  messageId: string,
  control: StepControl,
): Promise<StepOutcome> {
  const { ctx } = d;
  const { signal } = control;
  const stepId = ctx.ids.next('stp');
  const assembled = await d.ports.assembler.assemble(run.runId, stepId);
  const wanted = run.maxOutputTokens ?? DEFAULT_MAX_OUTPUT;
  const go = await control.gate({ inputTokens: assembled.estimateTokens, maxOutputTokens: wanted });
  if (go === false || signal.aborted) return { kind: 'gated' };
  // L09 AC 44: the clamp only ever lowers the cap; otherwise the agent's own (or none) stands.
  if (typeof go === 'number' && go < wanted) run = { ...run, maxOutputTokens: go };
  ctx.db.write((tx) => {
    openModelStep(ctx, tx, {
      runId: run.runId,
      sessionId: run.sessionId,
      stepId,
      messageId,
      effort: run.effort,
    });
    if (assembled.fresh) {
      ctx.log.append(tx, run.sessionId, {
        type: 'turn.context',
        principal: 'system',
        runId: run.runId,
        stepId,
        payload: { ...assembled.turnContext },
      });
    }
  });
  const close = (status: 'done' | 'failed' | 'cancelled', id: string | null, code?: string) => {
    d.ports.context.closed?.(stepId);
    return ctx.db.write((tx) =>
      finishModelStep(ctx, tx, {
        runId: run.runId,
        sessionId: run.sessionId,
        stepId,
        status,
        usageEventId: id,
        errorCode: code ?? null,
        // The step's text is closed into its own blocks, so history can send one assistant
        // message per step, byte-stable from then on (adv-m3 renderer #5).
        blocksEnd: d.writer.endStep(tx, messageId),
      }),
    );
  };
  for (let attempt = 0; ; attempt += 1) {
    let result: Awaited<ReturnType<typeof stream>>;
    const progress: Progress = { streamed: false, usageEventId: null, resetAt: null };
    try {
      result = await stream(d, run, { stepId, messageId, assembled, attempt }, signal, progress);
    } catch (error) {
      const failure = isKodaError(error)
        ? error
        : new KodaError('core.internal', { detail: 'model step failed' });
      if (signal.aborted) {
        close('cancelled', progress.usageEventId);
        return { kind: 'cut' };
      }
      if (failure.retryable && !progress.streamed && attempt + 1 < ATTEMPTS) {
        await sleep(ctx, BACKOFF_MS[attempt] ?? 2_000, signal);
        if (!signal.aborted) continue;
      }
      close('failed', progress.usageEventId, failure.code);
      return { kind: 'failed', error: failure, resetAt: progress.resetAt };
    }
    if (result.interrupted || signal.aborted) {
      close('cancelled', result.usageEventId);
      return { kind: 'cut' };
    }
    close('done', result.usageEventId);
    if (result.usage) {
      d.ports.context.reported({
        runId: run.runId,
        sessionId: run.sessionId,
        modelId: run.modelId,
        assembled,
        usage: result.usage,
      });
    }
    return result.calls.length > 0 ? { kind: 'calls', calls: result.calls } : { kind: 'final' };
  }
}
