import { Copy, MoreHorizontal, Pencil, Play, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import type { Automation } from '@/domain';
import {
  ConfirmDialog,
  IconButton,
  Menu,
  MenuItem,
  MenuSeparator,
  toast,
} from '@/design-system/primitives';
import { useAutomationsStore } from '../store/automations-store';

export interface AutomationMenuProps {
  automation: Automation;
  /** Leave out "Edit" on the detail page. */
  showEdit?: boolean;
  className?: string;
}

const icon = { strokeWidth: 1.75 } as const;

/** `⋯`: Run now, Edit, Duplicate, Delete (with confirmation). */
export function AutomationMenu({ automation, showEdit = true, className }: AutomationMenuProps) {
  const { t } = useTranslation('automations');
  const navigate = useNavigate();
  const runNow = useAutomationsStore((state) => state.runNow);
  const duplicate = useAutomationsStore((state) => state.duplicate);
  const remove = useAutomationsStore((state) => state.remove);
  const [confirming, setConfirming] = useState(false);
  const running = automation.runs.some((run) => run.status === 'running');

  const run = () => {
    if (runNow(automation.id)) toast({ title: t('toast.runStarted', { name: automation.name }) });
  };

  const copy = () => {
    const created = duplicate(automation.id, t('toast.copyName', { name: automation.name }));
    if (created) {
      toast({
        title: t('toast.duplicated', { name: created.name }),
        tone: 'success',
        action: {
          label: t('common:actions.open'),
          onClick: () => navigate(`/automations/${created.id}`),
        },
      });
    }
  };

  const destroy = () => {
    remove(automation.id);
    toast({ title: t('toast.deleted', { name: automation.name }) });
    navigate('/automations');
  };

  return (
    <>
      <Menu
        align="end"
        trigger={
          <IconButton
            label={t('row.menu', { name: automation.name })}
            size="sm"
            className={className}
          >
            <MoreHorizontal {...icon} />
          </IconButton>
        }
      >
        <MenuItem icon={<Play {...icon} />} onSelect={run} disabled={running}>
          {t('menu.runNow')}
        </MenuItem>
        {showEdit ? (
          <MenuItem
            icon={<Pencil {...icon} />}
            onSelect={() => navigate(`/automations/${automation.id}`)}
          >
            {t('menu.edit')}
          </MenuItem>
        ) : null}
        <MenuItem icon={<Copy {...icon} />} onSelect={copy}>
          {t('menu.duplicate')}
        </MenuItem>
        <MenuSeparator />
        <MenuItem tone="danger" icon={<Trash2 {...icon} />} onSelect={() => setConfirming(true)}>
          {t('menu.delete')}
        </MenuItem>
      </Menu>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={t('confirmDelete.title', { name: automation.name })}
        description={t('confirmDelete.description')}
        confirmLabel={t('confirmDelete.confirm')}
        cancelLabel={t('common:actions.cancel')}
        tone="danger"
        onConfirm={destroy}
      />
    </>
  );
}
