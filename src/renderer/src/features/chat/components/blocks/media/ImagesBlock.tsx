import { useState } from 'react';
import { cn } from '@/shared/lib/cn';
import type { BlockOf } from '../types';
import { useBlocksT } from '../use-blocks-t';
import { Lightbox } from './Lightbox';

const MAX_TILES = 4;

export interface ImagesBlockProps {
  block: BlockOf<'images'>;
}

/** One large image, or a grid of up to four with "+N". Click opens the lightbox. */
export function ImagesBlock({ block }: ImagesBlockProps) {
  const { t } = useBlocksT();
  const [open, setOpen] = useState<number | null>(null);
  const { images } = block;
  const single = images.length === 1;
  const tiles = images.slice(0, MAX_TILES);
  const extra = images.length - tiles.length;

  return (
    <>
      <div
        className={cn(
          'grid max-w-xl gap-1.5',
          single ? 'grid-cols-1' : images.length === 3 ? 'grid-cols-3' : 'grid-cols-2',
        )}
      >
        {tiles.map((image, index) => {
          const isLast = index === tiles.length - 1 && extra > 0;
          return (
            <button
              key={image.id}
              type="button"
              onClick={() => setOpen(index)}
              aria-label={
                isLast ? t('images.more', { count: extra }) : t('images.open', { alt: image.alt })
              }
              className={cn(
                'group relative overflow-hidden rounded-lg border border-line bg-inset',
                'transition-[border-color,transform] duration-(--duration-fast) ease-out hover:border-line-strong active:scale-[0.99]',
                single ? 'w-fit max-w-full' : 'aspect-[4/3]',
              )}
            >
              <img
                src={image.src}
                alt={image.alt}
                width={image.width}
                height={image.height}
                loading="lazy"
                className={cn(
                  'block transition-transform duration-(--duration-slow) ease-out group-hover:scale-[1.02]',
                  single ? 'h-auto max-h-105 w-auto max-w-full' : 'size-full object-cover',
                )}
              />
              {isLast ? (
                <span className="absolute inset-0 flex items-center justify-center bg-canvas/70 text-xl font-semibold text-fg backdrop-blur-[2px]">
                  +{extra}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
      <Lightbox images={images} index={open} onIndexChange={setOpen} />
    </>
  );
}
