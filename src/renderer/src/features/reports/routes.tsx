import type { RouteObject } from 'react-router';
import { ReportsPage } from './components/ReportsPage';

export const routes: RouteObject[] = [{ path: 'reports', element: <ReportsPage /> }];
