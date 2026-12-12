import type { Clock } from '../../kernel';
import { asKodaError } from '../../kernel';
import type { KodaError } from '../../kernel';
import type { SecretRedactor } from '../../secrets';
import type { AbortCause, ToolScope, ToolSessionLog } from '../ports';
import type { ToolResult } from '../registry/spec';
import { MAX_STORED_BYTES } from '../truncate/truncate';
import type { PreparedCall } from './prepare';

/**
 * Step 6 of L08 §5.3: run the executor with an `AbortSignal` fired by the timeout or by the run's
 * signal (stop, kill switch, quit drain; never a steer). Live output passes the streaming
 * redactor (`redactor.stream(stepId)`, core6#11) and is coalesced into `tool.output` deltas every
 * 50 ms; what was emitted is kept as the output so far.
 */

export const OUTPUT_COALESCE_MS = 50;

export type ExecOutcome =
  | { kind: 'result'; result: ToolResult; elapsedMs: number }
  | { kind: 'error'; error: KodaError; partial: string; elapsedMs: number }
  | { kind: 'aborted'; cause: AbortCause | 'timeout'; partial: string; elapsedMs: number };

export interface ExecDeps {
  clock: Clock;
  log: ToolSessionLog;
  redactor: SecretRedactor;
}

function causeOf(reason: unknown): AbortCause {
  return reason === 'kill' || reason === 'quit' || reason === 'drain' ? reason : 'stop';
}

export async function executeCall(
  deps: ExecDeps,
  call: { runId: string; stepId: string; sessionId: string; agentId: string },
  prepared: PreparedCall,
  scope: ToolScope,
  signal: AbortSignal,
): Promise<ExecOutcome> {
  const started = deps.clock.now();
  const controller = new AbortController();
  let cause: AbortCause | 'timeout' | null = null;
  const abort = (c: AbortCause | 'timeout') => {
    if (cause !== null) return;
    cause = c;
    controller.abort(c);
  };
  const cancelTimer = deps.clock.setTimer(prepared.timeoutMs, () => abort('timeout'));
  const onParent = () => abort(causeOf(signal.reason));
  if (signal.aborted) onParent();
  else signal.addEventListener('abort', onParent, { once: true });

  const stream = deps.redactor.stream(call.stepId);
  let partial = '';
  let pending = '';
  const timer: { cancel: (() => void) | null } = { cancel: null };
  const flush = () => {
    timer.cancel = null;
    if (pending === '') return;
    deps.log.publishOutput(call.sessionId, call.stepId, pending);
    pending = '';
  };
  const emitOutput = (text: string) => {
    if (partial.length < MAX_STORED_BYTES) partial += text;
    pending += stream.push(text);
    if (timer.cancel === null && pending !== '')
      timer.cancel = deps.clock.setTimer(OUTPUT_COALESCE_MS, flush);
  };

  const aborted = new Promise<'aborted'>((resolve) => {
    if (controller.signal.aborted) resolve('aborted');
    else controller.signal.addEventListener('abort', () => resolve('aborted'), { once: true });
  });
  const ctx = { ...call, signal: controller.signal, scope, clock: deps.clock, emitOutput };
  const elapsed = () => deps.clock.now() - started;
  try {
    const run = Promise.resolve()
      .then(() => prepared.spec.execute(prepared.input, ctx))
      .then(
        (result) => ({ ok: true as const, result }),
        (error: unknown) => ({ ok: false as const, error }),
      );
    const first = await Promise.race([run, aborted]);
    if (first === 'aborted' || cause !== null) {
      return { kind: 'aborted', cause: cause ?? 'stop', partial, elapsedMs: elapsed() };
    }
    if (first.ok) return { kind: 'result', result: first.result, elapsedMs: elapsed() };
    return { kind: 'error', error: asKodaError(first.error), partial, elapsedMs: elapsed() };
  } finally {
    cancelTimer();
    signal.removeEventListener('abort', onParent);
    pending += stream.end();
    timer.cancel?.();
    flush();
  }
}
