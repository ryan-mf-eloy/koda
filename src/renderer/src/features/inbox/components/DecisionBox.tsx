import { useTranslation } from 'react-i18next';
import { Button, Kbd } from '@/design-system/primitives';
import type { InboxItem } from '@/domain';
import { cn } from '@/shared/lib/cn';
import { approvalOf, useInboxStore, type DecisionChoice } from '../store';
import { DecisionAnswered } from './DecisionAnswered';

export interface DecisionBoxProps {
  item: InboxItem;
}

/**
 * Pending decision, styled like the chat decision block: an amber edge, what will happen, options.
 * The question and who asks are the preview's heading and byline, so neither is repeated here.
 */
export function DecisionBox({ item }: DecisionBoxProps) {
  const { t } = useTranslation('inbox');
  const choice = useInboxStore((state) => state.decisions[item.id]);
  const decide = useInboxStore((state) => state.decide);
  const undo = useInboxStore((state) => state.undoDecision);
  const steps = (item.detail ?? '').split('\n').filter(Boolean);

  if (choice)
    return (
      <DecisionAnswered
        key={choice}
        choice={choice}
        // An answered approval is final in the Core (L09 §5.8), so it has no Undo.
        onUndo={approvalOf(item.id) ? undefined : () => undo(item.id)}
      />
    );

  const options: { value: DecisionChoice; variant: 'primary' | 'secondary' }[] = [
    { value: 'approve', variant: 'primary' },
    { value: 'deny', variant: 'secondary' },
  ];

  return (
    <section className="relative overflow-hidden rounded-lg border border-line bg-surface">
      <span aria-hidden className="absolute inset-y-0 left-0 w-0.5 bg-warning" />
      <div className="flex flex-col gap-3 p-4 pl-5">
        {steps.length ? (
          <div>
            <p className="mb-1.5 text-xs font-medium text-fg-muted">{t('decision.willHappen')}</p>
            <ul className="flex flex-col gap-1 text-sm text-fg-secondary">
              {steps.map((step) => (
                <li key={step} className="flex gap-2">
                  <span aria-hidden className="mt-2 size-1 shrink-0 rounded-full bg-fg-muted" />
                  {step}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        <div className="flex flex-wrap items-center gap-2">
          {options.map((option, index) => (
            <Button
              key={option.value}
              variant={option.variant}
              onClick={() => decide(item.id, option.value)}
            >
              {t(`common:actions.${option.value}`)}
              <Kbd
                keys={[String(index + 1)]}
                className={cn(
                  option.variant === 'primary' &&
                    'border-accent-fg/30 bg-transparent text-accent-fg/70',
                )}
              />
            </Button>
          ))}
        </div>
      </div>
    </section>
  );
}
