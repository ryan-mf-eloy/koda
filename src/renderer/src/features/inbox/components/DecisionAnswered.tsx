import { Check, Undo2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/design-system/primitives';
import type { DecisionChoice } from '../store';

const UNDO_MS = 5000;

export interface DecisionAnsweredProps {
  choice: DecisionChoice;
  /** Absent when the answer is final. */
  onUndo?: () => void;
}

/** One line after answering: "✓ You chose Approve", with Undo for five seconds. */
export function DecisionAnswered({ choice, onUndo }: DecisionAnsweredProps) {
  const { t } = useTranslation('inbox');
  const [canUndo, setCanUndo] = useState(true);
  useEffect(() => {
    const timer = window.setTimeout(() => setCanUndo(false), UNDO_MS);
    return () => window.clearTimeout(timer);
  }, []);
  return (
    <div className="flex h-11 animate-fade-in items-center gap-2 rounded-lg border border-line bg-surface px-4 text-sm">
      <Check strokeWidth={1.75} className="size-4 text-success" />
      <span className="text-fg-secondary">
        {t('decision.youChose')}{' '}
        <strong className="font-medium text-fg">{t(`common:actions.${choice}`)}</strong>
      </span>
      {canUndo && onUndo ? (
        <Button
          variant="ghost"
          size="sm"
          className="ml-auto"
          icon={<Undo2 strokeWidth={1.75} />}
          onClick={onUndo}
        >
          {t('common:actions.undo')}
        </Button>
      ) : null}
    </div>
  );
}
