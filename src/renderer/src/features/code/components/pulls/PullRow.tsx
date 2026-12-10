import { GitBranch, MessageSquare } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { PullRequest } from '@/domain';
import { Timestamp, Tooltip } from '@/design-system/primitives';
import { useEffectivePull } from '../../hooks/use-effective-pull';
import { overallChecks } from '../../lib/merge-state';
import { AuthorAvatar } from '../shared/AuthorAvatar';
import { CheckGlyph } from '../shared/CheckGlyph';
import { LabelTag } from '../shared/LabelTag';
import { PullStateIcon } from './PullStateIcon';
import { ReviewState } from './ReviewState';

export interface PullRowProps {
  pr: PullRequest;
}

/** One pull request in the list. */
export function PullRow({ pr: fixture }: PullRowProps) {
  const { t } = useTranslation('code');
  const pr = useEffectivePull(fixture);
  const checks = overallChecks(pr.checks);
  const comments = pr.comments.reduce((total, c) => total + 1 + (c.replies?.length ?? 0), 0);
  return (
    <Link
      to={`/code/${pr.repoId}/pulls/${pr.number}`}
      className="group flex items-start gap-3 border-b border-line px-6 py-2.5 transition-colors duration-(--duration-fast) last:border-b-0 hover:bg-hover"
    >
      <PullStateIcon state={pr.state} />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <span className="truncate text-sm font-medium text-fg">{pr.title}</span>
          {pr.labels.map((label) => (
            <LabelTag key={label} name={label} />
          ))}
        </div>
        <div className="flex min-w-0 items-center gap-1.5 text-xs text-fg-muted">
          <span className="tabular">#{pr.number}</span>
          <span aria-hidden>·</span>
          <AuthorAvatar author={pr.author} size="xs" />
          <span className="truncate">{t('pulls.openedBy', { name: pr.author.name })}</span>
          <span aria-hidden>·</span>
          <GitBranch strokeWidth={1.75} className="size-3 shrink-0" />
          <span className="truncate font-mono">{pr.sourceBranch}</span>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-3 pt-0.5 text-xs text-fg-muted">
        {checks !== 'none' ? (
          <Tooltip content={t(`checksSummary.${checks}`)}>
            <span className="inline-flex">
              <CheckGlyph status={checks} size={14} />
            </span>
          </Tooltip>
        ) : null}
        <ReviewState decision={pr.reviewDecision} />
        <span className="inline-flex w-8 items-center gap-1 tabular">
          {comments > 0 ? (
            <>
              <MessageSquare strokeWidth={1.75} className="size-3.5" />
              {comments}
            </>
          ) : null}
        </span>
        <Timestamp date={pr.updatedAt} className="w-10 text-right tabular" />
      </div>
    </Link>
  );
}
