import type { RouteObject } from 'react-router';
import { CodePage } from './components/CodePage';

export const routes: RouteObject[] = [
  { path: 'code/:repoId', element: <CodePage /> },
  { path: 'code/:repoId/changes/:worktreeId', element: <CodePage /> },
  { path: 'code/:repoId/pulls', element: <CodePage /> },
  { path: 'code/:repoId/pulls/:number', element: <CodePage /> },
  { path: 'code/:repoId/issues', element: <CodePage /> },
  { path: 'code/:repoId/pipelines', element: <CodePage /> },
  { path: 'code/:repoId/pipelines/:pipelineId', element: <CodePage /> },
];
