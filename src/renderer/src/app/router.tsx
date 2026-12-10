import { createHashRouter, Navigate } from 'react-router';
import { fullscreenRoutes, shellRoutes } from './registry';
import { AppShell } from './shell/AppShell';

/** Hash routing keeps deep links working under Electron's file:// origin. */
export const router = createHashRouter([
  {
    element: <AppShell />,
    children: [
      { index: true, element: <Navigate to="/chat/launch" replace /> },
      ...shellRoutes,
      { path: '*', element: <Navigate to="/chat/launch" replace /> },
    ],
  },
  ...fullscreenRoutes,
]);
