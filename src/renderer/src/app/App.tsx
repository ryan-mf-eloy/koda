import { RouterProvider } from 'react-router';
import { Toaster, TooltipProvider } from '@/design-system/primitives';
import { DataLayerProvider, getDataLayer } from '@/services';
import { PreferencesEffects } from '@/shared/preferences';
import { AgentsLiveFeed } from './data/AgentsLiveFeed';
import { ReconnectingBanner } from './data/ReconnectingBanner';
import { GitProfilesLoader } from './git-profiles/GitProfilesLoader';
import { router } from './router';

export function App() {
  return (
    <DataLayerProvider layer={getDataLayer()}>
      <TooltipProvider>
        <PreferencesEffects />
        <AgentsLiveFeed />
        <GitProfilesLoader />
        <RouterProvider router={router} />
        <ReconnectingBanner />
        <Toaster />
      </TooltipProvider>
    </DataLayerProvider>
  );
}
