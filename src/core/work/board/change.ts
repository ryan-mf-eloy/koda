import type { TaskPriority } from '@koda/contracts/entities/tasks';
import type { WriteTx } from '../../db';
import { publishEvent } from '../../db';
import { KodaError, toIso } from '../../kernel';
import type { BoardCtx } from './context';
import { statusCode, writeEvent, type NewEvent } from './history';
import { writeLabels } from './labels';
import { rankAt, standsAt, type Place } from './place';
import type { MoveCause, TaskChanged, Writer } from './ports';
import { provenanceAfter, type ProvenanceWrite } from './provenance';
import { factsOf, requireTask, type TaskRow } from './rows';
import { isClosed, type StateRow } from './states';

export interface TaskChange {
  title?: string | undefined;
  description?: string | undefined;
  priority?: TaskPriority | undefined;
  dueAt?: number | null | undefined;
  repoId?: string | undefined;
  labels?: readonly string[] | undefined;
  waitingReason?: string | null | undefined;
  /** Null takes the agent off. */
  assignee?: string | null | undefined;
  /** The user asked the lead to decide: nobody is assigned until it answers. */
  lead?: boolean;
  move?: Move | undefined;
  /** Rows of the task were written beside it (subtasks, links); `text` when an agent wrote words. */
  touched?: 'text' | 'parts';
}

export interface Move {
  state: StateRow;
  place?: Place;
  cause: MoveCause;
  via?: NonNullable<NewEvent['via']>;
}

type Sets = Partial<Record<keyof TaskRow, string | number | null>>;

/** The columns a move writes; the state and its kind always go in one statement (L17 §2.1). */
function moveColumns(ctx: BoardCtx, tx: WriteTx, row: TaskRow, move: Move): Sets {
  const { state } = move;
  const rank = rankAt(tx, state.id, row.id, move.place);
  if (state.id === row.state_id) return { rank };
  const closed = isClosed(state.category);
  const waits = state.category === 'needs-you';
  return {
    rank,
    state_id: state.id,
    status: state.category,
    closed_at: closed ? (row.closed_at ?? ctx.clock.now()) : null,
    pre_wait_state_id: waits ? row.state_id : null,
    waiting_reason: null,
  };
}

/** Whether a move does anything: a drop on the task's own place does not. */
function moves(tx: WriteTx, row: TaskRow, move: Move): boolean {
  if (move.state.id !== row.state_id) return true;
  if (move.place === undefined || move.place === row.id) return false;
  return !standsAt(tx, row.state_id, row.id, move.place);
}

/**
 * Applies one change to a task: a single row write, its history, the domain events, one feed row
 * and the hook that may start a run, all in `tx`. Answers the row afterwards; the same row when
 * nothing changed.
 */
