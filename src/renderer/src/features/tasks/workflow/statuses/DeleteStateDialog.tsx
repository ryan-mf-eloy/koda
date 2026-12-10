import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { WorkflowState } from '@/domain';
import { Button, Dialog, Field, Select, toast } from '@/design-system/primitives';
import { StateGlyph } from '../../components/StateGlyph';
import { useStateName } from '../../lib/use-state-name';
import { statesIn } from '../../lib/workflow';
import { useWorkflowStore } from '../../store/workflow-store';

export interface DeleteStateDialogProps {
  /** The state to delete; `null` keeps the dialog closed. */
  state: WorkflowState | null;
  count: number;
  onClose: () => void;
}

/** Confirms deleting a state and lets the user pick where its tasks go (same kind only). */
export function DeleteStateDialog({ state, count, onClose }: DeleteStateDialogProps) {
  const { t } = useTranslation('tasks');
  const stateName = useStateName();
  const states = useWorkflowStore((store) => store.states);
  const removeState = useWorkflowStore((store) => store.removeState);
  const others = state ? statesIn(states, state.category).filter((s) => s.id !== state.id) : [];
  const [picked, setPicked] = useState<string>();
  const target = others.find((s) => s.id === picked) ?? others[0];

  const confirm = () => {
    if (!state || !target) return;
    removeState(state.id, target.id);
    toast({
      title: t('workflow.statuses.delete.done', { name: stateName(state) }),
      description: count
        ? t('workflow.statuses.delete.doneMoved', { count, target: stateName(target) })
        : undefined,
      tone: 'success',
    });
    setPicked(undefined);
    onClose();
  };

  const name = state ? stateName(state) : '';

  return (
    <Dialog
      open={state !== null}
      onOpenChange={(open) => {
        if (open) return;
        setPicked(undefined);
        onClose();
      }}
      size="sm"
      hideClose
      title={t('workflow.statuses.delete.title', { name })}
      description={
        count
          ? t('workflow.statuses.delete.description', { count })
          : t('workflow.statuses.delete.empty')
      }
      initialFocus="first"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('workflow.actions.cancel')}
          </Button>
          <Button variant="danger" onClick={confirm}>
            {t('workflow.statuses.delete.confirm')}
          </Button>
        </>
      }
    >
      {count && target ? (
        <Field label={t('workflow.statuses.delete.moveTo')}>
          <Select
            value={target.id}
            onValueChange={setPicked}
            options={others.map((option) => ({
              value: option.id,
              label: stateName(option),
              icon: <StateGlyph state={option} />,
            }))}
          />
        </Field>
      ) : null}
    </Dialog>
  );
}
