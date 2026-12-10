import { HardDrive, KeyRound, RotateCcw, Settings2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import type { Repo } from '@/domain';
import { BrandIcon, brandLabel } from '@/design-system/brands';
import {
  MenuItem,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuSub,
  toast,
} from '@/design-system/primitives';
import {
  assignedProfileId,
  isCompatible,
  profilesForHost,
  resolveRepoProfile,
  useGitProfiles,
  useGitProfilesStore,
} from '@/shared/git-profiles';

export interface GitProfileSubmenuProps {
  repo: Repo;
}

const icon = { strokeWidth: 1.75 } as const;

/** "Git profile ›" in a project's row menu: who agents in the project work as. */
export function GitProfileSubmenu({ repo }: GitProfileSubmenuProps) {
  const { t } = useTranslation('sidebar');
  const navigate = useNavigate();
  const { profiles } = useGitProfiles();
  const byRepo = useGitProfilesStore((state) => state.byRepo);
  const { profile: current, inherited } = resolveRepoProfile(
    profiles,
    assignedProfileId(repo, byRepo),
  );
  const fallback = profiles.find((profile) => profile.isDefault);
  const project = `${repo.owner}/${repo.name}`;

  const choose = (profileId: string | null) => {
    const store = useGitProfilesStore.getState();
    const snapshot = { profiles: store.profiles, byRepo: store.byRepo };
    store.assign(repo.id, profileId);
    const label = resolveRepoProfile(store.profiles, profileId).profile?.label ?? '';
    toast({
      title: profileId
        ? t('gitProfile.nowUses', { project, label })
        : t('gitProfile.nowFollows', { project, label }),
      action: {
        label: t('common:actions.undo'),
        onClick: () => useGitProfilesStore.getState().restore(snapshot),
      },
    });
  };

  return (
    <MenuSub label={t('gitProfile.label')} icon={<KeyRound {...icon} />}>
      {profiles.length ? (
        <MenuRadioGroup value={current?.id ?? ''} onValueChange={choose}>
          {profilesForHost(profiles, repo.host).map((profile) => {
            const usable = isCompatible(profile.provider, repo.host);
            return (
              <MenuRadioItem
                key={profile.id}
                value={profile.id}
                disabled={!usable}
                description={
                  usable ? (
                    profile.handle
                  ) : (
                    <span className="text-fg-muted">
                      {t('gitProfile.blocked', {
                        service: brandLabel(profile.provider),
                        host: brandLabel(repo.host),
                      })}
                    </span>
                  )
                }
              >
                <span className="flex items-center gap-2">
                  {profile.provider === 'local' ? (
                    <HardDrive aria-hidden {...icon} className="size-3.5 shrink-0 text-fg-muted" />
                  ) : (
                    <BrandIcon
                      brand={profile.provider}
                      size={14}
                      label={null}
                      className="shrink-0 text-fg-muted"
                    />
                  )}
                  <span className="truncate">{profile.label}</span>
                  {profile.isDefault ? (
                    <span className="text-xs text-fg-muted">{t('gitProfile.default')}</span>
                  ) : null}
                </span>
              </MenuRadioItem>
            );
          })}
        </MenuRadioGroup>
      ) : null}
      {!inherited && fallback ? (
        <MenuItem icon={<RotateCcw {...icon} />} onSelect={() => choose(null)}>
          {t('gitProfile.useDefault')}
        </MenuItem>
      ) : null}
      {profiles.length ? <MenuSeparator /> : null}
      <MenuItem icon={<Settings2 {...icon} />} onSelect={() => navigate('/settings/git')}>
        {profiles.length ? t('gitProfile.manage') : t('gitProfile.add')}
      </MenuItem>
    </MenuSub>
  );
}
