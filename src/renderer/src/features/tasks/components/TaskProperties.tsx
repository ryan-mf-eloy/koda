import { ArrowUpRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import type { Agent, Task } from '@/domain';
import { Combobox, DatePicker, IconButton, Select } from '@/design-system/primitives';
import { cn } from '@/shared/lib/cn';
import { roleLabel } from '@/shared/lib/role-label';
import { UNASSIGNED } from '../lib/filters';
import { priorities, statesOrBuiltin } from '../lib/meta';
import { useStateName } from '../lib/use-state-name';
import { stateOf } from '../lib/workflow';
import { useTasksStore } from '../store/tasks-store';
import { useWorkflowStore } from '../store/workflow-store';
import { AssigneeAvatar } from './AssigneeAvatar';
import { asOption } from './assignee-option';
import { LabelPicker } from './LabelPicker';
import { LabelTags } from './LabelTags';
import { PriorityIcon } from './PriorityIcon';
import { PropertyButton } from './PropertyButton';
import { StateGlyph } from './StateGlyph';
import { StatePicker } from './StatePicker';

export interface TaskPropertiesProps {
  task: Task;
  agents: Agent[];
}

function Row({
  label,
  htmlFor,
  children,
  className,
}: {
  label: string;
  htmlFor: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <>
      <label htmlFor={htmlFor} className="flex h-control-md items-center text-xs text-fg-muted">
        {label}
      </label>
      <div className={cn('min-w-0', className)}>{children}</div>
    </>
  );
}

const toDateInput = (iso?: string) => (iso ? iso.slice(0, 10) : '');

/** Status, assignee, priority, labels and due date — every one editable in place. */
export function TaskProperties({ task, agents }: TaskPropertiesProps) {
  const { t } = useTranslation('tasks');
  const update = useTasksStore((state) => state.update);
  const id = (field: string) => `task-${task.id}-${field}`;
  const navigate = useNavigate();
  const assignee = agents.find((agent) => agent.id === task.assigneeAgentId);
  const nameOf = useStateName();
  const state = stateOf(task, statesOrBuiltin(useWorkflowStore((store) => store.states)));

  return (
    <div className="grid grid-cols-[96px_minmax(0,1fr)] gap-x-3 gap-y-1.5">
      <Row label={t('fields.status')} htmlFor={id('status')}>
        <StatePicker
          value={state.id}
          onChange={(stateId) => update(task.id, { stateId })}
          trigger={
            <PropertyButton
              id={id('status')}
              aria-label={`${t('fields.status')}: ${nameOf(state)}`}
              className="w-full max-w-60"
            >
              <StateGlyph state={state} />
              <span className="truncate">{nameOf(state)}</span>
            </PropertyButton>
          }
        />
      </Row>
      <Row
        label={t('fields.assignee')}
        htmlFor={id('assignee')}
        className="flex items-center gap-1"
      >
        <Combobox
          id={id('assignee')}
          size="md"
          value={task.assigneeAgentId ?? UNASSIGNED}
          onValueChange={(value) =>
            update(task.id, { assigneeAgentId: value === UNASSIGNED ? undefined : value })
          }
          searchPlaceholder={t('fields.searchAgents')}
          options={[
            ...agents.map((agent) => ({
              value: agent.id,
              label: agent.name,
              description: roleLabel(agent.role),
              icon: <AssigneeAvatar {...asOption} agent={agent} size="md" />,
              triggerIcon: <AssigneeAvatar {...asOption} agent={agent} size="sm" />,
            })),
            {
              value: UNASSIGNED,
              label: t('unassigned'),
              icon: <AssigneeAvatar {...asOption} agent={undefined} size="md" />,
              triggerIcon: <AssigneeAvatar {...asOption} agent={undefined} size="sm" />,
            },
          ]}
          className="w-full max-w-60"
        />
        {assignee ? (
          <IconButton
            size="md"
            label={t('fields.openAgent', { name: assignee.name })}
            onClick={() => navigate(`/agents/${assignee.id}`)}
          >
            <ArrowUpRight strokeWidth={1.75} />
          </IconButton>
        ) : null}
      </Row>
      <Row label={t('fields.priority')} htmlFor={id('priority')}>
        <Select
          id={id('priority')}
          size="md"
          value={task.priority}
          onValueChange={(priority) => update(task.id, { priority })}
          options={priorities.map((priority) => ({
            value: priority,
            label: t(`priority.${priority}`),
            icon: <PriorityIcon priority={priority} />,
          }))}
          className="w-full max-w-60"
        />
      </Row>
      <Row label={t('fields.labels')} htmlFor={id('labels')}>
        <LabelPicker
          value={task.labels}
          onChange={(labels) => update(task.id, { labels })}
          trigger={
            <PropertyButton
              id={id('labels')}
              aria-label={`${t('fields.labels')}: ${task.labels.join(', ') || t('fields.addLabel')}`}
              className="h-auto min-h-control-md w-full max-w-80 py-1"
            >
              {task.labels.length > 0 ? (
                <LabelTags labels={task.labels} max={6} size="md" />
              ) : (
                <span className="text-fg-faint">{t('fields.addLabel')}</span>
              )}
            </PropertyButton>
          }
        />
      </Row>
      <Row label={t('fields.due')} htmlFor={id('due')}>
        <DatePicker
          id={id('due')}
          value={toDateInput(task.dueAt) || undefined}
          onValueChange={(day) =>
            update(task.id, {
              dueAt: day ? new Date(`${day}T18:00:00`).toISOString() : undefined,
            })
          }
          placeholder={t('fields.noDue')}
          labels={{
            previousMonth: t('common:calendar.previousMonth'),
            nextMonth: t('common:calendar.nextMonth'),
            today: t('common:calendar.today'),
            clear: t('common:calendar.clear'),
          }}
          className="w-full max-w-60"
        />
      </Row>
    </div>
  );
}
