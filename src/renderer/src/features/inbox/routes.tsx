import type { RouteObject } from 'react-router';
import { InboxPage } from './components/InboxPage';

export const routes: RouteObject[] = [{ path: 'inbox', element: <InboxPage /> }];
