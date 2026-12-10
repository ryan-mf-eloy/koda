import { ArrowLeft } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/design-system/primitives';

export interface StepFooterProps {
  onBack?: () => void;
  primaryLabel: string;
  onPrimary: () => void;
  primaryDisabled?: boolean;
  /** Quiet alternative next to the primary button ("I'll do this later"). */
  secondaryLabel?: string;
  onSecondary?: () => void;
}

/** Back on the left; the step's actions on the right. */
export function StepFooter({
  onBack,
  primaryLabel,
  onPrimary,
  primaryDisabled,
  secondaryLabel,
  onSecondary,
}: StepFooterProps) {
  const { t } = useTranslation('onboarding');
  return (
    <div className="flex h-16 shrink-0 items-center gap-2 border-t border-line px-6">
      {onBack ? (
        <Button variant="ghost" icon={<ArrowLeft strokeWidth={1.75} />} onClick={onBack}>
          {t('common:actions.back')}
        </Button>
      ) : null}
      <div className="ml-auto flex items-center gap-2">
        {secondaryLabel ? (
          <Button variant="ghost" onClick={onSecondary}>
            {secondaryLabel}
          </Button>
        ) : null}
        <Button variant="primary" size="lg" disabled={primaryDisabled} onClick={onPrimary}>
          {primaryLabel}
        </Button>
      </div>
    </div>
  );
}
