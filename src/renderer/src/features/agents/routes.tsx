import type { RouteObject } from 'react-router';
import { CreateAgentPage } from './create/CreateAgentPage';
import { AgentEditorPage } from './editor/AgentEditorPage';
import { AgentsPage } from './list/AgentsPage';
import { SkillsLibraryPage } from './skills/SkillsLibraryPage';

export const routes: RouteObject[] = [
  { path: 'agents', element: <AgentsPage /> },
  { path: 'agents/new', element: <CreateAgentPage /> },
  { path: 'agents/skills', element: <SkillsLibraryPage /> },
  { path: 'agents/:agentId', element: <AgentEditorPage /> },
];
