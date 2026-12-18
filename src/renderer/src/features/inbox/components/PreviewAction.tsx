import { ArrowUpRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/design-system/primitives';
import type { InboxItem } from '@/domain';
import { cn } from '@/shared/lib/cn';
import { openLabelKey } from '../lib/open-label';
import { DecisionBox } from './DecisionBox';
import { FailureBlock } from './FailureBlock';

export interface PreviewActionProps {
  item: InboxItem;
  agentName?: string;
  onOpen: () => void;
}

/** The inline action for each kind of item. */
export function PreviewAction({ item, agentName, onOpen }: PreviewActionProps) {
  const { t } = useTranslation('inbox');
  const destination = openLabelKey(item.href);
  const openLabel = t(destination);
  if (item.kind === 'failed' && destination === 'open.review')
    return (
      <Button
        className="self-start"
        onClick={onOpen}
        iconRight={<ArrowUpRight strokeWidth={1.75} />}
      >
        {openLabel}
      </Button>
    );

  if (item.kind === 'decision') {
    return (
      <div className="flex flex-col gap-3">
        <DecisionBox item={item} />
        <Button
          variant="ghost"
          size="sm"
          className="-ml-2 self-start text-fg-secondary"
          iconRight={<ArrowUpRight strokeWidth={1.75} />}
          onClick={onOpen}
        >
          {openLabel}
        </Button>
      </div>
    );
  }
  if (item.kind === 'failed') {
    return <FailureBlock item={item} agentName={agentName} onOpen={onOpen} openLabel={openLabel} />;
  }

  const quote = item.kind === 'mention';
  return (
    <section className="flex flex-col gap-4">
      {item.detail ? (
        <div
          className={cn(
            quote
              ? 'border-l-2 border-info-line pl-4 text-base text-fg'
              : 'rounded-lg border border-line bg-surface p-4',
          )}
        >
          {quote ? null : (
            <p className="mb-1.5 text-xs font-medium text-fg-muted">
              {t(item.kind === 'review' ? 'preview.review' : 'preview.summary')}
            </p>
          )}
          <p className={cn(quote ? 'leading-relaxed' : 'text-sm leading-6 text-fg-secondary')}>
            {item.detail}
          </p>
        </div>
      ) : null}
      <Button
        variant="primary"
        className="self-start"
        iconRight={<ArrowUpRight strokeWidth={1.75} />}
        onClick={onOpen}
      >
        {quote ? t('preview.reply') : openLabel}
      </Button>
    </section>
  );
}
