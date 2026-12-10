import { useTranslation } from 'react-i18next';
import { brandLabel } from '@/design-system/brands';
import { MenuRadioGroup, MenuRadioItem } from '@/design-system/primitives';
import { authorLine } from '@/shared/git-profiles';
import type { GitProfileOption } from '../lib/git-profile-options';
import { GitProviderMark } from '@/design-system/brands';

export interface GitProfileOptionsProps {
  options: GitProfileOption[];
  value: string;
  onChoose: (profileId: string) => void;
}

/** The profiles a project can work as, as radio items; other services are disabled with the reason. */
export function GitProfileOptions({ options, value, onChoose }: GitProfileOptionsProps) {
  const { t } = useTranslation('code');
  return (
    <MenuRadioGroup value={value} onValueChange={onChoose}>
      {options.map(({ profile, blocked }) => (
        <MenuRadioItem
          key={profile.id}
          value={profile.id}
          disabled={Boolean(blocked)}
          description={
            blocked ? (
              <span className="text-fg-muted">
                {t('profile.blocked', {
                  service: brandLabel(blocked.provider),
                  host: brandLabel(blocked.host),
                })}
              </span>
            ) : (
              <span className="flex min-w-0 flex-col">
                <span className="truncate">{authorLine(profile)}</span>
                {profile.handle ? <span className="truncate">{profile.handle}</span> : null}
              </span>
            )
          }
        >
          <span className="flex items-center gap-2">
            <GitProviderMark provider={profile.provider} className="shrink-0 text-fg-muted" />
            <span className="truncate">{profile.label}</span>
            {profile.isDefault ? (
              <span className="text-xs text-fg-muted">{t('profile.default')}</span>
            ) : null}
          </span>
        </MenuRadioItem>
      ))}
    </MenuRadioGroup>
  );
}
