import type { RouteObject } from 'react-router';
import { ProvidersPage } from './components/ProvidersPage';

export const routes: RouteObject[] = [{ path: 'providers', element: <ProvidersPage /> }];
