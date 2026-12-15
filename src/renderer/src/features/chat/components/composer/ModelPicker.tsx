import { useTranslation } from 'react-i18next';
import { EffortPill, EffortSlider, ModelSelect } from '@/design-system/primitives';
import type { ReasoningEffort } from '@/domain';
import { resolveModelEffort, useModelEfforts } from '@/features/providers';
import { useEffortEnds, useEffortLabels, useModelSelectLabels } from '@/shared/models';
import { useChat } from '../chat-context';

export interface ModelPickerProps {
  modelId: string;
  effort: ReasoningEffort;
  onModelChange: (modelId: string) => void;
  onEffortChange: (effort: ReasoningEffort) => void;
}

/** The composer's model: the rich `ModelSelect` with the effort pill in the button and the slider under the list. */
export function ModelPicker({ modelId, effort, onModelChange, onEffortChange }: ModelPickerProps) {
  const { t } = useTranslation('chat');
  const { providers } = useChat();
  const labels = useModelSelectLabels();
  const efforts = useEffortLabels();
  const ends = useEffortEnds();
  const { levels } = useModelEfforts(modelId);
  const noControl = levels !== undefined && levels.length === 0;

  return (
    <ModelSelect
      variant="ghost"
      size="md"
      side="top"
      align="end"
      providers={providers}
      value={modelId}
      onValueChange={(next) => {
        if (!next) return;
        onModelChange(next);
        // L04 §5.6: the composer's level follows the new model's ladder (toast when adjusted).
        const name = providers.flatMap((p) => p.models).find((m) => m.id === next)?.name;
        void resolveModelEffort(next, effort, name).then((resolved) => {
          if (resolved !== effort) onEffortChange(resolved);
        });
      }}
      labels={labels}
      aria-label={t('composer.model')}
      className="max-w-60 min-w-0 shrink"
      triggerAddon={
        noControl ? undefined : (
          <EffortPill
            effort={effort}
            label={efforts[effort]}
            size="sm"
            className="hidden @md:inline-flex"
          />
        )
      }
      footer={
        <div className="flex flex-col gap-2">
          <span className="text-xs font-medium text-fg-secondary">{t('composer.effort')}</span>
          {noControl ? (
            <span className="text-xs text-fg-muted">{t('providers:no_reasoning_control')}</span>
          ) : null}
          <EffortSlider
            size="sm"
            levels={levels}
            value={effort}
            onValueChange={onEffortChange}
            labels={efforts}
            aria-label={t('composer.effort')}
            startLabel={ends.start}
            endLabel={ends.end}
          />
        </div>
      }
    />
  );
}
