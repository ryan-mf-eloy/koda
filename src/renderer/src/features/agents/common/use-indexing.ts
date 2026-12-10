import { useEffect, useState } from 'react';
import type { KnowledgeItem } from '@/domain';
import { advanceIndexing, isFresh } from '../lib/knowledge';

const TICK_MS = 320;
const STEP = 0.09;

/** Progress of items added this session, kept across remounts (e.g. switching sections). */
const progress = new Map<string, number>();

/**
 * The item as it should look right now: something just added indexes on its own (mock) and
 * turns ready; everything else is shown as stored.
 */
export function useIndexing(item: KnowledgeItem): KnowledgeItem {
  const live = item.status === 'indexing' && isFresh(item.id);
  const [shown, setShown] = useState<KnowledgeItem>(() => {
    const saved = progress.get(item.id);
    return saved === undefined ? item : advanceIndexing({ ...item, progress: saved }, 0);
  });
  const done = shown.status !== 'indexing';

  useEffect(() => {
    if (!live || done) return;
    const timer = window.setInterval(() => {
      setShown((current) => {
        const next = advanceIndexing(current, STEP);
        progress.set(item.id, next.status === 'indexing' ? (next.progress ?? 0) : 1);
        return next;
      });
    }, TICK_MS);
    return () => window.clearInterval(timer);
  }, [live, done, item.id]);

  return live ? { ...item, status: shown.status, progress: shown.progress } : item;
}
