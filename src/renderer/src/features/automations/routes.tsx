import type { RouteObject } from 'react-router';
import { AutomationsPage } from './components/AutomationsPage';

export const routes: RouteObject[] = [
  { path: 'automations', element: <AutomationsPage /> },
  { path: 'automations/:automationId', element: <AutomationsPage /> },
];
