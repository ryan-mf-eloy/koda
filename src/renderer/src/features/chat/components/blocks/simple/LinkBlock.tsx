import { Globe } from 'lucide-react';
import { BlockCard } from '../BlockCard';
import type { BlockOf } from '../types';

export interface LinkBlockProps {
  block: BlockOf<'link'>;
}

/** Link preview: site, title, two lines of description, thumbnail on the right. */
export function LinkBlock({ block }: LinkBlockProps) {
  return (
    <BlockCard
      narrow
      className="transition-colors duration-(--duration-fast) hover:border-line-strong hover:bg-raised"
    >
      <a
        href={block.url}
        target="_blank"
        rel="noreferrer"
        className="flex items-stretch gap-3 p-3 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-line-strong"
      >
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="flex items-center gap-1.5 text-xs text-fg-muted">
            <Globe strokeWidth={1.75} className="size-3.5" aria-hidden />
            <span className="truncate">{block.site}</span>
          </span>
          <span className="line-clamp-1 text-sm font-medium text-fg">{block.title}</span>
          <span className="line-clamp-2 text-xs leading-relaxed text-fg-secondary">
            {block.description}
          </span>
        </span>
        {block.image ? (
          <img
            src={block.image}
            alt=""
            className="size-18 shrink-0 self-center rounded-md border border-line object-cover"
          />
        ) : null}
      </a>
    </BlockCard>
  );
}
