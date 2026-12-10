import type { RouteObject } from 'react-router';
import { TasksPage } from './components/TasksPage';

export const routes: RouteObject[] = [
  { path: 'tasks', element: <TasksPage /> },
  { path: 'tasks/:taskId', element: <TasksPage /> },
];
