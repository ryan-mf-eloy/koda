import { Bot, FolderPlus, Hash, ListPlus, MessageSquarePlus, Plus, Workflow } from 'lucide-react';
import type { ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { IconButton, Menu, MenuItem, MenuSeparator } from '@/design-system/primitives';
import { useLayout } from '@/shared/layout';
import { useCreateDialog } from '../lib/create-dialog-store';

export interface AddMenuProps {
  /** Custom trigger (the rail uses its own); defaults to a small `+` icon button. */
  trigger?: ReactElement;
  side?: 'bottom' | 'right';
}

const icon = { strokeWidth: 1.75 } as const;

/** The sidebar `+` menu: create a chat, agent, channel, task, automation or project. */
export function AddMenu({ trigger, side = 'bottom' }: AddMenuProps) {
  const { t } = useTranslation('sidebar');
  const navigate = useNavigate();
  const setSearchOpen = useLayout((state) => state.setSearchOpen);
  const openDialog = useCreateDialog((state) => state.open);

  return (
    <Menu
      side={side}
      align={side === 'bottom' ? 'end' : 'start'}
      contentClassName="min-w-52"
      trigger={
        trigger ?? (
          <IconButton label={t('create')} variant="secondary" size="lg">
            <Plus strokeWidth={1.75} />
          </IconButton>
        )
      }
    >
      <MenuItem
        icon={<MessageSquarePlus {...icon} />}
        kbd={['mod', 'N']}
        onSelect={() => setSearchOpen(true)}
      >
        {t('new.chat')}
      </MenuItem>
      <MenuItem icon={<Bot {...icon} />} onSelect={() => navigate('/agents/new')}>
        {t('new.agent')}
      </MenuItem>
      <MenuItem icon={<Hash {...icon} />} onSelect={() => openDialog('channel')}>
        {t('new.channel')}
      </MenuItem>
      <MenuSeparator />
      <MenuItem icon={<ListPlus {...icon} />} onSelect={() => navigate('/tasks?new=1')}>
        {t('new.task')}
      </MenuItem>
      <MenuItem icon={<Workflow {...icon} />} onSelect={() => navigate('/automations?new=1')}>
        {t('new.automation')}
      </MenuItem>
      <MenuSeparator />
      <MenuItem icon={<FolderPlus {...icon} />} onSelect={() => openDialog('project')}>
        {t('new.project')}
      </MenuItem>
    </Menu>
  );
}
