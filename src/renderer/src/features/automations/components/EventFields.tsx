import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { BrandIcon, brandLabel } from '@/design-system/brands';
import { Field, Input, Select } from '@/design-system/primitives';
import { eventKey, eventSources, type AutomationDraft } from '../lib/draft';

export interface EventFieldsProps {
  value: AutomationDraft['event'];
  onChange: (event: AutomationDraft['event']) => void;
}

/** Integration → event → optional filter. */
export function EventFields({ value, onChange }: EventFieldsProps) {
  const { t } = useTranslation('automations');
  const id = useId();
  const source = eventSources.find((item) => item.id === value.integration) ?? eventSources[0]!;
  return (
    <>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('form.integration')} htmlFor={`${id}-integration`}>
          <Select
            id={`${id}-integration`}
            value={source.id}
            onValueChange={(integration) => {
              const next = eventSources.find((item) => item.id === integration)!;
              onChange({ ...value, integration, event: next.events[0]! });
            }}
            options={eventSources.map((item) => ({
              value: item.id,
              label: brandLabel(item.id),
              icon: <BrandIcon brand={item.id} label={null} />,
            }))}
          />
        </Field>
        <Field label={t('form.event')} htmlFor={`${id}-event`}>
          <Select
            id={`${id}-event`}
            value={value.event}
            onValueChange={(event) => onChange({ ...value, event })}
            options={source.events.map((event) => ({
              value: event,
              label: t(eventKey(source.id, event)),
            }))}
          />
        </Field>
      </div>
      <Field
        label={t('form.filter')}
        hint={t('form.filterHint')}
        optional
        optionalLabel={t('common:optional')}
        htmlFor={`${id}-filter`}
      >
        <Input
          id={`${id}-filter`}
          value={value.filter}
          onChange={(event) => onChange({ ...value, filter: event.target.value })}
          placeholder={t('form.filterPlaceholder')}
          className="font-mono"
        />
      </Field>
    </>
  );
}
