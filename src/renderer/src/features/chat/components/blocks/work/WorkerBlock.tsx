import { ArrowUpRight, CircleCheck, CircleX, MessageSquareText } from 'lucide-react';
import { Link } from 'react-router';
import { ModelIcon } from '@/design-system/brands';
import { Shimmer } from '@/design-system/motion';
import { formatTime } from '@/shared/lib/format';
import { cn } from '@/shared/lib/cn';
import { BlockCard } from '../BlockCard';
import { BrandMark, isProviderBrand } from '../shared/BrandMark';
import { Markdown } from '../text/Markdown';
import type { BlockOf } from '../types';
import { useBlocksT } from '../use-blocks-t';

export interface WorkerBlockProps {
  block: BlockOf<'worker'>;
}

/**
 * A sub-agent card: the model's logo on a tile, the worker's name (opens its session), its state
 * and time, and its latest summary. Started workers shimmer "Working"; finished and failed ones
 * get one coloured mark.
 */
export function WorkerBlock({ block }: WorkerBlockProps) {
  const { t, i18n } = useBlocksT();
  const failed = block.event === 'failed';
  const time = formatTime(block.at, i18n.language);
  const name = <span className="truncate text-sm font-medium text-fg">{block.name}</span>;

  return (
    <BlockCard narrow tone={failed ? 'danger' : 'neutral'} className="flex gap-3 p-3 pr-3.5">
      <span className="relative flex size-8 shrink-0 items-center justify-center rounded-md bg-inset text-fg-secondary">
        {block.model ? (
          <ModelIcon model={block.model} size={16} label={null} />
        ) : isProviderBrand(block.providerId) ? (
          <BrandMark brand={block.providerId} size={16} />
        ) : null}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="flex min-w-0 items-center gap-2">
          {block.conversationId ? (
            <Link
              to={`/chat/${block.conversationId}`}
              aria-label={t('worker.open', { name: block.name })}
              className="group flex min-w-0 items-center gap-1 rounded-xs hover:underline"
            >
              {name}
              <ArrowUpRight
                strokeWidth={1.75}
                aria-hidden
                className="size-3.5 shrink-0 text-fg-muted group-hover:text-fg"
              />
            </Link>
          ) : (
            name
          )}
          <span className="ml-auto flex shrink-0 items-center gap-1.5 text-xs">
            <WorkerState event={block.event} />
          </span>
        </div>
        <p className="truncate text-xs text-fg-muted">
          {t(`worker.kind.${block.event}`)} · <time dateTime={block.at}>{time}</time>
        </p>
        {block.summary ? (
          <div className={cn('mt-1 text-fg-secondary', failed && 'text-fg')}>
            <Markdown compact>{block.summary}</Markdown>
          </div>
        ) : null}
      </div>
    </BlockCard>
  );
}

function WorkerState({ event }: { event: BlockOf<'worker'>['event'] }) {
  const { t } = useBlocksT();
  const label = t(`worker.state.${event}`);
  if (event === 'started') return <Shimmer className="text-fg-secondary">{label}</Shimmer>;
  if (event === 'update') {
    return (
      <>
        <MessageSquareText strokeWidth={1.75} className="size-3.5 text-fg-muted" aria-hidden />
        <span className="text-fg-secondary">{label}</span>
      </>
    );
  }
  const Icon = event === 'finished' ? CircleCheck : CircleX;
  return (
    <>
      <Icon
        strokeWidth={1.75}
        aria-hidden
        className={cn('size-3.5', event === 'finished' ? 'text-success' : 'text-danger')}
      />
      <span className="text-fg-secondary">{label}</span>
    </>
  );
}
