import { CircleCheck, RotateCw } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/design-system/primitives';
import type { InboxItem } from '@/domain';
import { useTimeouts } from '@/shared/hooks/use-timeouts';

export interface FailureBlockProps {
  item: InboxItem;
  agentName?: string;
  onOpen: () => void;
  openLabel: string;
}

/** The error output and a simulated Retry. */
export function FailureBlock({ item, agentName, onOpen, openLabel }: FailureBlockProps) {
  const { t } = useTranslation('inbox');
  const [state, setState] = useState<'idle' | 'retrying' | 'retried'>('idle');

  const { later } = useTimeouts();
  const retry = () => {
    setState('retrying');
    later(() => setState('retried'), 1200);
  };

  return (
    <section className="flex flex-col gap-3">
      {item.detail ? (
        <div className="overflow-hidden rounded-lg border border-danger-line">
          <p className="border-b border-danger-line bg-danger-soft px-3 py-1.5 text-xs font-medium text-danger">
            {t('failure.output')}
          </p>
          <pre className="overflow-x-auto bg-inset px-3 py-2.5 font-mono text-xs leading-5 text-fg-secondary">
            {item.detail}
          </pre>
        </div>
      ) : null}
      {state === 'retried' ? (
        <p className="flex animate-fade-in items-center gap-2 text-sm text-fg-secondary">
          <CircleCheck strokeWidth={1.75} className="size-4 text-success" />
          {t('failure.retried', { name: agentName ?? t('decision.someone') })}
        </p>
      ) : null}
      <div className="flex items-center gap-2">
        <Button
          variant="primary"
          icon={<RotateCw strokeWidth={1.75} />}
          loading={state === 'retrying'}
          disabled={state === 'retried'}
          onClick={retry}
        >
          {state === 'retrying' ? t('failure.retrying') : t('common:actions.retry')}
        </Button>
        <Button variant="secondary" onClick={onOpen}>
          {openLabel}
        </Button>
      </div>
    </section>
  );
}
