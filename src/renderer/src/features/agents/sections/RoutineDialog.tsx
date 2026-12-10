import { CalendarClock, Webhook, Zap } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { AgentToolGrant, Routine, RoutineTrigger } from '@/domain';
import { brandLabel } from '@/design-system/brands';
import {
  Button,
  Dialog,
  Field,
  Input,
  SegmentedControl,
  Textarea,
} from '@/design-system/primitives';
import { isValidCron } from '../lib/cron';
import { eventKey, routineEvents } from '../lib/routine-events';
import { useDescribeCron } from '../common/use-describe-cron';
import { EventTriggerFields } from './EventTriggerFields';
import { ScheduleTriggerFields } from './ScheduleTriggerFields';
import { WebhookTriggerFields } from './WebhookTriggerFields';

export interface RoutineDialogProps {
  agentId: string;
  tools: AgentToolGrant[];
  routine: Routine | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: (routine: Routine) => void;
}

export function RoutineDialog({ open, onOpenChange, routine, ...rest }: RoutineDialogProps) {
  const { t } = useTranslation('agents');
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      size="lg"
      title={routine ? t('routines.editTitle') : t('routines.newTitle')}
      description={t('routines.dialogHint')}
      closeLabel={t('common:actions.close')}
    >
      {open ? (
        <RoutineForm
          key={routine?.id ?? 'new'}
          routine={routine}
          {...rest}
          onCancel={() => onOpenChange(false)}
          onSaved={() => onOpenChange(false)}
        />
      ) : null}
    </Dialog>
  );
}

interface RoutineFormProps extends Omit<RoutineDialogProps, 'open' | 'onOpenChange'> {
  onCancel: () => void;
  onSaved: () => void;
}

function RoutineForm({ agentId, tools, routine, onSave, onCancel, onSaved }: RoutineFormProps) {
  const { t } = useTranslation('agents');
  const describe = useDescribeCron();
  const initial = routine?.trigger;
  const integrations = Object.keys(routineEvents).filter(
    (id) => tools.some((tool) => tool.integrationId === id) || id === 'github',
  );
  const [id] = useState(() => routine?.id ?? `${agentId}-r${Date.now().toString(36)}`);
  const [name, setName] = useState(routine?.name ?? '');
  const [instruction, setInstruction] = useState(routine?.instruction ?? '');
  const [kind, setKind] = useState<RoutineTrigger['kind']>(initial?.kind ?? 'schedule');
  const [cron, setCron] = useState(initial?.kind === 'schedule' ? initial.cron : '0 9 * * 1-5');
  const [integrationId, setIntegrationId] = useState(
    initial?.kind === 'event' ? initial.integrationId : integrations[0]!,
  );
  const [event, setEvent] = useState(
    initial?.kind === 'event' ? initial.event : routineEvents[integrations[0]!]![0]!,
  );
  const [touched, setTouched] = useState(false);

  const errors = {
    name: name.trim() ? undefined : t('routines.errors.name'),
    instruction: instruction.trim() ? undefined : t('routines.errors.instruction'),
    cron: kind !== 'schedule' || isValidCron(cron) ? undefined : t('routines.errors.cron'),
  };
  const valid = !errors.name && !errors.instruction && !errors.cron;

  const trigger = (): RoutineTrigger => {
    if (kind === 'schedule') return { kind, cron, label: describe(cron) };
    if (kind === 'event') {
      return {
        kind,
        integrationId,
        event,
        label: `${brandLabel(integrationId)} · ${t(`routines.events.${eventKey(event)}`)}`,
      };
    }
    return { kind, label: t('routines.trigger.webhook') };
  };

  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(submit) => {
        submit.preventDefault();
        setTouched(true);
        if (!valid) return;
        onSave({
          ...(routine ?? { enabled: true }),
          id,
          name: name.trim(),
          instruction: instruction.trim(),
          trigger: trigger(),
        });
        onSaved();
      }}
    >
      <Field label={t('routines.name')} error={touched ? errors.name : undefined}>
        <Input
          value={name}
          placeholder={t('routines.namePlaceholder')}
          onChange={(change) => setName(change.target.value)}
        />
      </Field>
      <div className="flex flex-col gap-3">
        <span className="text-xs font-medium text-fg-secondary">{t('routines.when')}</span>
        <SegmentedControl<RoutineTrigger['kind']>
          value={kind}
          onValueChange={setKind}
          aria-label={t('routines.when')}
          options={[
            {
              value: 'schedule',
              label: t('routines.trigger.schedule'),
              icon: <CalendarClock strokeWidth={1.75} />,
            },
            {
              value: 'event',
              label: t('routines.trigger.event'),
              icon: <Zap strokeWidth={1.75} />,
            },
            {
              value: 'webhook',
              label: t('routines.trigger.webhook'),
              icon: <Webhook strokeWidth={1.75} />,
            },
          ]}
        />
        <div className="rounded-lg border border-line bg-inset p-3">
          {kind === 'schedule' ? (
            <ScheduleTriggerFields
              cron={cron}
              onChange={setCron}
              error={touched ? errors.cron : undefined}
            />
          ) : null}
          {kind === 'event' ? (
            <EventTriggerFields
              integrations={integrations}
              integrationId={integrationId}
              event={event}
              onChange={(next) => {
                setIntegrationId(next.integrationId);
                setEvent(next.event);
              }}
            />
          ) : null}
          {kind === 'webhook' ? <WebhookTriggerFields agentId={agentId} routineId={id} /> : null}
        </div>
      </div>
      <Field label={t('routines.instruction')} error={touched ? errors.instruction : undefined}>
        <Textarea
          autoGrow
          minRows={3}
          value={instruction}
          placeholder={t('routines.instructionPlaceholder')}
          onChange={(change) => setInstruction(change.target.value)}
        />
      </Field>
      <div className="-mx-5 flex justify-end gap-2 border-t border-line px-5 pt-3">
        <Button variant="ghost" onClick={onCancel}>
          {t('common:actions.cancel')}
        </Button>
        <Button type="submit" variant="primary">
          {routine ? t('common:actions.save') : t('routines.create')}
        </Button>
      </div>
    </form>
  );
}
