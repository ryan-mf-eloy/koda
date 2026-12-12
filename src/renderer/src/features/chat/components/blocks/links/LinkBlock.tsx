import { useTranslation } from 'react-i18next';
import { cn } from '@/shared/lib/cn';
import { BlockCard } from '../BlockCard';
import { RemoteImagePlaceholder } from '../media/RemoteImagePlaceholder';
import { VideoPlayer } from '../media/VideoPlayer';
import type { BlockOf } from '../types';
import { LinkFavicon } from './LinkFavicon';
import { linkMeta } from './link-meta';

export interface LinkBlockProps {
  block: BlockOf<'link'>;
}

/**
 * Open Graph preview. `large` puts the image (or a playable video poster) on top; `compact` is a
 * text row with a thumbnail on the right. The title is the link; the whole text area is its target.
 */
export function LinkBlock({ block }: LinkBlockProps) {
  const { i18n } = useTranslation();
  const layout = block.layout ?? (block.image || block.remoteImage ? 'large' : 'compact');
  const meta = linkMeta(block, i18n.language);
  const external = { href: block.url, target: '_blank', rel: 'noreferrer' } as const;

  const text = (
    <div className="relative flex min-w-0 flex-1 flex-col gap-1">
      <p className="flex min-w-0 items-center gap-1.5 text-xs text-fg-muted">
        <LinkFavicon link={block} />
        <span className="truncate">{meta}</span>
      </p>
      <a
        {...external}
        className="line-clamp-2 text-sm font-medium text-fg outline-none after:absolute after:-inset-2 after:rounded-lg focus-visible:after:ring-2 focus-visible:after:ring-line-strong"
      >
        {block.title}
      </a>
      {block.description ? (
        <p
          className={cn(
            'text-sm text-fg-secondary',
            layout === 'large' ? 'line-clamp-2' : 'line-clamp-1',
          )}
        >
          {block.description}
        </p>
      ) : null}
    </div>
  );

  if (layout === 'compact') {
    return (
      <BlockCard
        narrow
        className="flex items-center gap-4 p-3 pl-4 transition-colors duration-(--duration-fast) hover:bg-raised"
      >
        {text}
        {block.image ? (
          <img
            src={block.image}
            alt=""
            className="size-16 shrink-0 rounded-lg bg-inset object-cover"
          />
        ) : block.remoteImage ? (
          <RemoteImagePlaceholder
            remote={block.remoteImage}
            variant="thumb"
            className="size-16 shrink-0 rounded-lg"
          />
        ) : null}
      </BlockCard>
    );
  }

  return (
    <BlockCard narrow className="max-w-120">
      {block.image && block.video ? (
        <VideoPlayer
          poster={block.image}
          title={block.title}
          durationSeconds={block.video.durationSeconds}
          className="aspect-video"
        />
      ) : block.image ? (
        <a {...external} tabIndex={-1} aria-hidden className="block aspect-[1.91] bg-inset">
          <img
            src={block.image}
            alt={block.imageAlt ?? ''}
            className="size-full object-cover transition-opacity duration-(--duration-fast) hover:opacity-90"
          />
        </a>
      ) : block.remoteImage ? (
        <RemoteImagePlaceholder remote={block.remoteImage} className="aspect-[1.91]" />
      ) : null}
      <div className="p-3.5 pt-3">{text}</div>
    </BlockCard>
  );
}
