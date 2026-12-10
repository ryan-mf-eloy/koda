import type { RouteObject } from 'react-router';
import { SettingsPage } from './components/SettingsPage';

export const routes: RouteObject[] = [
  { path: 'settings', element: <SettingsPage /> },
  { path: 'settings/:section', element: <SettingsPage /> },
];
