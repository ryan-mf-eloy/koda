import type { RouteObject } from 'react-router';
import { HomePage } from './components/HomePage';

export const routes: RouteObject[] = [{ path: 'home', element: <HomePage /> }];
