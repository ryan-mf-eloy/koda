import { ImageOff } from 'lucide-react';
import { Button } from '@/design-system/primitives';
import { cn } from '@/shared/lib/cn';
import { useBlocksT } from '../use-blocks-t';

export interface RemoteImagePlaceholderProps {
  /** The image the Core did not load (L03 §5.10): the host is not on its allow-list. */
  remote: { url: string; host: string };
  alt?: string;
  /** `tile` fills its box with the two actions; `thumb` is a small mark for a row's thumbnail. */
  variant?: 'tile' | 'thumb';
  className?: string;
}

/**
 * "Load image from <host>" with Load once and Always load from this host (L03 §5.10). Nothing is
 * fetched until the person clicks. The two actions need `media.allowOnce` and `media.addHost`,
 * which are not in contract 0.4 yet, so they show disabled with the shared "Coming soon" hint.
 */
export function RemoteImagePlaceholder({
  remote,
  alt,
  variant = 'tile',
  className,
}: RemoteImagePlaceholderProps) {
  const { t } = useBlocksT();
  const label = t('remoteImage.load', { host: remote.host });

  if (variant === 'thumb') {
    return (
      <span
        role="img"
        aria-label={label}
        title={label}
        className={cn('flex items-center justify-center bg-inset text-fg-muted', className)}
      >
        <ImageOff strokeWidth={1.75} className="size-4" aria-hidden />
      </span>
    );
  }

  return (
    <div
      role="group"
      aria-label={alt ? `${label}: ${alt}` : label}
      className={cn(
        'flex flex-col items-center justify-center gap-2.5 bg-inset p-4 text-center',
        className,
      )}
    >
      <ImageOff strokeWidth={1.75} className="size-5 text-fg-muted" aria-hidden />
      <p className="max-w-full text-xs break-words text-fg-secondary">{label}</p>
      <div className="flex flex-wrap items-center justify-center gap-1.5">
        <Button size="sm" variant="secondary" disabled>
          {t('remoteImage.once')}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled
          aria-label={t('remoteImage.always', { host: remote.host })}
        >
          {t('remoteImage.alwaysShort')}
        </Button>
      </div>
      <p className="text-2xs text-fg-muted">{t('common:coming_soon')}</p>
    </div>
  );
}
