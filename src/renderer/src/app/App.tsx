import { RouterProvider } from 'react-router';
import { Toaster, TooltipProvider } from '@/design-system/primitives';
import { PreferencesEffects } from '@/shared/preferences';
import { ActivitySimulator } from './activity/ActivitySimulator';
import { GitProfilesLoader } from './git-profiles/GitProfilesLoader';
import { router } from './router';

export function App() {
  return (
    <TooltipProvider>
      <PreferencesEffects />
      <ActivitySimulator />
      <GitProfilesLoader />
      <RouterProvider router={router} />
      <Toaster />
    </TooltipProvider>
  );
}
