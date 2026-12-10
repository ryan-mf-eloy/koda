import { useTranslation } from 'react-i18next';
import { BrandIcon, brandLabel } from '@/design-system/brands';
import { Select } from '@/design-system/primitives';
import { eventKey, routineEvents } from '../lib/routine-events';

export interface EventTriggerFieldsProps {
  integrations: string[];
  integrationId: string;
  event: string;
  onChange: (next: { integrationId: string; event: string }) => void;
}

export function EventTriggerFields({
  integrations,
  integrationId,
  event,
  onChange,
}: EventTriggerFieldsProps) {
  const { t } = useTranslation('agents');
  const events = routineEvents[integrationId] ?? [];
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <label className="flex flex-col gap-1.5">
        <span className="text-xs font-medium text-fg-secondary">{t('routines.integration')}</span>
        <Select
          value={integrationId}
          onValueChange={(id) =>
            onChange({ integrationId: id, event: routineEvents[id]?.[0] ?? '' })
          }
          options={integrations.map((id) => ({
            value: id,
            label: brandLabel(id),
            icon: <BrandIcon brand={id} size={14} label={null} />,
          }))}
        />
      </label>
      <label className="flex flex-col gap-1.5">
        <span className="text-xs font-medium text-fg-secondary">{t('routines.event')}</span>
        <Select
          value={event}
          onValueChange={(next) => onChange({ integrationId, event: next })}
          options={events.map((id) => ({
            value: id,
            label: t(`routines.events.${eventKey(id)}`),
            description: id,
          }))}
        />
      </label>
    </div>
  );
}
