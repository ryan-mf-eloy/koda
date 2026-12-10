import { RouterProvider } from 'react-router';
import { PreferencesEffects } from '@/shared/preferences';
import { router } from './router';

export function App() {
  return (
    <>
      <PreferencesEffects />
      <RouterProvider router={router} />
    </>
  );
}
