import { useMemo } from 'react';
import { services, useResource } from '@/services';
import { useGitProfiles } from '@/shared/git-profiles';
import { profileAccountFaces, type ProfileAccountFace } from '../lib/pull-author';

/** Faces of the user's Git profile accounts by lower-case login, for author avatars. */
export function useProfileFaces(): Map<string, ProfileAccountFace> {
  const { profiles } = useGitProfiles();
  const integrations = useResource(() => services.integrations.list(), []);
  return useMemo(
    () => profileAccountFaces(profiles, integrations.data),
    [profiles, integrations.data],
  );
}
