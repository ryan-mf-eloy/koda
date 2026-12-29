import type { WorkflowTrigger } from '@koda/contracts/entities/workflow';
import type { StoredEvent, WorkEvents, WriteTx } from '../../db';
import { applyChange } from './change';
import { systemWriter, type BoardCtx } from './context';
import { storedLinks } from './links';
import type { TriggerLinks, Writer } from './ports';
import { requireTask, type TaskRow } from './rows';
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

/** These end a wait of the run, which may bring the task back (§5.4). */
const WAIT_ENDS = ['run.resumed', 'run.completed', 'run.failed', 'run.cancelled'] as const;

type RuleEvent = StoredEvent<(typeof RULE_EVENTS)[number]>;
type WaitEnd = StoredEvent<(typeof WAIT_ENDS)[number]>;

const EVENTS = [...new Set([...RULE_EVENTS, ...WAIT_ENDS])];
const endsWait = (event: StoredEvent): event is WaitEnd =>
  WAIT_ENDS.some((name) => name === event.name);
const firesRule = (event: StoredEvent): event is RuleEvent =>
  RULE_EVENTS.some((name) => name === event.name);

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

/** The author of a move of a rule: the assignee, whose work caused it, else Koda. */
const ruleWriter = (task: TaskRow): Writer =>
  systemWriter(
    task.assignee_agent_id === null
      ? undefined
      : { kind: 'agent', agentId: task.assignee_agent_id as `agt_${string}` },
  );

/**
 * Takes a task out of needs-you when the wait that put it there is over (§5.4). A task that is
 * there for another reason, or that somebody moved since, stays where it is.
 */
export function endWait(ctx: BoardCtx, tx: WriteTx, taskId: string, event: WaitEnd): boolean {
  const task = requireTask(tx, taskId);
  if (task.status !== 'needs-you' || task.pre_wait_state_id === null) return false;
  const { runId, waitSeq = 0 } = event.payload;
  const cause = tx.conn
    .prepare(
      `select via, dedup_key as key from task_events
        where task_id = ? and from_state_id is not null and undone_at is null
        order by at desc, rowid desc limit 1`,
    )
    .get(taskId) as { via: string | null; key: string | null } | undefined;
  const wait = `wait:${runId}:`;
  if (cause?.via !== 'agent-question' || !cause.key?.startsWith(wait)) return false;
  // An old event read again ends no later wait.
  if (event.name === 'run.resumed' && waitSeq < Number(cause.key.slice(wait.length))) return false;
  const dedupKey =
    event.name === 'run.resumed' ? `resume:${runId}:${waitSeq.toString()}` : `end:${runId}`;
  const move = {
    state: requireState(tx, task.pre_wait_state_id),
    cause: 'rule' as const,
    code: '::resumed',
    via: { trigger: 'agent-question' as const, dedupKey, seq: event.seq },
  };
  applyChange(ctx, tx, task, { move }, ruleWriter(task));
  return true;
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
  const move = {
    state: requireState(tx, stateId),
    cause: 'rule' as const,
    via: { trigger, dedupKey, seq },
  };
  applyChange(ctx, tx, task, { move }, ruleWriter(task));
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
    events: EVENTS,
    handle(event, tx) {
      // The return comes first: a run that failed while it waited may move the task there again.
      if (endsWait(event))
        for (const taskId of links.ofRun(event.payload.runId)) endWait(ctx, tx, taskId, event);
      if (!firesRule(event)) return;
      for (const firing of firingsOf(event, links)) fireRule(ctx, tx, firing, event.seq);
    },
  });
}
