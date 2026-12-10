import { CalendarClock, Webhook, Zap } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { SegmentedControl } from '@/design-system/primitives';
import type { AutomationDraft, TriggerKind } from '../lib/draft';
import { EventFields } from './EventFields';
import { ScheduleFields } from './ScheduleFields';
import { WebhookFields } from './WebhookFields';

export interface WhenFieldsProps {
  draft: AutomationDraft;
  automationId: string;
  onChange: (patch: Partial<AutomationDraft>) => void;
}

/** Trigger type, then the fields for that type. Other types keep their values while hidden. */
export function WhenFields({ draft, automationId, onChange }: WhenFieldsProps) {
  const { t } = useTranslation('automations');
  return (
    <>
      <SegmentedControl<TriggerKind>
        aria-label={t('trigger.label')}
        value={draft.triggerKind}
        onValueChange={(triggerKind) => onChange({ triggerKind })}
        options={[
          {
            value: 'schedule',
            label: t('trigger.schedule'),
            icon: <CalendarClock strokeWidth={1.75} />,
          },
          { value: 'event', label: t('trigger.event'), icon: <Zap strokeWidth={1.75} /> },
          { value: 'webhook', label: t('trigger.webhook'), icon: <Webhook strokeWidth={1.75} /> },
        ]}
        className="self-start"
      />
      {draft.triggerKind === 'schedule' ? (
        <ScheduleFields value={draft.schedule} onChange={(schedule) => onChange({ schedule })} />
      ) : draft.triggerKind === 'event' ? (
        <EventFields value={draft.event} onChange={(event) => onChange({ event })} />
      ) : (
        <WebhookFields automationId={automationId} />
      )}
    </>
  );
}
