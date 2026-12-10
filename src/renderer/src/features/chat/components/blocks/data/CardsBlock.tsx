import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useRef } from 'react';
import { IconButton } from '@/design-system/primitives';
import { cn } from '@/shared/lib/cn';
import { useReducedMotion } from '@/shared/preferences';
import type { BlockOf } from '../types';
import { useBlocksT } from '../use-blocks-t';
import { CardTile } from './CardTile';

export interface CardsBlockProps {
  block: BlockOf<'cards'>;
}

/** A set of cards: a wrapping grid, or a carousel that scrolls sideways with snap. */
export function CardsBlock({ block }: CardsBlockProps) {
  const { t } = useBlocksT();
  const track = useRef<HTMLUListElement>(null);
  const reduced = useReducedMotion();
  const carousel = block.layout === 'carousel';
  const columns = block.cards.length % 3 === 0 || block.cards.length > 4 ? 3 : 2;

  const scroll = (direction: 1 | -1) => {
    const element = track.current;
    if (!element) return;
    element.scrollBy({
      left: direction * element.clientWidth * 0.8,
      behavior: reduced ? 'auto' : 'smooth',
    });
  };

  return (
    <section aria-label={block.title} className="flex min-w-0 flex-col gap-2">
      {block.title || carousel ? (
        <div className="flex min-h-7 items-center gap-2">
          {block.title ? (
            <h4 className="min-w-0 truncate text-sm font-medium text-fg">{block.title}</h4>
          ) : null}
          <span className="text-xs text-fg-muted tabular">
            {t('cards.count', { count: block.cards.length })}
          </span>
          {carousel ? (
            <span className="ml-auto flex items-center gap-0.5">
              <IconButton
                size="xs"
                variant="ghost"
                label={t('cards.previous')}
                onClick={() => scroll(-1)}
              >
                <ChevronLeft strokeWidth={1.75} />
              </IconButton>
              <IconButton
                size="xs"
                variant="ghost"
                label={t('cards.next')}
                onClick={() => scroll(1)}
              >
                <ChevronRight strokeWidth={1.75} />
              </IconButton>
            </span>
          ) : null}
        </div>
      ) : null}
      <ul
        ref={track}
        className={cn(
          carousel
            ? '-mx-1 flex snap-x snap-mandatory scroll-px-1 [scrollbar-width:none] gap-3 overflow-x-auto px-1 pb-1'
            : cn('grid gap-3', columns === 3 ? 'grid-cols-3' : 'grid-cols-2'),
        )}
      >
        {block.cards.map((card) => (
          <li key={card.id} className={cn('flex', carousel && 'w-56 shrink-0 snap-start')}>
            <CardTile card={card} />
          </li>
        ))}
      </ul>
    </section>
  );
}
