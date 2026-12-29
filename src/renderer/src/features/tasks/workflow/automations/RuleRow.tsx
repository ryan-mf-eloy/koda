import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { WorkflowTrigger } from '@/domain';
import { Select, type SelectOption } from '@/design-system/primitives';
import type { TaskView } from '@/services';
import { useRules } from '../../store/use-team-workflow';
import { changeWorkflow } from '../../store/workflow-commands';
import { SavedHint } from '../components/SavedHint';

export const NOTHING = '__nothing';

export interface RuleRowProps {
  trigger: WorkflowTrigger;
  options: SelectOption[];
}

/** "When this happens" on the left, "move the task to" on the right; saves on change. */
export function RuleRow({ trigger, options }: RuleRowProps) {
  const { t } = useTranslation('tasks');
  const stateId = useRules().find((rule) => rule.trigger === trigger)?.stateId ?? null;
  // The user's choice until the Core answered it.
  const [picked, setPicked] = useState<string>();
  const [saved, setSaved] = useState(false);
  const timer = useRef<number>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const name = t(`workflow.triggers.${trigger}.name`);
  const current = options.some((option) => option.value === stateId) ? stateId! : NOTHING;

  const choose = async (next: string) => {
    setPicked(next);
    const done = await changeWorkflow('workflow.setRule', {
      trigger,
      stateId: next === NOTHING ? null : (next as TaskView['stateId']),
    });
    setPicked(undefined);
    if (!done) return;
    setSaved(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setSaved(false), 1600);
  };

  return (
    <div className="flex min-h-14 items-center gap-4 py-2 pr-2 pl-3">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-sm text-fg">{name}</span>
        <span className="truncate text-xs text-fg-muted">
          {t(`workflow.triggers.${trigger}.hint`)}
        </span>
      </div>
      <SavedHint visible={saved} />
      <Select
        value={picked ?? current}
        disabled={picked !== undefined}
        onValueChange={(next) => void choose(next)}
        options={options}
        aria-label={t('workflow.automations.ruleLabel', { trigger: name })}
        className="w-48 shrink-0"
      />
    </div>
  );
}
