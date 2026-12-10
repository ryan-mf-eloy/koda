import { useEffect, useRef, useState } from 'react';
import type { KnowledgeItem } from '@/domain';
import { advanceIndexing, forgetFresh, isFresh } from '../lib/knowledge';

const TICK_MS = 320;
const STEP = 0.09;

/**
 * Progress of items still indexing, kept across remounts (e.g. switching sections). An entry is
 * dropped as soon as its item is indexed or removed (`forgetIndexing`).
 */
const progress = new Map<string, number>();

/** Stop simulating an item (it was removed): drops its saved progress. */
export function forgetIndexing(id: string) {
  progress.delete(id);
  forgetFresh(id);
}

/**
 * The item as it should look right now: something just added indexes on its own (mock) and
 * turns ready; everything else is shown as stored. When it is ready, `onIndexed` writes that back
 * to wherever the item is stored (a draft); it is asked again on the next render until the stored
 * item says so, so an update that raced with another one is not lost.
 */
export function useIndexing(item: KnowledgeItem, onIndexed?: () => void): KnowledgeItem {
  const live = item.status === 'indexing' && isFresh(item.id);
  const [shown, setShown] = useState<KnowledgeItem>(() => {
    const saved = progress.get(item.id);
    return saved === undefined ? item : advanceIndexing({ ...item, progress: saved }, 0);
  });
  // A retried item comes back as indexing: start over from what is stored.
  const [stored, setStored] = useState(item.status);
  if (stored !== item.status) {
    setStored(item.status);
    setShown(item);
  }
  const done = shown.status !== 'indexing';
  const report = useRef(onIndexed);
  useEffect(() => {
    report.current = onIndexed;
  });

  useEffect(() => {
    if (!live || done) return;
    const timer = window.setInterval(() => {
      setShown((current) => {
        const next = advanceIndexing(current, STEP);
        if (next.status === 'indexing') progress.set(item.id, next.progress ?? 0);
        else progress.delete(item.id);
        return next;
      });
    }, TICK_MS);
    return () => window.clearInterval(timer);
  }, [live, done, item.id]);

  useEffect(() => {
    if (item.status !== 'indexing') forgetFresh(item.id);
    else if (live && done) report.current?.();
  });

  return live ? { ...item, status: shown.status, progress: shown.progress } : item;
}
