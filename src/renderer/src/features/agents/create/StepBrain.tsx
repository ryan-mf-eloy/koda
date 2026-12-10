import { useTranslation } from 'react-i18next';
import { Field } from '@/design-system/primitives';
import type { CreationForm, StepErrors } from '../lib/creation';
import { EffortControl } from '../common/EffortControl';
import { InstructionsEditor } from '../common/InstructionsEditor';
import { ModelPicker } from '../common/ModelPicker';
import { StepHeading } from './StepHeading';

export interface StepBrainProps {
  form: CreationForm;
  errors: StepErrors;
  onChange: (changes: Partial<CreationForm>) => void;
}

export function StepBrain({ form, errors, onChange }: StepBrainProps) {
  const { t } = useTranslation('agents');
  return (
    <div>
      <StepHeading title={t('create.brain.title')} description={t('create.brain.description')} />
      <div className="flex flex-col gap-7">
        <Field
          label={t('model.model')}
          error={errors.modelId ? t(`create.errors.${errors.modelId}`) : undefined}
        >
          <ModelPicker
            value={{ providerId: form.providerId, modelId: form.modelId }}
            onChange={(choice) => onChange(choice)}
          />
        </Field>
        <div className="flex flex-col gap-2">
          <span className="text-xs font-medium text-fg-secondary">{t('model.effort')}</span>
          <EffortControl value={form.effort} onChange={(effort) => onChange({ effort })} />
        </div>
        <Field
          label={t('instructions.title')}
          error={errors.instructions ? t(`create.errors.${errors.instructions}`) : undefined}
        >
          <InstructionsEditor
            value={form.instructions}
            invalid={Boolean(errors.instructions)}
            onChange={(instructions) => onChange({ instructions })}
            minHeightClassName="h-64"
          />
        </Field>
      </div>
    </div>
  );
}
