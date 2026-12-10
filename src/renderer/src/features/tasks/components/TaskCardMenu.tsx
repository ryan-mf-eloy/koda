import { ArrowRightLeft, Copy, ExternalLink, Ellipsis, Signal, CircleX } from 'lucide-react';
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
import { priorities, statesOrBuiltin } from '../lib/meta';
import { useStateName } from '../lib/use-state-name';
import { categories, defaultState, orderedStates, stateOf, statesIn } from '../lib/workflow';
import { useTasksStore } from '../store/tasks-store';
import { useWorkflowStore } from '../store/workflow-store';
import { PriorityIcon } from './PriorityIcon';
import { StateGlyph } from './StateGlyph';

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
  const nameOf = useStateName();
  const states = orderedStates(statesOrBuiltin(useWorkflowStore((store) => store.states)));
  const current = stateOf(task, states);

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
          <Ellipsis {...icon} />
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
          value={current.id}
          onValueChange={(stateId) => move(task.id, stateId, null)}
        >
          {categories.map((category) => {
            const group = statesIn(states, category);
            if (group.length === 0) return null;
            return (
              <div key={category} role="presentation">
                {states[0]?.category === category ? null : <MenuSeparator />}
                {group.length > 1 ? <MenuLabel>{t(`kind.${category}`)}</MenuLabel> : null}
                {group.map((state) => (
                  <MenuRadioItem key={state.id} value={state.id}>
                    <span className="flex items-center gap-2">
                      <StateGlyph state={state} />
                      {nameOf(state)}
                    </span>
                  </MenuRadioItem>
                ))}
              </div>
            );
          })}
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
      {current.category !== 'cancelled' ? (
        <>
          <MenuSeparator />
          <MenuItem
            tone="danger"
            icon={<CircleX {...icon} />}
            onSelect={() => move(task.id, defaultState(states, 'cancelled').id, null)}
          >
            {t('actions.cancelTask')}
          </MenuItem>
        </>
      ) : null}
    </Menu>
  );
}
