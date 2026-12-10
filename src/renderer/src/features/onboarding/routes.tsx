import type { RouteObject } from 'react-router';
import { OnboardingPage } from './components/OnboardingPage';

export const routes: RouteObject[] = [{ path: 'welcome', element: <OnboardingPage /> }];
