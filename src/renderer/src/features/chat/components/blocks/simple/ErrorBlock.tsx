import { CircleAlert, CircleCheck, RotateCw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/design-system/primitives';
import { BlockCard } from '../BlockCard';
import type { BlockOf } from '../types';
import { useBlocksT } from '../use-blocks-t';

const RETRY_MS = 1400;

export interface ErrorBlockProps {
  block: BlockOf<'error'>;
}

/** Red-tinted card with the error and a Retry that (in this phase) simulates a recovery. */
export function ErrorBlock({ block }: ErrorBlockProps) {
  const { t } = useBlocksT();
  const [state, setState] = useState<'failed' | 'retrying' | 'recovered'>('failed');
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const retry = () => {
    setState('retrying');
    timer.current = window.setTimeout(() => setState('recovered'), RETRY_MS);
  };

  if (state === 'recovered') {
    return (
      <div className="flex min-h-7 items-center gap-2 text-sm" aria-live="polite">
        <CircleCheck strokeWidth={1.75} className="size-4 shrink-0 text-success" aria-hidden />
        <span className="text-fg-secondary">{t('error.recovered', { title: block.title })}</span>
      </div>
    );
  }

  return (
    <BlockCard tone="danger" narrow className="flex items-start gap-3 p-3" role="alert">
      <CircleAlert strokeWidth={1.75} className="mt-0.5 size-4 shrink-0 text-danger" aria-hidden />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <p className="text-sm font-medium text-fg">{block.title}</p>
        <p className="text-xs leading-relaxed text-fg-secondary">{block.detail}</p>
      </div>
      {block.retryable ? (
        <Button
          size="sm"
          variant="secondary"
          className="shrink-0 bg-surface"
          loading={state === 'retrying'}
          icon={<RotateCw strokeWidth={1.75} />}
          onClick={retry}
        >
          {t('common:actions.retry')}
        </Button>
      ) : null}
    </BlockCard>
  );
}
