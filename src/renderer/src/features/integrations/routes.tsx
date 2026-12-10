import type { RouteObject } from 'react-router';
import { IntegrationsPage } from './components/IntegrationsPage';

export const routes: RouteObject[] = [{ path: 'integrations', element: <IntegrationsPage /> }];
