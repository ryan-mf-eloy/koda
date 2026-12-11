import { RouterProvider } from 'react-router';
import { Toaster, TooltipProvider } from '@/design-system/primitives';
import { DataLayerProvider, getDataLayer } from '@/services';
import { PreferencesEffects } from '@/shared/preferences';
import { ActivitySimulator } from './activity/ActivitySimulator';
import { ReconnectingBanner } from './data/ReconnectingBanner';
import { GitProfilesLoader } from './git-profiles/GitProfilesLoader';
import { router } from './router';

export function App() {
  return (
    <DataLayerProvider layer={getDataLayer()}>
      <TooltipProvider>
        <PreferencesEffects />
        <ActivitySimulator />
        <GitProfilesLoader />
        <RouterProvider router={router} />
        <ReconnectingBanner />
        <Toaster />
      </TooltipProvider>
    </DataLayerProvider>
  );
}
