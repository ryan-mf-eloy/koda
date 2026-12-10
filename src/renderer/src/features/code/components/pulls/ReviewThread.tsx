import { CircleCheck, FileCode2, RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { DiffFile, ReviewComment } from '@/domain';
import { Button } from '@/design-system/primitives';
import { cn } from '@/shared/lib/cn';
import { useReviewStore } from '../../store/review-store';
import { CodeContext } from './CodeContext';
import { CommentBody } from './CommentBody';
import { ThreadReply } from './ThreadReply';

export interface ReviewThreadProps {
  thread: ReviewComment;
  /** The file the thread points at, for its code context (omit inside the diff). */
  file?: DiffFile;
  cacheKey: string;
  userName: string;
}

/** An inline review comment with its replies, code context and Resolve. */
export function ReviewThread({ thread, file, cacheKey, userName }: ReviewThreadProps) {
  const { t } = useTranslation('code');
  const override = useReviewStore((s) => s.resolved[thread.id]);
  const extra = useReviewStore((s) => s.replies[thread.id]);
  const toggleResolved = useReviewStore((s) => s.toggleResolved);
  const addReply = useReviewStore((s) => s.addReply);
  const resolved = override ?? thread.resolved ?? false;
  const [expanded, setExpanded] = useState(!resolved);
  const replies = [...(thread.replies ?? []), ...(extra ?? [])];

  return (
    <article
      className={cn(
        'overflow-hidden rounded-lg border border-line bg-surface font-sans',
        resolved && 'bg-canvas',
      )}
    >
      <header className="flex h-9 items-center gap-2 border-b border-line px-3 text-xs">
        <FileCode2 strokeWidth={1.75} className="size-3.5 text-fg-muted" />
        <span className="min-w-0 truncate font-mono text-fg-secondary">
          {thread.path}
          <span className="text-fg-muted">:{thread.line}</span>
        </span>
        {resolved ? (
          <span className="inline-flex items-center gap-1 text-success">
            <CircleCheck strokeWidth={1.75} className="size-3.5" />
            {t('review.resolved')}
          </span>
        ) : null}
        <span className="flex-1" />
        {resolved ? (
          <Button size="sm" variant="ghost" onClick={() => setExpanded((v) => !v)}>
            {expanded ? t('common:actions.collapse') : t('review.show')}
          </Button>
        ) : null}
      </header>
      {expanded ? (
        <>
          {file && thread.line ? (
            <CodeContext file={file} line={thread.line} cacheKey={cacheKey} />
          ) : null}
          <div className="flex flex-col gap-3 p-3">
            <CommentBody comment={thread} />
            {replies.map((reply) => (
              <CommentBody key={reply.id} comment={reply} />
            ))}
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <ThreadReply
                  userName={userName}
                  onSubmit={(body) =>
                    addReply(thread.id, {
                      id: `${thread.id}-r${Date.now()}`,
                      author: { name: userName, kind: 'human' },
                      at: new Date().toISOString(),
                      body,
                    })
                  }
                />
              </div>
              <Button
                size="md"
                variant="secondary"
                icon={
                  resolved ? <RotateCcw strokeWidth={1.75} /> : <CircleCheck strokeWidth={1.75} />
                }
                onClick={() => {
                  toggleResolved(thread.id, resolved);
                  setExpanded(resolved);
                }}
              >
                {resolved ? t('review.unresolve') : t('review.resolve')}
              </Button>
            </div>
          </div>
        </>
      ) : null}
    </article>
  );
}
