import type { Task } from '@koda/contracts/entities/tasks';
import { KodaError } from '../../kernel';
import { WORK_TOOL_LIMITS, type ToolResult, type WorkTools } from '../../tools';
import { applyChange } from './change';
import { addComment } from './comments';
import { agentWriter, type BoardCtx } from './context';
import { createTask } from './create';
import { editSubtasks, replaceSubtasks } from './parts';
import type { RunFacts } from './ports';
import { listTasks, taskDetail } from './queries';
import { requireTask, type TaskRow } from './rows';
import { assignable } from './service';
import { requireState } from './states';

/** What a model may do to the board (L17 §3.4). A refusal is `guardrail.denied`. */

const LIST_PAGE = 50;

const denied = (reason: string): KodaError =>
  new KodaError('guardrail.denied', { params: { reason } });

const orNull = (iso: string | null): number | null => (iso === null ? null : Date.parse(iso));

/**
 * Only a hand-off of the caller's own task, or the lead's answer about the task it routes, may name
 * another agent (R55): text inside a task cannot put work on an agent elsewhere.
 */
function mayAssign(run: RunFacts, task: TaskRow): boolean {
  return task.assignee_agent_id === run.agentId || run.routesTaskId === task.id;
}

const summary = (task: Task) => ({
  task_id: task.id,
  key: task.key,
  title: task.title,
  state_id: task.stateId,
  status: task.status,
  priority: task.priority,
  assignee_agent_id: task.assigneeAgentId ?? null,
  labels: task.labels,
  due_at: task.dueAt ?? null,
  source: task.source,
});

export function taskTools(ctx: BoardCtx) {
  const runOf = (runId: string): RunFacts => {
    const run = ctx.runs.facts(runId);
    if (!run) throw new KodaError('tool.unavailable');
    return run;
  };
  /** Words from a tracker or from a run that read untrusted text make the reader careful too. */
  const result = (output: unknown, tool: string, tasks: readonly Task[]): ToolResult => {
    const tainted = ctx.db.conn.prepare(
      `select 1 from tasks where id in (select value from json_each(?))
          and (origin_tainted = 1 or source <> 'koda')`,
    );
    const marked = tainted.get(JSON.stringify(tasks.map((task) => task.id))) !== undefined;
    return { output, untrusted: marked ? { source: tool, origin: 'task' } : null };
  };

  return {
    task_create: {
      execute: async (input, call) => {
        const run = runOf(call.runId);
        const task = ctx.db.write((tx) => {
          if (run.chainDepth + 1 > ctx.maxChainDepth()) throw new KodaError('tasks.chain_limit');
          if (ctx.runs.tasksCreated(run.runId) >= WORK_TOOL_LIMITS.tasksCreatedPerRun)
            throw denied('task_limit');
          return createTask(
            ctx,
            tx,
            {
              title: input.title,
              description: input.description,
              priority: input.priority,
              labels: input.labels,
              assignee: assignable(ctx, input.assignee_agent_id ?? null),
              ...(input.due_at === undefined ? {} : { dueAt: Date.parse(input.due_at) }),
            },
            agentWriter(run),
          );
        });
        return {
          output: { task_id: task.id, key: `KODA-${task.key_n.toString()}` },
          blocks: [{ type: 'task', taskId: task.id }],
        };
      },
    },
    task_update: {
      execute: async (input, call) => {
        const run = runOf(call.runId);
        const writer = agentWriter(run);
        ctx.db.write((tx) => {
          const task = requireTask(tx, input.task_id);
          const { assignee_agent_id: agent, waiting_reason: reason } = input;
          if (agent !== undefined && !mayAssign(run, task)) throw denied('assignee');
          const state = input.state_id === undefined ? undefined : requireState(tx, input.state_id);
          const waits = state?.category === 'needs-you';
          if (waits !== (reason !== undefined)) throw denied('waiting_reason');
          const { subtasks } = input;
          const row = subtasks
            ? editSubtasks(ctx, tx, task.id, writer, (rows) => replaceSubtasks(ctx, rows, subtasks))
            : task;
          applyChange(
            ctx,
            tx,
            row,
            {
              title: input.title,
              description: input.description,
              priority: input.priority,
              labels: input.labels,
              waitingReason: reason,
              ...(input.due_at === undefined ? {} : { dueAt: orNull(input.due_at) }),
              ...(agent === undefined
                ? {}
                : { assignee: assignable(ctx, agent, task.assignee_agent_id) }),
              ...(state ? { move: { state, cause: 'move' as const } } : {}),
            },
            writer,
          );
        });
        return { output: { task_id: input.task_id } };
      },
    },
    task_comment: {
      execute: async (input, call) => {
        const writer = agentWriter(runOf(call.runId));
        const event = ctx.db.write((tx) =>
          addComment(ctx, tx, { taskId: input.task_id, text: input.text }, writer),
        );
        return { output: { event_id: event.id } };
      },
    },
    task_list: {
      execute: async ({ filter = {}, cursor }) => {
        const page = listTasks(ctx, {
          filters: {
            states: filter.state_ids,
            assignees: filter.assignee_agent_ids,
            priorities: filter.priorities,
            labels: filter.labels,
          },
          query: filter.query,
          cursor,
          limit: LIST_PAGE,
        });
        return result(
          { tasks: page.items.map(summary), next_cursor: page.nextCursor },
          'task_list',
          page.items,
        );
      },
    },
    task_get: {
      execute: async ({ task_id }) => {
        const task = taskDetail(ctx, task_id);
        return result(
          {
            ...summary(task),
            description: task.description,
            waiting_reason: task.waitingReason ?? null,
            subtasks: task.subtasks,
            links: task.links.map(({ kind, label, href }) => ({ kind, label, href })),
            history: task.events.map(({ at, actor, code, text }) => ({
              at,
              actor,
              code,
              ...(text ? { text } : {}),
            })),
          },
          'task_get',
          [task],
        );
      },
    },
  } satisfies WorkTools;
}
