import { Pencil } from 'lucide-react';
import { useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { Agent, Task } from '@/domain';
import { Button, IconButton } from '@/design-system/primitives';
import { useTasksStore } from '../store/tasks-store';
import { DrawerSection } from './DrawerSection';
import { MentionTextarea } from './MentionTextarea';
import { TaskDescription } from './TaskDescription';

export interface TaskDescriptionSectionProps {
  task: Task;
  agents: Agent[];
}

/** Description with an edit mode (markdown, `@` mentions); ⌘↵ saves, Esc cancels. */
export function TaskDescriptionSection({ task, agents }: TaskDescriptionSectionProps) {
  const { t } = useTranslation('tasks');
  const update = useTasksStore((state) => state.update);
  const [draft, setDraft] = useState<string | null>(null);

  const save = () => {
    if (draft !== null && draft !== task.description)
      update(task.id, { description: draft.trim() });
    setDraft(null);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      save();
    }
  };

  return (
    <DrawerSection
      title={t('fields.description')}
      actions={
        draft === null ? (
          <IconButton
            label={t('drawer.editDescription')}
            size="xs"
            onClick={() => setDraft(task.description)}
            className="opacity-0 group-focus-within/section:opacity-100 group-hover/section:opacity-100"
          >
            <Pencil strokeWidth={1.75} />
          </IconButton>
        ) : null
      }
    >
      {draft === null ? (
        <TaskDescription markdown={task.description} agents={agents} />
      ) : (
        <div className="flex flex-col gap-2">
          <MentionTextarea
            autoFocus
            value={draft}
            onValueChange={setDraft}
            agents={agents}
            onKeyDown={onKeyDown}
            onEscape={() => setDraft(null)}
            aria-label={t('fields.description')}
            placeholder={t('newTask.descriptionPlaceholder')}
            minRows={4}
            maxRows={16}
          />
          <div className="flex justify-end gap-1.5">
            <Button size="sm" variant="ghost" onClick={() => setDraft(null)}>
              {t('common:actions.cancel')}
            </Button>
            <Button size="sm" variant="primary" onClick={save}>
              {t('common:actions.save')}
            </Button>
          </div>
        </div>
      )}
    </DrawerSection>
  );
}
