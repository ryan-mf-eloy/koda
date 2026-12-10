import { ChevronDown } from 'lucide-react';
import { useState } from 'react';
import { Collapse } from '@/design-system/motion';
import { cn } from '@/shared/lib/cn';
import { LinkFavicon } from '../links/LinkFavicon';
import type { BlockOf } from '../types';
import { useBlocksT } from '../use-blocks-t';

/** Favicons drawn in the folded stack. */
const STACK = 4;

export interface SourcesBlockProps {
  block: BlockOf<'sources'>;
}

/**
 * Where an answer came from, folded to one quiet line: a small stack of site marks and "4 sources".
 * Open, it lists each source numbered, with its title and site.
 */
export function SourcesBlock({ block }: SourcesBlockProps) {
  const { t } = useBlocksT();
  const [open, setOpen] = useState(false);
  const count = block.sources.length;

  return (
    <div className="flex min-w-0 flex-col">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="group -ml-1 flex h-7 w-fit items-center gap-2 rounded-md px-1 text-xs text-fg-muted transition-colors duration-(--duration-fast) hover:bg-hover hover:text-fg-secondary"
      >
        <span aria-hidden className="flex items-center">
          {block.sources.slice(0, STACK).map((source, index) => (
            <span
              key={source.url}
              className={cn(
                'flex size-5 items-center justify-center rounded-full bg-raised ring-2 ring-canvas',
                index > 0 && '-ml-1.5',
              )}
            >
              <LinkFavicon link={source} size={12} />
            </span>
          ))}
        </span>
        <span className="font-medium">{t('sources.count', { count })}</span>
        <ChevronDown
          strokeWidth={1.75}
          aria-hidden
          className={cn(
            'size-3.5 text-fg-faint transition-transform duration-(--duration-base) group-hover:text-fg-muted',
            open && 'rotate-180',
          )}
        />
      </button>
      <Collapse open={open}>
        <ol className="mt-1 flex max-w-xl flex-col">
          {block.sources.map((source, index) => (
            <li key={source.url}>
              <a
                href={source.url}
                target="_blank"
                rel="noreferrer"
                className="flex h-8 min-w-0 items-center gap-2.5 rounded-md px-1.5 text-sm transition-colors duration-(--duration-fast) outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-line-strong"
              >
                <span className="w-3 shrink-0 text-right text-xs text-fg-muted tabular">
                  {index + 1}
                </span>
                <LinkFavicon link={source} size={14} />
                <span className="min-w-0 truncate text-fg">{source.title}</span>
                <span className="shrink-0 text-xs text-fg-muted">{source.site}</span>
              </a>
            </li>
          ))}
        </ol>
      </Collapse>
    </div>
  );
}
