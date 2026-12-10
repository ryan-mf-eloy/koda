import { CircleCheck, FileWarning, MessageSquare } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ReviewComment } from '@/domain';
import { Avatar, SplitButton, Textarea, toast } from '@/design-system/primitives';
import { prKey, useReviewStore, type ReviewAction } from '../../store/review-store';

export interface CommentBoxProps {
  repoId: string;
  number: number;
  userName: string;
  disabled?: boolean;
}

const icons = {
  comment: <MessageSquare strokeWidth={1.75} />,
  approve: <CircleCheck strokeWidth={1.75} />,
  'request-changes': <FileWarning strokeWidth={1.75} />,
} as const;

/** New comment with Comment / Approve / Request changes. */
export function CommentBox({ repoId, number, userName, disabled }: CommentBoxProps) {
  const { t } = useTranslation('code');
  const key = prKey(repoId, number);
  const addComment = useReviewStore((s) => s.addComment);
  const submitReview = useReviewStore((s) => s.submitReview);
  const [body, setBody] = useState('');
  const [action, setAction] = useState<ReviewAction>('comment');

  const submit = () => {
    const comment: ReviewComment | undefined = body.trim()
      ? {
          id: `${key}-c${Date.now()}`,
          author: { name: userName, kind: 'human' },
          at: new Date().toISOString(),
          body: body.trim(),
          review:
            action === 'approve'
              ? 'approved'
              : action === 'request-changes'
                ? 'changes-requested'
                : undefined,
        }
      : undefined;
    if (action === 'comment') {
      if (comment) addComment(key, comment);
    } else {
      submitReview(
        key,
        action,
        comment ?? {
          id: `${key}-c${Date.now()}`,
          author: { name: userName, kind: 'human' },
          at: new Date().toISOString(),
          body: t(action === 'approve' ? 'review.defaultApprove' : 'review.defaultChanges'),
          review: action === 'approve' ? 'approved' : 'changes-requested',
        },
      );
      toast({
        title: t(`review.submitted.${action}`),
        tone: action === 'approve' ? 'success' : 'warning',
        duration: 2500,
      });
    }
    setBody('');
    setAction('comment');
  };

  return (
    <div className="flex gap-3">
      <Avatar name={userName || ' '} size="lg" className="mt-1" />
      <div className="flex min-w-0 flex-1 flex-col gap-2 rounded-lg border border-line bg-surface p-3">
        <Textarea
          autoGrow
          minRows={3}
          maxRows={12}
          value={body}
          disabled={disabled}
          aria-label={t('review.commentLabel')}
          placeholder={t('review.commentPlaceholder')}
          onChange={(event) => setBody(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) submit();
          }}
        />
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs text-fg-muted">{t('review.markdownHint')}</span>
          <SplitButton
            variant={action === 'comment' ? 'secondary' : 'primary'}
            icon={icons[action]}
            disabled={disabled || (action === 'comment' && !body.trim())}
            onClick={submit}
            selected={action}
            menuLabel={t('review.moreActions')}
            onSelect={(value) => setAction(value as ReviewAction)}
            options={(['comment', 'approve', 'request-changes'] as const).map((value) => ({
              value,
              label: t(`review.action.${value}`),
              description: t(`review.actionHint.${value}`),
              icon: icons[value],
            }))}
          >
            {t(`review.action.${action}`)}
          </SplitButton>
        </div>
      </div>
    </div>
  );
}
