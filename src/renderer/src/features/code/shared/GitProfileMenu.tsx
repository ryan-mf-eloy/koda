import { RotateCcw, Settings2 } from 'lucide-react';
import type { ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import type { Repo } from '@/domain';
import { Menu, MenuItem, MenuLabel, MenuSeparator } from '@/design-system/primitives';
import { useGitProfilePicker } from '../hooks/use-git-profile-picker';
import { GitProfileOptions } from './GitProfileOptions';

export interface GitProfileMenuProps {
  repo: Repo;
  /** The button that opens the picker. */
  trigger: ReactElement;
  side?: 'top' | 'bottom';
  align?: 'start' | 'end';
}

/** Picks the Git profile agents use in a project: its own choice or the default. */
export function GitProfileMenu({ repo, trigger, side, align = 'end' }: GitProfileMenuProps) {
  const { t } = useTranslation('code');
  const navigate = useNavigate();
  const { options, value, inherited, choose } = useGitProfilePicker(repo);
  const fallback = options.find((option) => option.profile.isDefault)?.profile;
  return (
    <Menu trigger={trigger} side={side} align={align} contentClassName="w-80">
      <MenuLabel>{t('profile.title')}</MenuLabel>
      <GitProfileOptions options={options} value={value} onChoose={choose} />
      {!inherited && fallback ? (
        <MenuItem icon={<RotateCcw strokeWidth={1.75} />} onSelect={() => choose(null)}>
          {t('profile.useDefault')}
          <span className="text-fg-muted"> · {fallback.label}</span>
        </MenuItem>
      ) : null}
      <MenuSeparator />
      <MenuItem icon={<Settings2 strokeWidth={1.75} />} onSelect={() => navigate('/settings/git')}>
        {t('profile.manage')}
      </MenuItem>
    </Menu>
  );
}
