import { ChevronRight } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import type { Model } from '@/domain';
import { Collapsible, Field, Select, Switch } from '@/design-system/primitives';
import { cn } from '@/shared/lib/cn';
import type { AutomationDraft } from '../lib/draft';

type AdvancedValue = Pick<AutomationDraft, 'modelId' | 'maxMinutes' | 'skipIfUnchanged'>;

export interface AdvancedFieldsProps {
  value: AdvancedValue;
  models: Model[];
  onChange: (patch: Partial<AdvancedValue>) => void;
}

const DEFAULT = 'default';

/** Collapsed by default: model override, max run time, skip-if-unchanged. */
export function AdvancedFields({ value, models, onChange }: AdvancedFieldsProps) {
  const { t } = useTranslation('automations');
  const id = useId();
  return (
    <Collapsible
      trigger={(open) => (
        <button
          type="button"
          className="flex items-center gap-1.5 rounded-sm text-sm font-medium text-fg-secondary outline-none hover:text-fg focus-visible:outline-2 focus-visible:outline-ring"
        >
          <ChevronRight
            strokeWidth={1.75}
            className={cn(
              'size-4 transition-transform duration-(--duration-base)',
              open && 'rotate-90',
            )}
          />
          {t('form.advanced')}
        </button>
      )}
    >
      <div className="flex flex-col gap-3 pt-3 pl-5.5">
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('form.model')} htmlFor={`${id}-model`}>
            <Select
              id={`${id}-model`}
              value={value.modelId || DEFAULT}
              onValueChange={(modelId) => onChange({ modelId: modelId === DEFAULT ? '' : modelId })}
              options={[
                { value: DEFAULT, label: t('form.modelDefault') },
                ...models
                  .filter((model) => model.enabled)
                  .map((model) => ({ value: model.id, label: model.name })),
              ]}
            />
          </Field>
          <Field label={t('form.maxRun')} htmlFor={`${id}-max`}>
            <Select
              id={`${id}-max`}
              value={String(value.maxMinutes)}
              onValueChange={(minutes) => onChange({ maxMinutes: Number(minutes) })}
              options={[2, 5, 10, 15, 30, 60].map((count) => ({
                value: String(count),
                label: t('form.minutes', { count }),
              }))}
            />
          </Field>
        </div>
        <div className="flex items-start justify-between gap-4">
          <div className="flex flex-col">
            <span className="text-sm text-fg">{t('form.skip')}</span>
            <span className="text-xs text-fg-muted">{t('form.skipHint')}</span>
          </div>
          <Switch
            checked={value.skipIfUnchanged}
            onCheckedChange={(skipIfUnchanged) => onChange({ skipIfUnchanged })}
            aria-label={t('form.skip')}
          />
        </div>
      </div>
    </Collapsible>
  );
}
