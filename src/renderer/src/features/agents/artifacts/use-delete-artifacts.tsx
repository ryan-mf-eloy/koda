import { useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { Agent, Artifact } from '@/domain';
import { ConfirmDialog, toast } from '@/design-system/primitives';
import { formatBytes } from '@/shared/lib/format';
import {
  removeArtifacts,
  restoreRemoved,
  totalSize,
  type RemovedArtifacts,
} from '../lib/artifacts';

/** A change to an agent (or a draft of one) that keeps its exact type. */
export type AgentRecipe = <A extends Agent>(agent: A) => A;
/** Applies a change to the agent right away (not as an unsaved edit). */
export type ApplyToAgent = (recipe: AgentRecipe) => void;

/**
 * Delete flow for artifacts: confirmation naming the space freed, then a toast with Undo.
 * Storage usage shrinks with the deletion and grows back on undo.
 */
export function useDeleteArtifacts(
  apply: ApplyToAgent,
  onDeleted?: (ids: string[]) => void,
): { request: (items: Artifact[]) => void; dialog: ReactNode } {
  const { t } = useTranslation('agents');
  const [pending, setPending] = useState<Artifact[] | null>(null);
  const last = useRef<RemovedArtifacts | null>(null);
  const items = pending ?? [];
  const bytes = formatBytes(totalSize(items));
  const single = items.length === 1 ? items[0] : undefined;

  const confirm = () => {
    const ids = items.map((item) => item.id);
    const recipe: AgentRecipe = (agent) => {
      const result = removeArtifacts(agent, ids);
      last.current = result.removed;
      return result.agent;
    };
    apply(recipe);
    onDeleted?.(ids);
    const removed = last.current;
    toast({
      tone: 'success',
      title: single
        ? t('artifacts.deleted', { name: single.title })
        : t('artifacts.deletedMany', { count: items.length }),
      description: t('artifacts.freed', { size: bytes }),
      action: removed
        ? {
            label: t('common:actions.undo'),
            onClick: () => {
              const undo: AgentRecipe = (agent) => restoreRemoved(agent, removed);
              apply(undo);
            },
          }
        : undefined,
    });
    setPending(null);
  };

  const dialog = (
    <ConfirmDialog
      open={pending !== null}
      onOpenChange={(open) => !open && setPending(null)}
      title={
        single
          ? t('artifacts.deleteOne', { name: single.title })
          : t('artifacts.deleteMany', { count: items.length })
      }
      description={t('artifacts.deleteHint', { size: bytes })}
      confirmLabel={t('common:actions.delete')}
      cancelLabel={t('common:actions.cancel')}
      closeLabel={t('common:actions.close')}
      onConfirm={confirm}
    />
  );

  return { request: (next) => next.length > 0 && setPending(next), dialog };
}
