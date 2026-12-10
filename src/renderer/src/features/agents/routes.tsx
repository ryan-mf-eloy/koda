import type { RouteObject } from 'react-router';
import { AgentsPage } from './components/AgentsPage';

export const routes: RouteObject[] = [
  { path: 'agents', element: <AgentsPage /> },
  { path: 'agents/new', element: <AgentsPage /> },
  { path: 'agents/:agentId', element: <AgentsPage /> },
];
