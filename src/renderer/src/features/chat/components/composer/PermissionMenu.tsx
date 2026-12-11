import { ChevronDown } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { permissionModeIcons } from '@/design-system/icons';
import { Button, Menu, MenuLabel, MenuRadioGroup, MenuRadioItem } from '@/design-system/primitives';
import type { PermissionMode } from '@/domain';
import { cn } from '@/shared/lib/cn';

const modes: PermissionMode[] = ['ask', 'auto-edit', 'full-access', 'plan'];

export interface PermissionMenuProps {
  value: PermissionMode;
  onChange: (mode: PermissionMode) => void;
}

/** What the agent may do without asking. The default (ask) shows only its icon; full access is amber. */
export function PermissionMenu({ value, onChange }: PermissionMenuProps) {
  const { t } = useTranslation('chat');
  const Icon = permissionModeIcons[value];
  const full = value === 'full-access';
  return (
    <Menu
      side="top"
      trigger={
        <Button
          variant="ghost"
          size="md"
          aria-label={t('composer.permission', { mode: t(`common:permission.${value}`) })}
          className={cn('shrink-0 px-2', full && 'text-warning hover:text-warning')}
          icon={<Icon strokeWidth={1.75} className="size-3.5" />}
          iconRight={<ChevronDown strokeWidth={1.75} className="size-3 opacity-60" />}
        >
          {value === 'ask' ? null : (
            // The mode name drops out on a narrow composer; the icon and the label stay.
            <span className="hidden @lg:inline">{t(`common:permission.${value}`)}</span>
          )}
        </Button>
      }
      contentClassName="w-72"
    >
      <MenuLabel>{t('composer.permissionTitle')}</MenuLabel>
      <MenuRadioGroup value={value} onValueChange={(next) => onChange(next as PermissionMode)}>
        {modes.map((mode) => {
          const ModeIcon = permissionModeIcons[mode];
          return (
            <MenuRadioItem
              key={mode}
              value={mode}
              icon={<ModeIcon />}
              description={t(`composer.permissionHint.${mode}`)}
              className={mode === 'full-access' ? 'text-warning' : undefined}
            >
              {t(`common:permission.${mode}`)}
            </MenuRadioItem>
          );
        })}
      </MenuRadioGroup>
    </Menu>
  );
}
