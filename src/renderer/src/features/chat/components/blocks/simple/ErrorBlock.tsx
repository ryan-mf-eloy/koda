import { CircleAlert, RotateCw } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/design-system/primitives';
import { BlockCard } from '../BlockCard';
import type { BlockOf } from '../types';
import { useBlocksT } from '../use-blocks-t';

export interface ErrorBlockProps {
  block: BlockOf<'error'>;
  /** Runs the answer again. Absent where that is not possible, and then there is no button. */
  onRetry?: () => Promise<boolean>;
}

/** Red-tinted card with the error. Its Retry asks for the whole answer again; that replaces it. */
export function ErrorBlock({ block, onRetry }: ErrorBlockProps) {
  const { t } = useBlocksT();
  const [asking, setAsking] = useState(false);
  const retry = () => {
    if (!onRetry) return;
    setAsking(true);
    void onRetry().finally(() => setAsking(false));
  };

  return (
    <BlockCard tone="danger" narrow className="flex items-start gap-3 p-3" role="alert">
      <CircleAlert strokeWidth={1.75} className="mt-0.5 size-4 shrink-0 text-danger" aria-hidden />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <p className="text-sm font-medium text-fg">{block.title}</p>
        <p className="text-xs leading-relaxed text-fg-secondary">{block.detail}</p>
      </div>
      {block.retryable && onRetry ? (
        <Button
          size="sm"
          variant="secondary"
          className="shrink-0 bg-surface"
          loading={asking}
          icon={<RotateCw strokeWidth={1.75} />}
          onClick={retry}
        >
          {t('common:actions.retry')}
        </Button>
      ) : null}
    </BlockCard>
  );
}
