import { Lightbulb } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { ReasoningEffort } from '@/domain';
import { Slider } from '@/design-system/primitives';
import { effortAt, effortIndex, efforts } from '../lib/effort';

export interface EffortControlProps {
  value: ReasoningEffort;
  onChange: (effort: ReasoningEffort) => void;
}

/** Low–Max slider with a one-line explanation of the selected level. */
export function EffortControl({ value, onChange }: EffortControlProps) {
  const { t } = useTranslation('agents');
  return (
    <div className="flex flex-col gap-3">
      <Slider
        min={0}
        max={efforts.length - 1}
        step={1}
        value={effortIndex(value)}
        onValueChange={(index) => onChange(effortAt(index))}
        aria-label={t('model.effort')}
        getValueText={(index) => t(`model.efforts.${effortAt(index)}.label`)}
        marks={efforts.map((effort, index) => ({
          value: index,
          label: t(`model.efforts.${effort}.label`),
        }))}
      />
      <p className="flex items-start gap-2 rounded-md bg-inset px-3 py-2 text-xs text-fg-secondary">
        <Lightbulb strokeWidth={1.75} className="mt-px size-3.5 shrink-0 text-ai" />
        {t(`model.efforts.${value}.description`)}
      </p>
    </div>
  );
}
