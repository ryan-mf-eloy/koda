import type { LinkPreview } from '@/domain';
import { formatAudioTime } from '../media/audio';

/** "Site · Author · Dec 7" (+ the video length), the meta line of a link preview. */
export function linkMeta(link: LinkPreview, locale: string): string {
  const parts = [link.site];
  if (link.author) parts.push(link.author);
  if (link.publishedAt) {
    parts.push(
      new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' }).format(
        new Date(link.publishedAt),
      ),
    );
  }
  if (link.video) parts.push(formatAudioTime(link.video.durationSeconds));
  return parts.join(' · ');
}

/** The host of a URL without `www.`, or the URL itself when it cannot be parsed. */
export function linkHost(url: string): string {
  try {
    return new URL(url).host.replace(/^www\./, '');
  } catch {
    return url;
  }
}
