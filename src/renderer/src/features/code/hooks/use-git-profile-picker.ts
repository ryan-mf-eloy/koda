import { useTranslation } from 'react-i18next';
import type { ID, Repo } from '@/domain';
import { toast } from '@/design-system/primitives';
import { assignedProfileId, useGitProfiles, useGitProfilesStore } from '@/shared/git-profiles';
import { gitProfileChoice } from '../lib/git-profile-options';

/** A project's Git profile options and the action that picks one, with an undo toast. */
export function useGitProfilePicker(
  repo: Pick<Repo, 'id' | 'owner' | 'name' | 'host' | 'gitProfileId'>,
) {
  const { t } = useTranslation('code');
  const { profiles } = useGitProfiles();
  const byRepo = useGitProfilesStore((state) => state.byRepo);
  const choice = gitProfileChoice(profiles, repo.host, assignedProfileId(repo, byRepo));

  const choose = (profileId: ID | null) => {
    const store = useGitProfilesStore.getState();
    const snapshot = { profiles: store.profiles, byRepo: store.byRepo };
    store.assign(repo.id, profileId);
    const after = gitProfileChoice(store.profiles, repo.host, profileId);
    const label = after.options.find((option) => option.checked)?.profile.label ?? '';
    const project = `${repo.owner}/${repo.name}`;
    toast({
      title: profileId
        ? t('profile.nowUses', { project, label })
        : t('profile.nowFollows', { project, label }),
      action: {
        label: t('common:actions.undo'),
        onClick: () => useGitProfilesStore.getState().restore(snapshot),
      },
    });
  };

  return { ...choice, choose };
}
