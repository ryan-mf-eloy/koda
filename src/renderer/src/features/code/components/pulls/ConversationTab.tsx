import { GitMerge } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { PullRequest } from '@/domain';
import { AgentAvatar } from '@/design-system/mascots';
import { Button, toast } from '@/design-system/primitives';
import { useAgents } from '../../hooks/use-agents';
import { prKey, useReviewStore } from '../../store/review-store';
import { CommentBox } from './CommentBox';
import { ReviewThread } from './ReviewThread';
import { TimelineEvent } from './TimelineEvent';

export interface ConversationTabProps {
  pr: PullRequest;
  userName: string;
}

/** Description, timeline of reviews and threads, and the comment box. */
export function ConversationTab({ pr, userName }: ConversationTabProps) {
  const { t } = useTranslation('code');
  const { byId } = useAgents();
  const requestReview = useReviewStore((s) => s.requestReview);
  const juno = byId.get('juno');
  const key = prKey(pr.repoId, pr.number);
  const timeline = [...pr.comments].sort((a, b) => a.at.localeCompare(b.at));
  const description = { id: 'description', author: pr.author, at: pr.createdAt, body: pr.body };

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-6 py-5">
      <TimelineEvent comment={{ ...description, review: undefined }} />
      {pr.state !== 'merged' && pr.state !== 'closed' && juno ? (
        <div className="flex items-center gap-2 rounded-lg border border-dashed border-line px-3 py-2 pl-12 text-sm text-fg-muted">
          <AgentAvatar agent={juno} size="sm" showStatus={false} className="-ml-9" />
          <span className="flex-1">{t('review.askJunoHint')}</span>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              requestReview(key, juno.name);
              toast({ title: t('review.askedJuno'), tone: 'info', duration: 2500 });
            }}
          >
            {t('review.askJuno')}
          </Button>
        </div>
      ) : null}
      {timeline.map((comment) =>
        comment.path ? (
          <div key={comment.id} className="pl-10">
            <ReviewThread
              thread={comment}
              file={pr.files.find((file) => file.path === comment.path)}
              cacheKey={`${key}:${comment.path}`}
              userName={userName}
            />
          </div>
        ) : (
          <TimelineEvent key={comment.id} comment={comment} />
        ),
      )}
      {pr.state === 'merged' ? (
        <div className="flex items-center gap-2 pl-2 text-sm text-fg-secondary">
          <span className="flex size-6 items-center justify-center rounded-full bg-ai-soft text-ai">
            <GitMerge strokeWidth={1.75} className="size-3.5" />
          </span>
          {t('pulls.mergedEvent', { branch: pr.targetBranch })}
        </div>
      ) : null}
      <div className="mt-2 border-t border-line pt-5">
        <CommentBox repoId={pr.repoId} number={pr.number} userName={userName} />
      </div>
    </div>
  );
}
