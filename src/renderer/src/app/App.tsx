import { RouterProvider } from 'react-router';
import { Toaster, TooltipProvider } from '@/design-system/primitives';
import { PreferencesEffects } from '@/shared/preferences';
import { router } from './router';

export function App() {
  return (
    <TooltipProvider>
      <PreferencesEffects />
      <RouterProvider router={router} />
      <Toaster />
    </TooltipProvider>
  );
}
