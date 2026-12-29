import type { WorkServices } from '@koda/contracts/rpc/connection-service';
import type { WorkEvents } from '../../db';
import type { WorkTools } from '../../tools';
import type { BoardCtx, TaskBoardDeps } from './context';
import type { TaskRunHooks } from './ports';
import { consumeRules } from './rules';
import { taskServices } from './service';
import { taskTools } from './tools';
import { workflowServices } from './workflow';

/** Tasks, their history and the workflow that moves them (L17). It starts no run. */
export type { TaskBoardDeps } from './context';
export type * from './ports';

export interface TaskBoard {
  services: Pick<WorkServices, 'tasks' | 'workflow'>;
  tools: Pick<WorkTools, 'task_create' | 'task_update' | 'task_comment' | 'task_list' | 'task_get'>;
  /** Registers the consumer `task-rules`; call it before the events start. */
  follow(events: WorkEvents): void;
  /** Connects the module that starts and stops runs of a task. There is one. */
  attachRuns(hooks: TaskRunHooks): void;
}

export function createTaskBoard(deps: TaskBoardDeps): TaskBoard {
  const ctx: BoardCtx = { ...deps, runHooks: undefined };
  return {
    services: { tasks: taskServices(ctx), workflow: workflowServices(ctx) },
    tools: taskTools(ctx),
    follow: (events) => consumeRules(ctx, events),
    attachRuns(hooks) {
      ctx.runHooks = hooks;
    },
  };
}
