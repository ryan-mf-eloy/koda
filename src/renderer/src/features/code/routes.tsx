import type { RouteObject } from 'react-router';
import { ChangesPage } from './components/changes/ChangesPage';
import { CodeIndexRedirect } from './components/CodeIndexRedirect';
import { IssuesPage } from './components/issues/IssuesPage';
import { PipelineDetailPage } from './components/pipelines/PipelineDetailPage';
import { PipelinesPage } from './components/pipelines/PipelinesPage';
import { PullDetailPage } from './components/pulls/PullDetailPage';
import { PullsPage } from './components/pulls/PullsPage';
import { TerminalPage } from './components/terminal/TerminalPage';

export const routes: RouteObject[] = [
  { path: 'code/:repoId', element: <CodeIndexRedirect /> },
  { path: 'code/:repoId/changes/:worktreeId', element: <ChangesPage /> },
  { path: 'code/:repoId/pulls', element: <PullsPage /> },
  { path: 'code/:repoId/pulls/:number', element: <PullDetailPage /> },
  { path: 'code/:repoId/issues', element: <IssuesPage /> },
  { path: 'code/:repoId/pipelines', element: <PipelinesPage /> },
  { path: 'code/:repoId/pipelines/:pipelineId', element: <PipelineDetailPage /> },
  { path: 'code/:repoId/terminal', element: <TerminalPage /> },
];
