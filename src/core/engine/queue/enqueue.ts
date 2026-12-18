import type { CliRequest } from '../cli/ports';
import type { Id } from '@koda/contracts/ids';
import { isKnownErrorCode } from '@koda/contracts/errors';
import type { PermissionMode } from '@koda/contracts/entities/common';
import type { Principal } from '@koda/contracts/principal';
import { invalidateProject } from '../project-activity';
import { KodaError } from '../../kernel';
import type { WriteTx } from '../../db';
import type { EngineCtx } from '../runs/context';
import type { RunAgent } from '../runs/ports';
import { NON_TERMINAL_SQL } from '../runs/rows';
import { inputDirective, resolveDirective } from './directive';
import { decide } from '../runs/table';

/**
 * Inserting a run (row 1, `enqueue`): the run row snapshots model, provider, effort and permission
 * mode from the conversation, else the agent (L06 §2.3); at most 20 `queued` runs per session
 * (`queue.full`, §5.3 rule 2); refused while the kill switch is engaged (row 1, `guardrail.killed`).
 */

export const QUEUE_MAX = 20;

const MODES: readonly PermissionMode[] = ['plan', 'ask', 'auto-edit', 'full-access'];

/** Device principals are capped at `auto-edit` (L09 §5.1). */
export function capForPrincipal(mode: PermissionMode, principal: Principal): PermissionMode {
  if (!principal.startsWith('device:')) return mode;
  return MODES.indexOf(mode) > MODES.indexOf('auto-edit') ? 'auto-edit' : mode;
}

export interface EnqueueInput {
  sessionId: string;
  conversationId: string;
  agent: RunAgent;
  principal: Principal;
  trigger:
    'user' | 'retry' | 'task' | 'automation' | 'routine' | 'channel' | 'delegate' | 'recovery';
  inputMessageId?: string;
  inputOrigin?: 'send' | 'rewind';
  unattended?: boolean;
  delivery?: {
    key: string;
    source: 'owner' | 'external';
    deny?(request: CliRequest): never;
  };
  retryOfRunId?: string;
  parentRunId?: string;
  rootRunId?: string;
}

interface ConversationModel {
  model_id: string | null;
  provider_connection_id: string | null;
  effort: string | null;
  permission_mode: string | null;
  external_thread_key: string | null;
}

function commandFor(ctx: EngineCtx, tx: WriteTx, input: EnqueueInput) {
  const command = input.inputMessageId
    ? inputDirective(tx, input.sessionId, input.inputMessageId)
    : undefined;
  // A retry inherits the plan ceiling but must never repeat a memory write.
  if (!command || command.kind === 'plan' || input.inputOrigin !== 'send')
    return { plan: command?.kind === 'plan', requiresSkill: false, payload: {} };
  const action = resolveDirective(ctx, command, input.agent.id);
  return {
    plan: false,
    requiresSkill: action?.kind === 'skill',
    payload: action && action.kind !== 'plan' ? { directive: action } : {},
  };
}

function runMode(
  plan: boolean,
  input: EnqueueInput,
  conv: ConversationModel | undefined,
): PermissionMode {
  const stored = (conv?.permission_mode ?? input.agent.permissionMode) as PermissionMode;
  if (input.delivery?.source === 'external') return stored === 'plan' ? 'plan' : 'ask';
  return plan ? 'plan' : capForPrincipal(MODES.includes(stored) ? stored : 'ask', input.principal);
}

function runSelection(ctx: EngineCtx, tx: WriteTx, input: EnqueueInput) {
  const conv = tx.conn
    .prepare(
      'select model_id, provider_connection_id, effort, permission_mode,external_thread_key from conversations where id = ?',
    )
    .get(input.conversationId) as ConversationModel | undefined;
  if ((conv?.external_thread_key ?? null) !== (input.delivery?.key ?? null))
    throw new KodaError('run.external_session_required');
  const modelId = conv?.model_id ?? input.agent.modelId;
  const connectionId = conv?.provider_connection_id ?? input.agent.providerConnectionId;
  if (!modelId || !connectionId) {
    throw new KodaError('agent.no_model', { params: { agentId: input.agent.id } });
  }
  const command = input.delivery
    ? { plan: false, requiresSkill: false, payload: {} }
    : commandFor(ctx, tx, input);
  const mode = runMode(command.plan, input, conv);
  return { conv, modelId, connectionId, command, mode };
}

