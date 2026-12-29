import { asRecord } from '../procedures';
import type { QueryCache } from './query-cache';

/**
 * Several task commands answer something else than the task (`tasks.start` a run, `tasks.comment`
 * an entry, `tasks.stop` nothing), and the history is never in the answer. The change-feed item of
 * the user's own command is skipped as already applied (L30 §5.4), so what the answer did not
 * replace is read again here.
 */
export function invalidateTask(cache: QueryCache, entity: string, value: unknown): void {
  const id = entity.slice(entity.indexOf('/') + 1);
  const answered = asRecord(value)['id'] === id;
  for (const entry of cache.all()) {
    if (!entry.topics.some((topic) => topic.form === 'entity' && topic.entityId === id)) continue;
    if (answered && asRecord(entry.data)['id'] === id) continue;
    cache.invalidate(entry);
  }
}
