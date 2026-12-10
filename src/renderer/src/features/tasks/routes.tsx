import type { RouteObject } from 'react-router';
import { TasksPage } from './components/TasksPage';
import { WorkflowPage } from './workflow/components/WorkflowPage';

/**
 * The drawer route renders the same page so the board stays behind the drawer. `tasks/workflow`
 * is a static segment, so it ranks above `tasks/:taskId`.
 */
export const routes: RouteObject[] = [
  { path: 'tasks', element: <TasksPage /> },
  { path: 'tasks/workflow', element: <WorkflowPage /> },
  { path: 'tasks/:taskId', element: <TasksPage /> },
];
