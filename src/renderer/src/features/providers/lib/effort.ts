import { useMemo } from 'react';
import type { Model, ReasoningEffort } from '@/domain';
import { toast } from '@/design-system/primitives';
import { providerCommands, useModelViews } from '@/services';
import { i18n } from '@/shared/i18n';

/**
 * A model's effort levels (L04 §5.6 `Model.efforts`, ascending): the levels the effort control
 * shows. `undefined` while the model is unknown (not listed, or the list has not arrived): the
 * control keeps its default steps rather than guessing.
 */
export function useModelEfforts(modelId: string | null | undefined): {
  model: Model | undefined;
  levels: readonly ReasoningEffort[] | undefined;
} {
  const models = useModelViews();
  return useMemo(() => {
    const model = modelId ? models.data?.find((item) => item.id === modelId) : undefined;
    return { model, levels: model?.efforts };
  }, [models.data, modelId]);
}

const label = (level: ReasoningEffort) => i18n.t(`effort.${level}`, { ns: 'common' });

/**
 * The level to save after the model changed (L04 §5.6): `providers.resolveEffort` rounds the saved
 * level to the new model's ladder; when it was adjusted, the `effort.adjusted` toast says so and
 * the effective level is what gets saved. A model without reasoning control keeps the saved level
 * (it is ignored at send time). On a Core that cannot answer, the level is kept.
 */
export async function resolveModelEffort(
  modelId: string,
  effort: ReasoningEffort,
  modelName?: string,
): Promise<ReasoningEffort> {
  try {
    const { effective, adjusted } = await providerCommands.resolveEffort(modelId, effort);
    if (effective === null) return effort;
    if (adjusted) {
      toast({
        title: i18n.t('effort.adjusted', {
          ns: 'common',
          from: label(effort),
          to: label(effective),
          model: modelName ?? modelId,
        }),
      });
    }
    return effective;
  } catch {
    return effort;
  }
}
