import { useEffect } from 'react';
import { services } from '@/services';
import { useGitProfilesStore } from '@/shared/git-profiles';

/** Loads the user's Git profiles into the shared store once, at app start. Renders nothing. */
export function GitProfilesLoader() {
  useEffect(() => {
    let cancelled = false;
    void services.code.gitProfiles().then((profiles) => {
      if (!cancelled) useGitProfilesStore.getState().seed(profiles);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return null;
}
