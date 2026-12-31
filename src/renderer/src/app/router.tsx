import { createHashRouter, Navigate } from 'react-router';
import { fullscreenRoutes, shellRoutes } from './registry';
import { ShownRoute } from './data/ShownRoute';
import { AppShell } from './shell/AppShell';

/** Hash routing keeps deep links working under Electron's file:// origin. */
export const router = createHashRouter([
  {
    element: <ShownRoute />,
    children: [
      {
        element: <AppShell />,
        children: [
          { index: true, element: <Navigate to="/home" replace /> },
          ...shellRoutes,
          { path: '*', element: <Navigate to="/home" replace /> },
        ],
      },
      ...fullscreenRoutes,
    ],
  },
]);
