import { Play } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import type { Agent, TaskPriority } from '@/domain';
import { conceptIcons, ICON_STROKE } from '@/design-system/icons';
import { Button, Combobox, Dialog, Field, Input, Select, toast } from '@/design-system/primitives';
import { useTimeouts } from '@/shared/hooks/use-timeouts';
import { roleLabel } from '@/shared/lib/role-label';
import { UNASSIGNED } from '../lib/filters';
import { pickAssignee, priorities, statesOrBuiltin } from '../lib/meta';
import { useStateName } from '../lib/use-state-name';
import { closedCategories, defaultState } from '../lib/workflow';
import { useTasksStore } from '../store/tasks-store';
import { useTasksView } from '../store/view-store';
import { useWorkflowStore } from '../store/workflow-store';
import { AssigneeAvatar } from './AssigneeAvatar';
import { asOption } from './assignee-option';
import { LabelPicker } from './LabelPicker';
import { LabelTags } from './LabelTags';
import { MentionTextarea } from './MentionTextarea';
import { PriorityIcon } from './PriorityIcon';
import { PropertyButton } from './PropertyButton';
import { StateGlyph } from './StateGlyph';
import { TaskRuntime } from './TaskRuntime';
import { StatePicker } from './StatePicker';

export interface NewTaskDialogProps {
  agents: Agent[];
}

const AUTO = 'auto';
const AgentIcon = conceptIcons.agent;
const formId = 'new-task-form';

/**
 * Title, description (with `@` mentions), assignee ("Let Nova decide"), priority, status and
 * labels → Create / Create and start.
 */
export function NewTaskDialog({ agents }: NewTaskDialogProps) {
  const { t } = useTranslation('tasks');
  const navigate = useNavigate();
  const open = useTasksView((state) => state.newTaskOpen);
  const columnStateId = useTasksView((state) => state.newTaskStateId);
  const states = statesOrBuiltin(useWorkflowStore((state) => state.states));
  const nameOf = useStateName();
  const setOpen = useTasksView((state) => state.setNewTaskOpen);
  const add = useTasksStore((state) => state.add);
  const update = useTasksStore((state) => state.update);
  const { later } = useTimeouts();

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [assignee, setAssignee] = useState<string>(AUTO);
  const [priority, setPriority] = useState<TaskPriority>('medium');
  const [labels, setLabels] = useState<string[]>([]);
  const [touched, setTouched] = useState(false);
  // The column's state until someone picks another one; closed states start as Planned.
  const [pickedState, setPickedState] = useState<string | null>(null);
  const column = states.find((state) => state.id === columnStateId);
  const initial =
    column && !closedCategories.has(column.category) ? column : defaultState(states, 'planned');
  const assigned = agents.find((agent) => agent.id === assignee);
  const chosen = states.find((state) => state.id === pickedState) ?? initial;

  const reset = () => {
    setTitle('');
    setDescription('');
    setAssignee(AUTO);
    setPriority('medium');
    setLabels([]);
    setTouched(false);
    setPickedState(null);
  };

  const create = (start: boolean) => {
    if (!title.trim()) {
      setTouched(true);
      return;
    }
    const task = add({
      title: title.trim(),
      description: description.trim(),
      assigneeAgentId: assignee === AUTO || assignee === UNASSIGNED ? undefined : assignee,
      priority,
      labels,
      status: start ? 'in-progress' : chosen.category,
      stateId: start ? undefined : chosen.id,
    });
    if (assignee === AUTO) {
      const chosen = pickAssignee(labels);
      // Nova picks the assignee a moment later (cancelled if the tasks screen goes away first).
      later(
        () => update(task.id, { assigneeAgentId: chosen }, { kind: 'agent', agentId: 'nova' }),
        1200,
      );
    }
    toast({
      title: t('toast.created', { key: task.key }),
      description: task.title,
      tone: 'success',
      action: { label: t('common:actions.open'), onClick: () => navigate(`/tasks/${task.id}`) },
    });
    setOpen(false);
    reset();
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    create(false);
  };

  const nova = agents.find((agent) => agent.id === 'nova');
  const invalid = touched && !title.trim();

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => setOpen(next)}
      title={t('newTask.title')}
      description={t('newTask.description')}
      size="md"
      closeLabel={t('common:actions.close')}
      footer={
        <>
          <Button variant="ghost" onClick={() => setOpen(false)}>
            {t('common:actions.cancel')}
          </Button>
          <Button variant="secondary" type="submit" form={formId}>
            {t('newTask.create')}
          </Button>
          <Button variant="primary" icon={<Play strokeWidth={1.75} />} onClick={() => create(true)}>
            {t('newTask.createAndStart')}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} className="flex flex-col gap-4">
        <Field label={t('fields.title')} error={invalid ? t('newTask.titleRequired') : undefined}>
          <Input
            autoFocus
            value={title}
            invalid={invalid}
            onChange={(event) => setTitle(event.target.value)}
            placeholder={t('newTask.titlePlaceholder')}
          />
        </Field>
        <Field label={t('fields.description')} optional optionalLabel={t('common:optional')}>
          <MentionTextarea
            value={description}
            onValueChange={setDescription}
            agents={agents}
            placeholder={t('newTask.descriptionPlaceholder')}
            autoGrow
            minRows={3}
            maxRows={8}
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('fields.assignee')}>
            <Combobox
              value={assignee}
              onValueChange={setAssignee}
              searchPlaceholder={t('fields.searchAgents')}
              options={[
                {
                  value: AUTO,
                  label: t('newTask.letNova'),
                  description: t('newTask.letNovaHint'),
                  icon: nova ? (
                    <AssigneeAvatar {...asOption} agent={nova} size="md" />
                  ) : (
                    <AgentIcon strokeWidth={ICON_STROKE} className="size-4 text-fg-muted" />
                  ),
                  triggerIcon: nova ? (
                    <AssigneeAvatar {...asOption} agent={nova} size="sm" />
                  ) : undefined,
                },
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
            />
          </Field>
          <Field label={t('fields.priority')}>
            <Select
              value={priority}
              onValueChange={setPriority}
              options={priorities.map((value) => ({
                value,
                label: t(`priority.${value}`),
                icon: <PriorityIcon priority={value} />,
              }))}
            />
          </Field>
        </div>
        {assigned && <TaskRuntime key={assigned.id} agent={assigned} />}
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('fields.status')}>
            <StatePicker
              value={chosen.id}
              onChange={setPickedState}
              trigger={
                <PropertyButton aria-label={`${t('fields.status')}: ${nameOf(chosen)}`}>
                  <StateGlyph state={chosen} />
                  <span className="truncate">{nameOf(chosen)}</span>
                </PropertyButton>
              }
            />
          </Field>
          <Field label={t('fields.labels')} optional optionalLabel={t('common:optional')}>
            <LabelPicker
              value={labels}
              onChange={setLabels}
              trigger={
                <PropertyButton
                  aria-label={`${t('fields.labels')}: ${labels.join(' ') || t('fields.addLabel')}`}
                >
                  {labels.length > 0 ? (
                    <LabelTags
                      labels={labels}
                      max={labels.length}
                      size="md"
                      className="flex-nowrap overflow-hidden"
                    />
                  ) : (
                    <span className="text-fg-faint">{t('fields.addLabel')}</span>
                  )}
                </PropertyButton>
              }
            />
          </Field>
        </div>
      </form>
    </Dialog>
  );
}
