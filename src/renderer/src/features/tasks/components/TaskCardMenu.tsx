import { ArrowRightLeft, Copy, ExternalLink, MoreHorizontal, Signal, XCircle } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Task } from '@/domain';
import {
  IconButton,
  Kbd,
  Menu,
  MenuItem,
  MenuLabel,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuSub,
  toast,
} from '@/design-system/primitives';
import { cn } from '@/shared/lib/cn';
import { boardStatuses, priorities } from '../lib/meta';
import { useTasksStore } from '../store/tasks-store';
import { PriorityIcon } from './PriorityIcon';
import { TaskStatusGlyph } from './TaskStatusGlyph';

export interface TaskCardMenuProps {
  task: Task;
  /** Adds an "Open" item (cards); the drawer leaves it out. */
  onOpen?: () => void;
  className?: string;
}

const icon = { strokeWidth: 1.75 } as const;

/** Card `⋯` menu — also the keyboard alternative to drag and drop ("Move to ▸"). */
export function TaskCardMenu({ task, onOpen, className }: TaskCardMenuProps) {
  const { t } = useTranslation('tasks');
  const move = useTasksStore((state) => state.move);
  const update = useTasksStore((state) => state.update);

  const copyLink = () => {
    void navigator.clipboard?.writeText(`${location.origin}${location.pathname}#/tasks/${task.id}`);
    toast({ title: t('toast.linkCopied', { key: task.key }), tone: 'success' });
  };

  return (
    <Menu
      align="end"
      trigger={
        <IconButton
          label={t('card.menu', { key: task.key })}
          size="sm"
          data-no-drag
          className={cn('relative z-10', className)}
        >
          <MoreHorizontal {...icon} />
        </IconButton>
      }
    >
      {onOpen ? (
        <MenuItem icon={<ExternalLink {...icon} />} onSelect={onOpen}>
          {t('common:actions.open')}
        </MenuItem>
      ) : null}
      <MenuSub label={t('card.moveTo')} icon={<ArrowRightLeft {...icon} />}>
        <MenuRadioGroup
          value={task.status}
          onValueChange={(status) => move(task.id, status as Task['status'], null)}
        >
          {boardStatuses.map((status) => (
            <MenuRadioItem key={status} value={status}>
              <span className="flex items-center gap-2">
                <TaskStatusGlyph status={status} />
                {t(`status.${status}`)}
              </span>
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
        {onOpen ? (
          <>
            <MenuSeparator />
            <MenuLabel className="flex items-center gap-1.5 font-normal">
              <Kbd keys={['alt', 'left']} />
              <Kbd keys={['alt', 'right']} />
              {t('card.moveHint')}
            </MenuLabel>
          </>
        ) : null}
      </MenuSub>
      <MenuSub label={t('fields.priority')} icon={<Signal {...icon} />}>
        <MenuRadioGroup
          value={task.priority}
          onValueChange={(priority) => update(task.id, { priority: priority as Task['priority'] })}
        >
          {priorities.map((priority) => (
            <MenuRadioItem key={priority} value={priority}>
              <span className="flex items-center gap-2">
                <PriorityIcon priority={priority} />
                {t(`priority.${priority}`)}
              </span>
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuSub>
      <MenuItem icon={<Copy {...icon} />} onSelect={copyLink}>
        {t('actions.copyLink')}
      </MenuItem>
      {task.status !== 'cancelled' ? (
        <>
          <MenuSeparator />
          <MenuItem
            tone="danger"
            icon={<XCircle {...icon} />}
            onSelect={() => move(task.id, 'cancelled', null)}
          >
            {t('actions.cancelTask')}
          </MenuItem>
        </>
      ) : null}
    </Menu>
  );
}
