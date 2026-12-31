import { useTranslation } from 'react-i18next';
import { EffortPill, EffortSlider, ModelSelect } from '@/design-system/primitives';
import type { ReasoningEffort } from '@/domain';
import { useModelEfforts } from '@/features/providers';
import { useEffortEnds, useEffortLabels, useModelSelectLabels } from '@/shared/models';
import { useChat } from '../chat-context';

export interface ModelPickerProps {
  modelId: string;
  disabled?: boolean;
  effort: ReasoningEffort;
  onModelChange: (modelId: string) => void;
  onEffortChange: (effort: ReasoningEffort) => void;
}

/** The composer's model: the rich `ModelSelect` with the effort pill in the button and the slider under the list. */
export function ModelPicker({
  modelId,
  disabled,
  effort,
  onModelChange,
  onEffortChange,
}: ModelPickerProps) {
  const { t } = useTranslation('chat');
  const { providers, conversation } = useChat();
  const labels = useModelSelectLabels();
  const efforts = useEffortLabels();
  const ends = useEffortEnds();
  const { levels } = useModelEfforts(modelId);
  const noControl = levels !== undefined && levels.length === 0;

  return (
    <ModelSelect
      id={'chat-model-' + conversation.id}
      variant="ghost"
      size="md"
      side="top"
      align="end"
      providers={providers}
      disabled={disabled}
      value={modelId}
      onValueChange={(next) => {
        if (!next) return;
        onModelChange(next);
      }}
      labels={labels}
      aria-label={t('composer.model')}
      className="max-w-72 min-w-0 shrink [&>svg]:hidden @sm:[&>svg]:block"
      runtimeInTrigger={false}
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
