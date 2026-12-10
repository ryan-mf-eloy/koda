import { useState } from 'react';
import {
  EffortPill,
  EffortSlider,
  Field,
  ModelSelect,
  Skeleton,
  type ModelSelectLabels,
} from '@/design-system/primitives';
import type { ReasoningEffort } from '@/domain';
import { services, useResource } from '@/services';
import { formatCost, formatTokens } from '@/shared/lib/format';
import { Specimen } from '../components/Specimen';
import type { GallerySection } from '../section';

const levels: ReasoningEffort[] = ['low', 'medium', 'high', 'max'];

const effortLabels: Record<ReasoningEffort, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  max: 'Max',
};

const modelLabels: ModelSelectLabels = {
  placeholder: 'Choose a model',
  search: 'Search models',
  empty: 'No models found',
  context: (tokens) => `${formatTokens(tokens)} context`,
  price: (input, output) => `${formatCost(input)} / ${formatCost(output)} per 1M`,
  tier: { flagship: 'Flagship', balanced: 'Balanced', fast: 'Fast', local: 'Local' },
  offline: 'Offline',
};

function EffortModels() {
  const [effort, setEffort] = useState<ReasoningEffort>('high');
  const [compact, setCompact] = useState<ReasoningEffort>('medium');
  const [modelId, setModelId] = useState<string | null>(null);
  const [override, setOverride] = useState<string | null>(null);
  const providers = useResource(() => services.providers.list(), []);

  return (
    <div className="flex flex-col gap-6">
      <Specimen
        title="EffortSlider"
        description="Low → Max. The dither gets denser and the tint stronger with each level; at Max the pattern flows and the thumb glows. Drag, click, arrows, Home/End."
        column
      >
        <div className="grid grid-cols-2 gap-8">
          <Field label="Reasoning effort · md">
            <EffortSlider
              aria-label="Reasoning effort"
              value={effort}
              onValueChange={setEffort}
              labels={effortLabels}
              startLabel="Faster"
              endLabel="Smarter"
            />
          </Field>
          <div className="flex flex-col gap-2">
            <span className="text-xs font-medium text-fg-secondary">sm · popovers</span>
            <div className="w-72 rounded-lg bg-overlay p-3 shadow-md">
              <EffortSlider
                size="sm"
                aria-label="Reasoning effort (compact)"
                value={compact}
                onValueChange={setCompact}
                labels={effortLabels}
              />
            </div>
          </div>
        </div>
        <div className="grid grid-cols-4 gap-6 border-t border-line pt-4">
          {levels.map((level) => (
            <div key={level} className="flex flex-col gap-2">
              <EffortSlider
                aria-label={`Effort, fixed at ${effortLabels[level]}`}
                value={level}
                onValueChange={() => undefined}
                labels={effortLabels}
              />
              <EffortSlider
                size="sm"
                aria-label={`Compact effort, fixed at ${effortLabels[level]}`}
                value={level}
                onValueChange={() => undefined}
                labels={effortLabels}
              />
            </div>
          ))}
        </div>
        <div className="w-80">
          <EffortSlider
            disabled
            aria-label="Effort (disabled)"
            value="medium"
            onValueChange={() => undefined}
            labels={effortLabels}
          />
        </div>
      </Specimen>
      <Specimen
        title="EffortPill"
        description="Uppercase; the higher the level, the stronger the pill. For summaries (review, previews, headers)."
        column
      >
        {(['sm', 'md'] as const).map((size) => (
          <div key={size} className="flex items-center gap-3">
            <span className="w-8 text-2xs text-fg-muted">{size}</span>
            {levels.map((level) => (
              <EffortPill key={level} effort={level} label={effortLabels[level]} size={size} />
            ))}
          </div>
        ))}
        <p className="flex items-center gap-2 text-sm text-fg-secondary">
          Opus 5.5 <EffortPill effort={effort} label={effortLabels[effort]} />
        </p>
      </Specimen>
      <Specimen
        title="ModelSelect"
        description="The one model selector: providers as groups with their logo, each model with tier, context and price. Only connected providers are offered."
        column
      >
        {providers.status === 'ready' ? (
          <div className="grid grid-cols-2 gap-8">
            <div className="flex flex-col gap-4">
              <Field label="Model · field">
                <ModelSelect
                  providers={providers.data}
                  value={modelId ?? providers.data[0]?.models[0]?.id ?? null}
                  onValueChange={setModelId}
                  labels={modelLabels}
                />
              </Field>
              <Field label="Model override · field with inherit" hint="null = the agent's model">
                <ModelSelect
                  providers={providers.data}
                  value={override}
                  onValueChange={setOverride}
                  labels={modelLabels}
                  inherit={{
                    label: "Agent's model",
                    description: 'Use whatever the agent runs on',
                  }}
                />
              </Field>
            </div>
            <div className="flex flex-col gap-2">
              <span className="text-xs font-medium text-fg-secondary">ghost · toolbar</span>
              <div className="flex items-center gap-1 rounded-lg border border-line bg-raised p-1">
                {(['sm', 'md'] as const).map((size) => (
                  <ModelSelect
                    key={size}
                    variant="ghost"
                    size={size}
                    side="top"
                    aria-label="Model"
                    providers={providers.data}
                    value={modelId ?? providers.data[0]?.models[0]?.id ?? null}
                    onValueChange={setModelId}
                    labels={modelLabels}
                    triggerAddon={<EffortPill effort={compact} label={effortLabels[compact]} />}
                    footer={
                      <EffortSlider
                        size="sm"
                        aria-label="Reasoning effort"
                        value={compact}
                        onValueChange={setCompact}
                        labels={effortLabels}
                      />
                    }
                  />
                ))}
              </div>
            </div>
          </div>
        ) : (
          <Skeleton className="h-control-md w-full" />
        )}
      </Specimen>
    </div>
  );
}

export const section: GallerySection = {
  id: 'effort-models',
  title: 'Effort & models',
  order: 25,
  Component: EffortModels,
};
