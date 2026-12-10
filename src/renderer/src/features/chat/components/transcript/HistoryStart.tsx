import { useEffect, useRef, useState, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { MascotLoader } from '@/design-system/mascots';
import { useChat } from '../chat-context';

/** How long the (simulated) fetch of older messages takes. */
export const HISTORY_MS = 900;

export interface HistoryStartProps {
  /** The scrolling viewport the top of the transcript is watched in. */
  root: RefObject<HTMLElement | null>;
}

/**
 * The top of the transcript. Scrolled into view it loads earlier messages (the lead's mascot
 * waits with its eyes), then marks the start of the conversation. Fixed height: no jump.
 */
export function HistoryStart({ root }: HistoryStartProps) {
  const { t } = useTranslation('chat');
  const { conversation, lead } = useChat();
  const marker = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<'idle' | 'loading' | 'done'>(() =>
    typeof IntersectionObserver === 'undefined' ? 'done' : 'idle',
  );

  useEffect(() => {
    const element = marker.current;
    if (!element || state !== 'idle') return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) setState('loading');
      },
      { root: root.current },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [state, root]);

  useEffect(() => {
    if (state !== 'loading') return;
    const id = window.setTimeout(() => setState('done'), HISTORY_MS);
    return () => window.clearTimeout(id);
  }, [state]);

  return (
    <div ref={marker} className="flex h-10 items-center justify-center">
      {state === 'loading' ? (
        <MascotLoader variant="inline" spec={lead?.mascot} label={t('transcript.historyLoading')} />
      ) : state === 'done' ? (
        <p className="text-xs text-fg-muted">
          {conversation.kind === 'dm' && lead
            ? t('transcript.historyStartDm', { name: lead.name })
            : t('transcript.historyStart')}
        </p>
      ) : null}
    </div>
  );
}
