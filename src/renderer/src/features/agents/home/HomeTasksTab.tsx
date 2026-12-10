import { ListChecks } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { Agent, Task } from '@/domain';
import { Button, EmptyState, SegmentedControl } from '@/design-system/primitives';
import { HomeTaskRow } from './HomeTaskRow';

export interface HomeTasksTabProps {
  agent: Agent;
  tasks: Task[];
}

type TaskFilter = 'open' | 'needs-you' | 'closed' | 'all';

const matches: Record<TaskFilter, (task: Task) => boolean> = {
  all: () => true,
  open: (task) => task.status !== 'done' && task.status !== 'cancelled',
  'needs-you': (task) => task.status === 'needs-you',
  closed: (task) => task.status === 'done' || task.status === 'cancelled',
};

export function HomeTasksTab({ agent, tasks }: HomeTasksTabProps) {
  const { t } = useTranslation('agents');
  const [filter, setFilter] = useState<TaskFilter>('open');
  const visible = tasks
    .filter(matches[filter])
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  return (
    <div className="flex flex-col gap-3">
      <SegmentedControl
        size="sm"
        fullWidth
        value={filter}
        onValueChange={setFilter}
        options={(['open', 'needs-you', 'closed', 'all'] as const).map((value) => ({
          value,
          label: t(`home.taskFilter.${value}`),
        }))}
      />
      {visible.length === 0 ? (
        <EmptyState
          size="sm"
          icon={<ListChecks strokeWidth={1.75} className="size-5" />}
          title={t('home.noTasksFilter')}
          description={t('home.noTasksHint', { name: agent.name })}
          action={
            <Button asChild size="sm" variant="secondary">
              <Link to="/tasks">{t('home.openTasks')}</Link>
            </Button>
          }
        />
      ) : (
        <div className="flex flex-col gap-0.5">
          {visible.map((task) => (
            <HomeTaskRow key={task.id} task={task} agentId={agent.id} />
          ))}
        </div>
      )}
    </div>
  );
}
