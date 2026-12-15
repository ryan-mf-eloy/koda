import { useEffect } from 'react';
import { isLegacyUnavailable, services } from '@/services';
import { useGitProfilesStore } from '@/shared/git-profiles';

/** Loads the user's Git profiles into the shared store once, at app start. Renders nothing. */
export function GitProfilesLoader() {
  useEffect(() => {
    let cancelled = false;
    void services.code.gitProfiles().then(
      (profiles) => {
        if (!cancelled) useGitProfilesStore.getState().seed(profiles);
      },
      (error: unknown) => {
        // Desktop: no Git profiles on the Core yet; the settings say so (never a spinner).
        if (!isLegacyUnavailable(error)) throw error;
        if (!cancelled) useGitProfilesStore.getState().markUnavailable();
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);
  return null;
}
