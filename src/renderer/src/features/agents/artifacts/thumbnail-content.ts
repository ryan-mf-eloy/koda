import type { Artifact } from '@/domain';
import { services } from '@/services';
import { trimForThumbnail, type ThumbnailContent } from './thumbnail';

const cache = new Map<string, Promise<ThumbnailContent | undefined>>();

/**
 * The trimmed preview content of an artifact, loaded once per version and shared by every
 * thumbnail that shows it (grid, list and the agent panel).
 */
export function loadThumbnailContent(artifact: Artifact): Promise<ThumbnailContent | undefined> {
  const key = `${artifact.id}@${artifact.updatedAt}`;
  let entry = cache.get(key);
  if (!entry) {
    entry = services.agents
      .artifactContent(artifact)
      .then((content) => (content ? trimForThumbnail(content) : undefined));
    entry.catch(() => cache.delete(key));
    cache.set(key, entry);
  }
  return entry;
}
