import type { RouteObject } from 'react-router';
import { TasksPage } from './components/TasksPage';

/** The drawer route renders the same page so the board stays behind the drawer. */
export const routes: RouteObject[] = [
  { path: 'tasks', element: <TasksPage /> },
  { path: 'tasks/:taskId', element: <TasksPage /> },
];
