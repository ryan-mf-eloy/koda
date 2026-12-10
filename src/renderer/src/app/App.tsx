import { RouterProvider } from 'react-router';
import { Toaster, TooltipProvider } from '@/design-system/primitives';
import { PreferencesEffects } from '@/shared/preferences';
import { ActivitySimulator } from './activity/ActivitySimulator';
import { router } from './router';

export function App() {
  return (
    <TooltipProvider>
      <PreferencesEffects />
      <ActivitySimulator />
      <RouterProvider router={router} />
      <Toaster />
    </TooltipProvider>
  );
}
