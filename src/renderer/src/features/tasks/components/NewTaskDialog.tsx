import { Play, Sparkles } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import type { Agent, TaskPriority } from '@/domain';
import {
  Button,
  Combobox,
  Dialog,
  Field,
  Input,
  Select,
  TagInput,
  Textarea,
  toast,
} from '@/design-system/primitives';
import { UNASSIGNED } from '../lib/filters';
import { pickAssignee, priorities } from '../lib/meta';
import { useTasksStore } from '../store/tasks-store';
import { useTasksView } from '../store/view-store';
import { AssigneeAvatar } from './AssigneeAvatar';
import { asOption } from './assignee-option';
import { PriorityIcon } from './PriorityIcon';
import { roleLabel } from '@/shared/lib/role-label';

export interface NewTaskDialogProps {
  agents: Agent[];
}

const AUTO = 'auto';
const formId = 'new-task-form';

/** Title, description, assignee ("Let Nova decide"), priority, labels → Create / Create and start. */
export function NewTaskDialog({ agents }: NewTaskDialogProps) {
  const { t } = useTranslation('tasks');
  const navigate = useNavigate();
  const open = useTasksView((state) => state.newTaskOpen);
  const status = useTasksView((state) => state.newTaskStatus);
  const setOpen = useTasksView((state) => state.setNewTaskOpen);
  const add = useTasksStore((state) => state.add);
  const update = useTasksStore((state) => state.update);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [assignee, setAssignee] = useState<string>(AUTO);
  const [priority, setPriority] = useState<TaskPriority>('medium');
  const [labels, setLabels] = useState<string[]>([]);
  const [touched, setTouched] = useState(false);

  const reset = () => {
    setTitle('');
    setDescription('');
    setAssignee(AUTO);
    setPriority('medium');
    setLabels([]);
    setTouched(false);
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
      status: start
        ? 'in-progress'
        : status === 'done' || status === 'cancelled'
          ? 'planned'
          : status,
    });
    if (assignee === AUTO) {
      const chosen = pickAssignee(labels);
      window.setTimeout(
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
          <Textarea
            value={description}
            onChange={(event) => setDescription(event.target.value)}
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
                    <Sparkles strokeWidth={1.75} className="size-4 text-ai" />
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
        <Field label={t('fields.labels')} optional optionalLabel={t('common:optional')}>
          <TagInput
            value={labels}
            onValueChange={setLabels}
            placeholder={t('fields.addLabel')}
            removeLabel={(label) => t('filters.remove', { value: label })}
          />
        </Field>
      </form>
    </Dialog>
  );
}
