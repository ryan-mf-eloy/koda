import { isId } from '@koda/contracts/ids';
import type { ToolCallState } from '@koda/contracts/entities/tool';
import type { SessionEventType } from '@koda/contracts/entities/session-events';
import type { WriteTx } from '../../db';
import { forgeBlock, type ToolSessionLog } from '../../tools';
import type { EngineCtx } from '../runs/context';

/**
 * `steps` rows (L06 §2.3): one per model call or tool call, `ord` in run order, the message whose
 * blocks the step feeds. L08's pipeline writes tool steps through `ToolSessionLog` (the copy of
 * `tool_calls.status`); the runner writes model steps. `runs.steps_count` follows the inserts.
 */

export type ModelStepStatus = 'done' | 'failed' | 'cancelled';

/** `tool.output` text per stream item (the contract's cap). */
const MAX_OUTPUT_ITEM = 65_536;

function insertStep(
  ctx: EngineCtx,
  tx: WriteTx,
  step: {
    runId: string;
    sessionId: string;
    stepId: string;
    kind: 'model' | 'tool';
    messageId: string | null;
    effort?: string | null;
  },
) {
  const ord = tx.conn
    .prepare('select coalesce(max(ord), -1) + 1 from steps where run_id = ?')
    .pluck()
    .get(step.runId) as number;
  tx.conn
    .prepare(
      `insert into steps (id, run_id, session_id, ord, kind, status, message_id, effective_effort,
         created_at)
       values (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      step.stepId,
      step.runId,
      step.sessionId,
      ord,
      step.kind,
      step.kind === 'model' ? 'running' : 'pending',
      step.messageId,
      step.effort ?? null,
      ctx.clock.now(),
    );
  tx.conn
    .prepare('update runs set steps_count = steps_count + 1, updated_at = ? where id = ?')
    .run(ctx.clock.now(), step.runId);
}

export function openModelStep(
  ctx: EngineCtx,
  tx: WriteTx,
  step: {
    runId: string;
    sessionId: string;
    stepId: string;
    messageId: string;
    effort: string | null;
  },
) {
  insertStep(ctx, tx, { ...step, kind: 'model' });
  ctx.log.append(tx, step.sessionId, {
    type: 'step.started',
    principal: 'system',
    runId: step.runId,
    stepId: step.stepId,
    payload: {
      stepId: step.stepId,
      kind: 'model',
      activityKey: 'agent.activity.thinking',
      ...(step.effort === null ? {} : { effectiveEffort: step.effort }),
    },
  });
}

export function finishModelStep(
  ctx: EngineCtx,
  tx: WriteTx,
  step: {
    runId: string;
    sessionId: string;
    stepId: string;
    status: ModelStepStatus;
    usageEventId: string | null;
    errorCode?: string | null;
    /** Blocks of the step's message once its text is closed (history per step, L07 §5.1). */
    blocksEnd?: number | null;
  },
) {
  // The ledger's id, checked: a malformed one is left off the step rather than failing it.
  const usageEventId = isId('use', step.usageEventId) ? step.usageEventId : null;
  step = { ...step, usageEventId };
  tx.conn
    .prepare(
      `update steps set status = ?, usage_event_id = ?, error_code = ?, ended_at = ?,
         blocks_end = ? where id = ?`,
    )
    .run(
      step.status,
      step.usageEventId,
      step.errorCode ?? null,
      ctx.clock.now(),
      step.blocksEnd ?? null,
      step.stepId,
    );
  ctx.log.append(tx, step.sessionId, {
    type: 'step.finished',
    principal: 'system',
    runId: step.runId,
    stepId: step.stepId,
    payload: {
      stepId: step.stepId,
      status: step.status,
      ...(step.usageEventId === null ? {} : { usageEventId: step.usageEventId }),
    },
  });
  linkUsage(ctx, tx, step);
}

export function linkUsage(
  ctx: EngineCtx,
  tx: WriteTx,
  step: { runId: string; sessionId: string; stepId: string; usageEventId: string | null },
) {
  if (!isId('use', step.usageEventId)) return;
  ctx.log.append(tx, step.sessionId, {
    type: 'usage.recorded',
    principal: 'system',
    runId: step.runId,
    stepId: step.stepId,
    payload: { usageEventId: step.usageEventId },
  });
}

/** S's side of L08's pipeline: step rows, their status copy and the session log. */
export function toolSessionLog(
  ctx: EngineCtx,
  messageOf: (runId: string) => string | null,
): ToolSessionLog {
  const producing = ctx.db.conn.prepare(`select 1 from steps s
    join messages m on m.id=s.message_id and m.run_id=s.run_id and m.session_id=s.session_id
    join runs r on r.id=s.run_id and r.session_id=s.session_id and r.agent_id=m.author_agent_id
    join sessions c on c.id=r.session_id and c.status='active'
    where s.id=? and s.run_id=? and s.session_id=? and m.id=? and m.author_agent_id=?
      and s.kind='tool' and s.status='done' and r.status='running'
      and m.status='streaming' and m.branch='current'`);
  const forge = ctx.db.conn.prepare<
    [string, string, string, string],
    { tool_name: string; repo_id: string }
  >(`select t.tool_name,w.repo_id from tool_calls t
  join tool_definitions d on d.name=t.tool_name and d.origin='native' and d.group_key='forge'
  join sessions s on s.id=t.session_id
  join conversations c on c.id=s.conversation_id and (c.active_session_id=s.id or c.active_session_id is null) and c.kind='session' and c.deleted_at is null
  join worktrees w on w.id=c.worktree_id and w.state='ready'
  where t.step_id=? and t.run_id=? and t.session_id=? and t.agent_id=?
   and t.integration_account_id is not null and t.status='done' and t.executor='koda' and t.decision in ('allow','ask')`);
  const session = ctx.db.conn.prepare('select conversation_id from sessions where id = ?');
  const runOf = ctx.db.conn.prepare('select run_id from steps where id = ?').pluck();
  /** Characters of live output sent per call (bounded: oldest calls dropped). */
  const offsets = new Map<string, number>();
  const trim = () => {
    while (offsets.size > 1_024) {
      const oldest = offsets.keys().next();
      if (oldest.done) break;
      offsets.delete(oldest.value);
    }
  };
  return {
    recordBlocks(tx, call, blocks) {
      const { stepId, runId, sessionId, agentId } = call;
      const id = messageOf(runId);
      if (!id || !producing.get(stepId, runId, sessionId, id, agentId)) return;
      const origin = forge.get(stepId, runId, sessionId, agentId);
      for (const block of blocks) {
        if (origin) {
          const card = forgeBlock(origin.tool_name, origin.repo_id, block);
          if (card) ctx.appendIn(tx, id, card, stepId);
          continue;
        }
        if (
          (block.type === 'mcp-app' && block.toolCallId === stepId) ||
          (block.type === 'text' && block.markdown === 'mcp.app_available_off')
        ) {
          ctx.appendIn(tx, id, block, stepId);
        }
      }
    },
    openToolStep(tx, step) {
      insertStep(ctx, tx, {
        ...step,
        kind: 'tool',
        messageId: step.mcpApp ? null : messageOf(step.runId),
      });
    },
    setStepStatus(tx, stepId, status: ToolCallState, endedAt) {
      tx.conn
        .prepare('update steps set status = ?, ended_at = ? where id = ?')
        .run(status, endedAt, stepId);
    },
    append(
      tx,
      event: {
        sessionId: string;
        runId: string;
        stepId: string | null;
        type: SessionEventType;
        payload: Record<string, unknown>;
      },
    ) {
      ctx.log.append(tx, event.sessionId, {
        type: event.type,
        principal: 'system',
        runId: event.runId,
        stepId: event.stepId,
        payload: event.payload,
      });
    },
    // L08 §3.4: live output (already redacted and coalesced by the pipeline) on the session's
    // conversation stream; never persisted.
    publishOutput(sessionId, stepId, text) {
      if (text === '') return;
      const row = session.get(sessionId) as { conversation_id: string } | undefined;
      const runId = runOf.get(stepId) as string | undefined;
      if (!row || runId === undefined || !isId('ses', sessionId) || !isId('stp', stepId)) return;
      if (!isId('run', runId)) return;
      const offset = offsets.get(stepId) ?? 0;
      offsets.set(stepId, offset + text.length);
      trim();
      for (let at = 0; at < text.length; at += MAX_OUTPUT_ITEM) {
        const piece = text.slice(at, at + MAX_OUTPUT_ITEM);
        ctx.hub.publish(row.conversation_id, {
          kind: 'tool.output',
          sessionId,
          runId,
          stepId,
          offset: offset + at,
          text: piece,
        });
      }
    },
  };
}