function intake(
  ctx: EngineCtx,
  input: EnqueueInput,
  { modelId, connectionId, command, mode }: ReturnType<typeof runSelection>,
) {
  return (
    ctx.cli?.intake(
      {
        sessionId: input.sessionId,
        conversationId: input.conversationId,
        modelId,
        connectionId,
        agentId: input.agent.id,
        mode,
        unattended: !!input.unattended,
        external: input.delivery?.source === 'external',
        device: input.principal.startsWith('device:'),
      },
      input.delivery?.deny,
      command.requiresSkill,
    ) ?? 'native'
  );
}

export function enqueueRun(ctx: EngineCtx, tx: WriteTx, input: EnqueueInput): Id<'run'> {
  const decision = decide(
    {
      state: 'new',
      holdReason: null,
      resumeTo: null,
      pauseRequested: false,
      runtime: 'native',
      hasUnknownStep: false,
    },
    'enqueue',
    { killEngaged: ctx.killSwitch.isEngaged() },
  );
  if (decision.kind === 'refuse') throw new KodaError(decision.code);
  if (ctx.maintenance.has(input.conversationId)) throw new KodaError('conversation.busy');
  // §5.3 rule 2 (adv-m3 engine #14): every run waiting behind the head counts, whether it is
  // `queued` or was parked in place (`paused` with `resume_to = queued`, `held`, `interrupted`).
  const queued = tx.conn
    .prepare(
      `select count(*) from runs where session_id = ? and status in ${NON_TERMINAL_SQL}
          and queue_ord > (select min(queue_ord) from runs
                            where session_id = ? and status in ${NON_TERMINAL_SQL})`,
    )
    .pluck()
    .get(input.sessionId, input.sessionId) as number;
  if (queued >= QUEUE_MAX) {
    throw new KodaError('queue.full', { params: { max: QUEUE_MAX } });
  }
  const selection = runSelection(ctx, tx, input);
  const { conv, modelId, connectionId, command, mode } = selection;
  const runtime = intake(ctx, input, selection);
  const ord = tx.conn
    .prepare('select coalesce(max(queue_ord), -1) + 1 from runs where session_id = ?')
    .pluck()
    .get(input.sessionId) as number;
  const id = ctx.ids.next('run');
  const now = ctx.clock.now();
  tx.conn
    .prepare(
      `insert into runs (id, session_id, conversation_id, agent_id, status, trigger,
         initiating_principal,instruction_source, unattended, input_message_id, queue_ord, runtime, model_id,
         provider_connection_id, effort, permission_mode, retry_of_run_id, parent_run_id,
         root_run_id, queued_at, updated_at)
       values (?, ?, ?, ?, 'queued', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      input.sessionId,
      input.conversationId,
      input.agent.id,
      input.trigger,
      input.principal,
      input.delivery?.source ?? 'owner',
      input.unattended ? 1 : 0,
      input.inputMessageId ?? null,
      ord,
      runtime,
      modelId,
      connectionId,
      conv?.effort ?? input.agent.effort,
      mode,
      input.retryOfRunId ?? null,
      input.parentRunId ?? null,
      input.rootRunId ?? id,
      now,
      now,
    );
  ctx.log.append(tx, input.sessionId, {
    type: 'run.queued',
    principal: input.principal,
    runId: id,
    payload: {
      runId: id,
      trigger: input.trigger,
      queueOrd: ord,
      ...command.payload,
      ...(input.inputMessageId ? { inputMessageId: input.inputMessageId } : {}),
    },
  });
  ctx.record(
    tx,
    'run.queued',
    {
      runId: id,
      sessionId: input.sessionId,
      trigger: input.trigger,
      rootRunId: input.rootRunId ?? id,
      ...(input.parentRunId ? { parentRunId: input.parentRunId } : {}),
    },
    input.principal,
    { kind: 'run', id },
  );
  invalidateProject(ctx.feed, tx, input.conversationId);
  ctx.touch(tx, input.conversationId, input.agent.id);
  ctx.poke(tx);
  return id;
}

/** The session's queue head: lowest `queue_ord` among non-terminal runs. */
export function headRun(tx: Pick<WriteTx, 'conn'>, sessionId: string) {
  return tx.conn
    .prepare(
      `select id, status, agent_id, permission_mode,runtime from runs
        where session_id = ? and status in ${NON_TERMINAL_SQL} order by queue_ord limit 1`,
    )
    .get(sessionId) as
    | { id: Id<'run'>; status: string; agent_id: string; permission_mode: string; runtime: string }
    | undefined;
}

/** A failure code stored on a run is a catalogued code, or `core.internal`. */
export function catalogued(code: string | undefined): string | undefined {
  if (code === undefined) return undefined;
  return isKnownErrorCode(code) ? code : 'core.internal';
}
