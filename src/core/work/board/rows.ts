import type { EffectiveMode } from '@koda/contracts/entities/guardrails';
import type { Task, TaskEvent, TaskPriority } from '@koda/contracts/entities/tasks';
import type { TaskSource } from '@koda/contracts/entities/task-sync';
import type { TaskStatus } from '@koda/contracts/entities/workflow';
import type { Db, WriteTx } from '../../db';
import { KodaError, toIso } from '../../kernel';
import type { BoardCtx } from './context';
import type { TaskFacts } from './ports';
import type { Provenance } from './provenance';

export interface TaskRow extends Provenance {
  id: string;
  key_n: number;
  title: string;
  description: string;
  state_id: string;
  status: TaskStatus;
  pre_wait_state_id: string | null;
  rank: string;
  priority: TaskPriority;
  assignee_agent_id: string | null;
  waiting_reason: string | null;
  repo_id: string | null;
  source: TaskSource;
  due_at: number | null;
  origin_mode_cap: EffectiveMode | null;
  version: number;
  created_at: number;
  updated_at: number;
  closed_at: number | null;
}

export const TASK_COLUMNS = `t.id, t.key_n, t.title, t.description, t.state_id, t.status,
  t.pre_wait_state_id, t.rank, t.priority, t.assignee_agent_id, t.waiting_reason, t.repo_id,
  t.source, t.due_at, t.origin_source, t.origin_run_id, t.origin_root_run_id, t.origin_tainted,
  t.origin_mode_cap, t.chain_depth, t.version, t.created_at, t.updated_at, t.closed_at`;

type Conn = Pick<Db | WriteTx, 'conn'>;

export function findTask({ conn }: Conn, id: string): TaskRow | undefined {
  return conn.prepare(`select ${TASK_COLUMNS} from tasks t where t.id = ?`).get(id) as
    TaskRow | undefined;
}

export function requireTask(db: Conn, id: string): TaskRow {
  const row = findTask(db, id);
  if (!row) throw new KodaError('tasks.not_found');
  return row;
}

export const keyOf = (n: number): string => `KODA-${n.toString()}`;

export const factsOf = (row: TaskRow): TaskFacts => ({
  id: row.id,
  key: keyOf(row.key_n),
  stateId: row.state_id,
  status: row.status,
  assigneeAgentId: row.assignee_agent_id,
});

interface Child {
  task_id: string;
}

/** The rows of one child table for a page of tasks, read with a single query (L17 §8). */
function children<R extends Child>(ctx: BoardCtx, ids: readonly string[], sql: string) {
  const rows = ctx.db.conn.prepare(sql).all(JSON.stringify(ids)) as R[];
  const byTask = new Map<string, R[]>();
  for (const row of rows) {
    const list = byTask.get(row.task_id);
    if (list) list.push(row);
    else byTask.set(row.task_id, [row]);
  }
  return (id: string): R[] => byTask.get(id) ?? [];
}

const IN_PAGE = 'task_id in (select value from json_each(?))';

/** Tasks as the client reads them, in the order of `rows`. `events` stays empty here. */
export function toTasks(ctx: BoardCtx, rows: readonly TaskRow[], detail: boolean): Task[] {
  if (rows.length === 0) return [];
  const ids = rows.map((row) => row.id);
  const labels = children<{ task_id: string; name: string }>(
    ctx,
    ids,
    `select task_id, name from task_labels where ${IN_PAGE} order by position, name`,
  );
  const subtasks = children<{ task_id: string; id: string; title: string; done: number }>(
    ctx,
    ids,
    `select task_id, id, title, done from task_subtasks where ${IN_PAGE} order by position, id`,
  );
  const links = children<{ task_id: string } & Task['links'][number]>(
    ctx,
    ids,
    `select task_id, id, kind, label, href from task_links where ${IN_PAGE} order by position, id`,
  );
  const facets = ctx.facets?.of(ids, detail);
  return rows.map((row) => ({
    id: row.id as Task['id'],
    key: keyOf(row.key_n),
    title: row.title,
    description: row.description,
    status: row.status,
    stateId: row.state_id as Task['stateId'],
    priority: row.priority,
    ...(row.assignee_agent_id === null
      ? {}
      : { assigneeAgentId: row.assignee_agent_id as NonNullable<Task['assigneeAgentId']> }),
    labels: labels(row.id).map((label) => label.name),
    ...(row.waiting_reason === null ? {} : { waitingReason: row.waiting_reason }),
    subtasks: subtasks(row.id).map(({ id, title, done }) => ({
      id: id as Task['subtasks'][number]['id'],
      title,
      done: done === 1,
    })),
    links: links(row.id).map(({ id, kind, label, href }) => ({ id, kind, label, href })),
    events: [] as TaskEvent[],
    source: row.source,
    ...(row.repo_id === null ? {} : { repoId: row.repo_id as NonNullable<Task['repoId']> }),
    ...facets?.get(row.id),
    version: row.version,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
    ...(row.due_at === null ? {} : { dueAt: toIso(row.due_at) }),
  }));
}