export function applyChange(
  ctx: BoardCtx,
  tx: WriteTx,
  row: TaskRow,
  change: TaskChange,
  writer: Writer,
): TaskRow {
  const sets: Sets = {};
  const history: NewEvent[] = [];
  let edited = change.touched !== undefined;
  let text = change.touched === 'text';
  let instruction = false;

  if (change.title !== undefined && change.title !== row.title) {
    sets.title = change.title;
    history.push({ code: '::title' });
    instruction = edited = true;
  }
  if (change.description !== undefined && change.description !== row.description) {
    sets.description = change.description;
    instruction = edited = true;
  }
  if (change.priority !== undefined && change.priority !== row.priority) {
    sets.priority = change.priority;
    history.push({ code: `::priority:${change.priority}` });
    edited = true;
  }
  if (change.dueAt !== undefined && change.dueAt !== row.due_at) {
    sets.due_at = change.dueAt;
    history.push({ code: `::due:${change.dueAt === null ? '' : toIso(change.dueAt)}` });
    edited = true;
  }
  if (change.repoId !== undefined && change.repoId !== row.repo_id) {
    sets.repo_id = change.repoId;
    edited = true;
  }
  if (change.labels) {
    const codes = writeLabels(tx, row.id, change.labels);
    history.push(...codes.map((code) => ({ code })));
    if (codes.length > 0) text = edited = true;
  }
  const move = change.move && moves(tx, row, change.move) ? change.move : undefined;
  const moved = move !== undefined && move.state.id !== row.state_id;
  if (move) Object.assign(sets, moveColumns(ctx, tx, row, move));
  if (moved && move.cause !== 'undo')
    history.push({
      code: statusCode(move.state.id),
      fromStateId: row.state_id,
      ...(move.via ? { via: move.via } : {}),
    });
  const reason = change.waitingReason;
  if (reason !== undefined && reason !== (moved ? null : row.waiting_reason)) {
    sets.waiting_reason = reason;
    text = edited = true;
  }
  const from = row.assignee_agent_id;
  const to = change.lead ? null : change.assignee;
  const assigned = to !== undefined && to !== from;
  if (assigned) {
    sets.assignee_agent_id = to;
    history.push({ code: `::assigned:${to ?? ''}` });
  }

  if (!edited && !moved && !assigned && !change.lead) {
    if (sets.rank === undefined) return row;
    // Only the order changed: nothing a client compares with `expectedVersion`.
    writeRow(tx, row.id, sets);
    feedTask(ctx, tx, row.id);
    return requireTask(tx, row.id);
  }
  const write: ProvenanceWrite =
    instruction || assigned
      ? { kind: 'instruction', taskId: row.id, onlyAssignee: !instruction && !text }
      : { kind: 'text' };
  if (instruction || assigned || text) Object.assign(sets, provenanceAfter(row, writer, write));
  sets.version = row.version + 1;
  sets.updated_at = ctx.clock.now();
  writeRow(tx, row.id, sets);
  const next = requireTask(tx, row.id);
  for (const event of history) writeEvent(ctx, tx, row.id, writer, event);
  feedTask(ctx, tx, row.id);
  if (edited) publish(ctx, tx, 'task.updated', writer, { taskId: next.id });
  announce(ctx, tx, next, writer, {
    ...(assigned || change.lead
      ? { assignment: { from, to: to ?? null, lead: change.lead ?? false } }
      : {}),
    ...(moved
      ? {
          move: {
            from: row.state_id,
            to: move.state.id,
            cause: move.cause,
            ...(move.via ? { via: move.via.trigger } : {}),
          },
        }
      : {}),
    start: false,
  });
  return next;
}

/** Tells the rest of the Core about a move and an assignment, and lets a run start. */
export function announce(
  ctx: BoardCtx,
  tx: WriteTx,
  row: TaskRow,
  writer: Writer,
  what: Pick<TaskChanged, 'assignment' | 'move' | 'start'>,
): void {
  const { move, assignment } = what;
  if (move)
    publish(ctx, tx, 'task.status_changed', writer, {
      taskId: row.id,
      fromStateId: move.from,
      toStateId: move.to,
      ...(move.via ? { via: move.via } : {}),
    });
  if (!move && !assignment) return;
  const startsRun = ctx.runHooks?.changed({ task: factsOf(row), by: writer, ...what }, tx) ?? false;
  if (assignment && assignment.from !== assignment.to)
    publish(ctx, tx, 'task.assigned', writer, {
      taskId: row.id,
      ...(assignment.to === null ? {} : { agentId: assignment.to }),
      startsRun,
    });
}

export type TaskEventName =
  'task.created' | 'task.updated' | 'task.status_changed' | 'task.assigned' | 'task.commented';

/** Payloads name rows; the words stay in them (L17 §3.5). `publishEvent` checks the shape. */
export function publish(
  ctx: BoardCtx,
  tx: WriteTx,
  name: TaskEventName,
  writer: Writer,
  payload: { taskId: string } & Record<string, unknown>,
): void {
  publishEvent(ctx, tx, name, writer.principal, { ...payload, actor: writer.actor } as never, {
    entityKind: 'task',
    entityId: payload.taskId,
  });
}

/** One row reaches both the `tasks` and the `task:<id>` subscribers (L01 §5.8). */
export function feedTask(ctx: BoardCtx, tx: WriteTx, taskId: string): void {
  ctx.feed.append(tx, [{ topic: 'tasks', entityId: taskId, op: 'upsert' }]);
}

export function writeRow(tx: WriteTx, taskId: string, sets: Sets): void {
  const columns = Object.keys(sets);
  if (columns.length === 0) throw new KodaError('core.internal', { detail: 'empty task write' });
  tx.conn
    .prepare(`update tasks set ${columns.map((name) => `${name} = ?`).join(', ')} where id = ?`)
    .run(...Object.values(sets), taskId);
}
