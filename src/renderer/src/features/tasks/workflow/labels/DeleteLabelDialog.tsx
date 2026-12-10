import { useTranslation } from 'react-i18next';
import type { TaskLabel } from '@/domain';
import { ConfirmDialog, toast } from '@/design-system/primitives';
import { useWorkflowStore } from '../../store/workflow-store';

export interface DeleteLabelDialogProps {
  label: TaskLabel | null;
  count: number;
  onClose: () => void;
}

/** Confirms deleting a label, saying how many tasks lose it. */
export function DeleteLabelDialog({ label, count, onClose }: DeleteLabelDialogProps) {
  const { t } = useTranslation('tasks');
  const removeLabel = useWorkflowStore((store) => store.removeLabel);
  const name = label?.name ?? '';

  return (
    <ConfirmDialog
      open={label !== null}
      onOpenChange={(open) => (open ? undefined : onClose())}
      title={t('workflow.labels.delete.title', { name })}
      description={
        count
          ? t('workflow.labels.delete.description', { count })
          : t('workflow.labels.delete.unused')
      }
      confirmLabel={t('workflow.labels.delete.confirm')}
      cancelLabel={t('workflow.actions.cancel')}
      onConfirm={() => {
        if (!label) return;
        removeLabel(label.id);
        toast({ title: t('workflow.labels.delete.done', { name }), tone: 'success' });
      }}
    />
  );
}
