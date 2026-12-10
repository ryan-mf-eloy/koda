import { Button, Kbd, Tooltip } from '@/design-system/primitives';
import { cn } from '@/shared/lib/cn';
import type { DecisionBlockData } from '../types';
import { useBlocksT } from '../use-blocks-t';

export interface DecisionOptionsProps {
  options: DecisionBlockData['options'];
  onChoose: (optionId: string) => void;
  compact?: boolean;
}

/** Answer buttons: recommended is primary, danger tone is destructive; number keys shown. */
export function DecisionOptions({ options, onChoose, compact }: DecisionOptionsProps) {
  const { t } = useBlocksT();
  return (
    <div className={cn('flex flex-wrap items-center gap-1.5', compact && 'gap-1')}>
      {options.map((option, index) => {
        const variant =
          option.tone === 'danger' ? 'danger' : option.recommended ? 'primary' : 'secondary';
        const button = (
          <Button
            key={option.id}
            size={compact ? 'sm' : 'md'}
            variant={variant}
            onClick={() => onChoose(option.id)}
            aria-keyshortcuts={index < 9 ? String(index + 1) : undefined}
            aria-description={option.recommended ? t('decision.recommended') : option.description}
            className="group/opt pr-1.5"
          >
            {option.label}
            {index < 9 ? (
              <Kbd
                keys={[String(index + 1)]}
                className={cn(
                  'ml-0.5 opacity-60 group-hover/opt:opacity-100',
                  variant === 'primary' && 'border-accent-fg/25 bg-transparent text-accent-fg',
                )}
              />
            ) : null}
          </Button>
        );
        return option.description ? (
          <Tooltip key={option.id} content={option.description}>
            {button}
          </Tooltip>
        ) : (
          button
        );
      })}
    </div>
  );
}
