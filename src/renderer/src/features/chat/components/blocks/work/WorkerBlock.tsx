import { ArrowUpRight, ChevronDown } from 'lucide-react';
import { useState } from 'react';
import { Trans } from 'react-i18next';
import { Link } from 'react-router';
import type { ProviderBrand } from '@/domain';
import { ProviderIcon } from '@/design-system/brands';
import { Collapse } from '@/design-system/motion';
import { formatTime } from '@/shared/lib/format';
import { cn } from '@/shared/lib/cn';
import { Markdown } from '../text/Markdown';
import type { BlockOf } from '../types';
import { useBlocksT } from '../use-blocks-t';
import { WorkerStatus } from './WorkerStatus';

const brands: ProviderBrand[] = [
  'anthropic',
  'openai',
  'google',
  'xai',
  'openrouter',
  'ollama',
  'mistral',
  'deepseek',
];

function toBrand(providerId: string): ProviderBrand {
  return brands.find((brand) => brand === providerId) ?? 'openrouter';
}

export interface WorkerBlockProps {
  block: BlockOf<'worker'>;
}

/** Sub-agent row: "Started worker tax-rules ↗ 3:02 PM ⌄", expanding to its summary. */
export function WorkerBlock({ block }: WorkerBlockProps) {
  const { t, i18n } = useBlocksT();
  const [open, setOpen] = useState(block.event === 'failed');
  const expandable = Boolean(block.summary);

  return (
    <div className="flex min-w-0 flex-col">
      <div className="flex min-h-7 min-w-0 items-center gap-2 text-sm">
        <span className="relative flex size-5 shrink-0 items-center justify-center rounded-sm border border-line bg-surface text-fg-secondary">
          <ProviderIcon brand={toBrand(block.providerId)} size={12} label={null} />
          <WorkerStatus event={block.event} />
        </span>
        <p
          className={cn(
            'min-w-0 truncate',
            block.event === 'failed' ? 'text-danger' : 'text-fg-secondary',
          )}
        >
          <Trans
            t={t}
            i18nKey={`worker.${block.event}`}
            values={{ name: block.name }}
            components={{ b: <strong className="font-medium text-fg" /> }}
          />
        </p>
        {block.conversationId ? (
          <Link
            to={`/chat/${block.conversationId}`}
            aria-label={t('worker.open', { name: block.name })}
            className="flex size-5 shrink-0 items-center justify-center rounded-sm text-fg-muted transition-colors hover:bg-hover hover:text-fg"
          >
            <ArrowUpRight strokeWidth={1.75} className="size-3.5" aria-hidden />
          </Link>
        ) : null}
        <time dateTime={block.at} className="shrink-0 text-xs text-fg-muted tabular">
          {formatTime(block.at, i18n.language)}
        </time>
        {expandable ? (
          <button
            type="button"
            aria-expanded={open}
            aria-label={open ? t('worker.hideSummary') : t('worker.showSummary')}
            onClick={() => setOpen((value) => !value)}
            className="flex size-5 shrink-0 items-center justify-center rounded-sm text-fg-muted transition-colors hover:bg-hover hover:text-fg"
          >
            <ChevronDown
              strokeWidth={1.75}
              aria-hidden
              className={cn(
                'size-3.5 transition-transform duration-(--duration-base)',
                open && 'rotate-180',
              )}
            />
          </button>
        ) : null}
      </div>
      <Collapse open={open && expandable}>
        <div
          className={cn(
            'mt-1 ml-2.5 border-l pl-4.5 text-fg-secondary',
            block.event === 'failed' ? 'border-danger-line' : 'border-line',
          )}
        >
          <Markdown compact>{block.summary ?? ''}</Markdown>
        </div>
      </Collapse>
    </div>
  );
}
