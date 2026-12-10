import type { RouteObject } from 'react-router';
import { CreateAgentPage } from './create/CreateAgentPage';
import { AgentEditorPage } from './editor/AgentEditorPage';
import { AgentsPage } from './list/AgentsPage';

export const routes: RouteObject[] = [
  { path: 'agents', element: <AgentsPage /> },
  { path: 'agents/new', element: <CreateAgentPage /> },
  { path: 'agents/:agentId', element: <AgentEditorPage /> },
];
