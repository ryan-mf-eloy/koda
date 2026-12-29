import type { WorkflowTrigger } from '@koda/contracts/entities/workflow';
import type { StoredEvent, WorkEvents, WriteTx } from '../../db';
import { applyChange } from './change';
import { systemWriter, type BoardCtx } from './context';
import { storedLinks } from './links';
import type { TriggerLinks, Writer } from './ports';
import { requireTask } from './rows';
import { requireState } from './states';

/** The stored events that can move a task (L17 §4.1). */
export const RULE_EVENTS = [
  'run.started',
  'run.waiting',
  'run.completed',
  'run.failed',
  'git.branch_created',
  'pr.opened',
  'pr.ready_for_review',
  'pr.review_requested',
  'pr.review_submitted',
  'checks.completed',
  'pr.merged',
  'pr.closed',
] as const;

type RuleEvent = StoredEvent<(typeof RULE_EVENTS)[number]>;

export interface Firing {
  taskId: string;
  trigger: WorkflowTrigger;
  /** Built from the payload, so the same fact read twice keeps its key (§4.1). */
  dedupKey: string;
}

/** Which rule each task of the event asks for: at most one per task and event. */
export function firingsOf(event: RuleEvent, links: TriggerLinks): Firing[] {
  const ofRun = (trigger: WorkflowTrigger, runId: string, dedupKey = `run:${runId}`): Firing[] =>
    links.ofRun(runId).map((taskId) => ({ taskId, trigger, dedupKey }));
  const ofPull = (
    trigger: WorkflowTrigger,
    pull: { repoId: string; number?: number | undefined; headSha: string },
    what: string,
  ): Firing[] =>
    links
      .ofPull(pull.repoId, {
        headSha: pull.headSha,
        ...(pull.number === undefined ? {} : { number: pull.number }),
      })
      .map(({ taskId, number }) => ({
        taskId,
        trigger,
        dedupKey: `pr:${pull.repoId}#${number.toString()}:${what}`,
      }));

  switch (event.name) {
    case 'run.started':
      return ofRun('agent-started', event.payload.runId);
    case 'run.waiting': {
      const { runId, waitSeq = 0 } = event.payload;
      return ofRun('agent-question', runId, `wait:${runId}:${waitSeq.toString()}`);
    }
    case 'run.completed':
      return ofRun('agent-finished', event.payload.runId);
    case 'run.failed':
      return ofRun('agent-failed', event.payload.runId);
    case 'git.branch_created': {
      const { repoId, branch } = event.payload;
      const dedupKey = `branch:${repoId}:${branch}`;
      return links
        .ofBranch(repoId, branch)
        .map((taskId) => ({ taskId, trigger: 'branch-created', dedupKey }));
    }
    case 'pr.opened':
      return event.payload.draft
        ? ofPull('pr-draft', event.payload, 'draft')
        : ofPull('pr-opened', event.payload, 'open');
    case 'pr.ready_for_review':
      return ofPull('pr-opened', event.payload, 'open');
    case 'pr.review_requested':
      return ofPull(
        'review-requested',
        event.payload,
        `rr:${event.payload.reviewer}:${event.payload.headSha}`,
      );
    case 'pr.review_submitted': {
      const { payload } = event;
      if (payload.state === 'changes_requested')
        return ofPull('changes-requested', payload, '').map((firing) => ({
          ...firing,
          dedupKey: `review:${payload.repoId}:${payload.reviewId}`,
        }));
      return payload.reviewDecision === 'approved'
        ? ofPull('pr-approved', payload, `approved:${payload.headSha}`)
        : [];
    }
    case 'checks.completed':
      return event.payload.state === 'failing'
        ? ofPull('checks-failed', event.payload, `checks:${event.payload.headSha}`)
        : [];
    case 'pr.merged':
      return ofPull('pr-merged', event.payload, 'merged');
    case 'pr.closed': {
      const { repoId, number } = event.payload;
      return ofPull('pr-closed', event.payload, 'closed').filter(
        ({ taskId }) => !links.otherPullOpen(taskId, repoId, number),
      );
    }
  }
}

/** Moves the task as the rule says, or does nothing (§4.2). It fires no rule and starts no run. */
export function fireRule(ctx: BoardCtx, tx: WriteTx, firing: Firing, seq: number): boolean {
  const { taskId, trigger, dedupKey } = firing;
  const stateId = tx.conn
    .prepare('select state_id from workflow_rules where trigger = ?')
    .pluck()
    .get(trigger) as string | null | undefined;
  const task = requireTask(tx, taskId);
  if (!stateId || stateId === task.state_id) return false;
  if (task.status === 'cancelled' && trigger !== 'pr-merged') return false;
  const done = tx.conn
    .prepare('select 1 from task_events where task_id = ? and via = ? and dedup_key = ?')
    .get(taskId, trigger, dedupKey);
  if (done) return false;
  const actor: Writer['actor'] =
    task.assignee_agent_id === null
      ? { kind: 'system' }
      : { kind: 'agent', agentId: task.assignee_agent_id as `agt_${string}` };
  const move = {
    state: requireState(tx, stateId),
    cause: 'rule' as const,
    via: { trigger, dedupKey, seq },
  };
  applyChange(ctx, tx, task, { move }, systemWriter(actor));
  return true;
}

/**
 * The durable consumer `task-rules`. A new one starts at the newest event (R4104): what happened
 * before it existed moved no task, and history must not replay on the board.
 */
export function consumeRules(ctx: BoardCtx, events: WorkEvents): void {
  const links = ctx.links ?? storedLinks(ctx.db);
  events.consume({
    name: 'task-rules',
    events: RULE_EVENTS,
    handle(event, tx) {
      for (const firing of firingsOf(event, links)) fireRule(ctx, tx, firing, event.seq);
    },
  });
}
