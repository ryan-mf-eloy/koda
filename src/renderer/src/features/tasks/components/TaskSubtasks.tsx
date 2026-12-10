import { Plus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { Task } from '@/domain';
import { Checkbox, Progress } from '@/design-system/primitives';
import { cn } from '@/shared/lib/cn';
import { subtaskProgress } from '../lib/meta';
import { useTasksStore } from '../store/tasks-store';

export interface TaskSubtasksProps {
  task: Task;
}

/** Checklist with a progress bar and an inline "add" row. */
export function TaskSubtasks({ task }: TaskSubtasksProps) {
  const { t } = useTranslation('tasks');
  const toggle = useTasksStore((state) => state.toggleSubtask);
  const add = useTasksStore((state) => state.addSubtask);
  const [draft, setDraft] = useState('');
  const progress = subtaskProgress(task);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const title = draft.trim();
    if (!title) return;
    add(task.id, title);
    setDraft('');
  };

  return (
    <div className="flex flex-col gap-2">
      {progress.total > 0 ? (
        <div className="flex items-center gap-3">
          <Progress
            value={progress.done / progress.total}
            tone={progress.done === progress.total ? 'success' : 'accent'}
            size="sm"
            className="flex-1"
            aria-label={t('subtasks.progress', progress)}
          />
          <span className="text-xs text-fg-muted tabular">
            {progress.done}/{progress.total}
          </span>
        </div>
      ) : null}
      <ul className="flex flex-col">
        {task.subtasks.map((subtask) => (
          <li key={subtask.id} className="flex min-h-8 items-center rounded-md px-1 hover:bg-hover">
            <Checkbox
              checked={subtask.done}
              onCheckedChange={() => toggle(task.id, subtask.id)}
              label={
                <span
                  className={cn(subtask.done && 'text-fg-muted line-through decoration-fg-faint')}
                >
                  {subtask.title}
                </span>
              }
            />
          </li>
        ))}
      </ul>
      <form onSubmit={submit} className="flex items-center gap-2 px-1">
        <Plus strokeWidth={1.75} className="size-4 text-fg-faint" aria-hidden />
        <input
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder={t('subtasks.add')}
          aria-label={t('subtasks.add')}
          className="h-8 flex-1 bg-transparent text-sm text-fg outline-none placeholder:text-fg-faint"
        />
      </form>
    </div>
  );
}
