import type { RouteObject } from 'react-router';
import { ChangesPage } from './changes/ChangesPage';
import { ProjectsPage } from './projects/ProjectsPage';
import { CodeIndexRedirect } from './shared/CodeIndexRedirect';
import { IssuesPage } from './issues/IssuesPage';
import { PipelineDetailPage } from './pipelines/PipelineDetailPage';
import { PipelinesPage } from './pipelines/PipelinesPage';
import { PullDetailPage } from './pulls/PullDetailPage';
import { PullsPage } from './pulls/PullsPage';
import { TerminalPage } from './terminal/TerminalPage';

export const routes: RouteObject[] = [
  { path: 'code', element: <ProjectsPage /> },
  { path: 'code/:repoId', element: <CodeIndexRedirect /> },
  { path: 'code/:repoId/changes/:worktreeId', element: <ChangesPage /> },
  { path: 'code/:repoId/pulls', element: <PullsPage /> },
  { path: 'code/:repoId/pulls/:number', element: <PullDetailPage /> },
  { path: 'code/:repoId/issues', element: <IssuesPage /> },
  { path: 'code/:repoId/pipelines', element: <PipelinesPage /> },
  { path: 'code/:repoId/pipelines/:pipelineId', element: <PipelineDetailPage /> },
  { path: 'code/:repoId/terminal', element: <TerminalPage /> },
];
