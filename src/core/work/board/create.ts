import type { TaskPriority } from '@koda/contracts/entities/tasks';
import type { TaskStatus } from '@koda/contracts/entities/workflow';
import type { WriteTx } from '../../db';
import { KodaError } from '../../kernel';
import { announce, feedTask, publish } from './change';
import type { BoardCtx } from './context';
import { writeEvent } from './history';
import { writeLabels } from './labels';
import { nextKey, rankAt } from './place';
import type { Writer } from './ports';
import { provenanceAfter } from './provenance';
import { requireTask, type TaskRow } from './rows';
import { firstOf, isClosed, requireState } from './states';

/** L17 §5.2. */
export const TASKS_MAX = 100_000;

export interface NewTask {
  title: string;
  description?: string | undefined;
  stateId?: string | undefined;
  status?: TaskStatus | undefined;
  priority?: TaskPriority | undefined;
  labels?: readonly string[] | undefined;
  assignee?: string | null | undefined;
  lead?: boolean;
  dueAt?: number | undefined;
  repoId?: string | undefined;
  start?: boolean;
}

/** Where a new task goes (L17 §5.2): the caller's state, else the first one of its kind. */
function landing(tx: WriteTx, input: NewTask) {
  if (input.start) return firstOf(tx, 'in-progress');
  if (input.stateId !== undefined) return requireState(tx, input.stateId);
  const kind = input.status ?? 'planned';
  return firstOf(tx, isClosed(kind) ? 'planned' : kind);
}

/** Creates a task: key, rank, row, history, events and the run it may start commit together. */
export function createTask(ctx: BoardCtx, tx: WriteTx, input: NewTask, writer: Writer): TaskRow {
  const count = tx.conn.prepare('select count(*) from tasks').pluck().get() as number;
  if (count >= TASKS_MAX) throw new KodaError('tasks.limit_reached');
  const state = landing(tx, input);
  const id = ctx.ids.next('tsk');
  const now = ctx.clock.now();
  const origin = provenanceAfter(null, writer, {
    kind: 'instruction',
    taskId: null,
    onlyAssignee: false,
  });
  const columns = {
    id,
    key_n: nextKey(tx),
    title: input.title,
    description: input.description ?? '',
    state_id: state.id,
    status: state.category,
    rank: rankAt(tx, state.id, id, undefined),
    priority: input.priority ?? 'none',
    assignee_agent_id: input.lead ? null : (input.assignee ?? null),
    repo_id: input.repoId ?? null,
    due_at: input.dueAt ?? null,
    origin_principal: writer.principal,
    ...origin,
    created_at: now,
    updated_at: now,
    closed_at: isClosed(state.category) ? now : null,
  };
  const names = Object.keys(columns);
  tx.conn
    .prepare(`insert into tasks (${names.join(', ')}) values (${names.map(() => '?').join(', ')})`)
    .run(...Object.values(columns));
  if (input.labels) writeLabels(tx, id, input.labels);
  writeEvent(ctx, tx, id, writer, { code: '::created' });
  feedTask(ctx, tx, id);
  publish(ctx, tx, 'task.created', writer, { taskId: id });
  const row = requireTask(tx, id);
  const to = row.assignee_agent_id;
  if (to !== null || input.lead)
    announce(ctx, tx, row, writer, {
      assignment: { from: null, to, lead: input.lead ?? false },
      start: input.start ?? false,
    });
  return row;
}
