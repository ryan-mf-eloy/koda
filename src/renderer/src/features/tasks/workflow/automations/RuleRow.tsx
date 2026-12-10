import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { WorkflowTrigger } from '@/domain';
import { Select, type SelectOption } from '@/design-system/primitives';
import { useWorkflowStore } from '../../store/workflow-store';
import { SavedHint } from '../components/SavedHint';

export const NOTHING = '__nothing';

export interface RuleRowProps {
  trigger: WorkflowTrigger;
  options: SelectOption[];
}

/** "When this happens" on the left, "move the task to" on the right; saves on change. */
export function RuleRow({ trigger, options }: RuleRowProps) {
  const { t } = useTranslation('tasks');
  const stateId = useWorkflowStore(
    (store) => store.rules.find((rule) => rule.trigger === trigger)?.stateId ?? null,
  );
  const setRule = useWorkflowStore((store) => store.setRule);
  const [saved, setSaved] = useState(false);
  const timer = useRef<number>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const name = t(`workflow.triggers.${trigger}.name`);
  const value = options.some((option) => option.value === stateId) ? stateId! : NOTHING;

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
        value={value}
        onValueChange={(next) => {
          setRule(trigger, next === NOTHING ? null : next);
          setSaved(true);
          window.clearTimeout(timer.current);
          timer.current = window.setTimeout(() => setSaved(false), 1600);
        }}
        options={options}
        aria-label={t('workflow.automations.ruleLabel', { trigger: name })}
        className="w-48 shrink-0"
      />
    </div>
  );
}
