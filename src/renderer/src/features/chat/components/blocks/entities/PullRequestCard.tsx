import { GitMerge, GitPullRequest, GitPullRequestClosed, GitPullRequestDraft } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import type { PullRequest } from '@/domain';
import { Badge, Button, toast } from '@/design-system/primitives';
import { services, useResource } from '@/services';
import { cn } from '@/shared/lib/cn';
import { BlockCard } from '../BlockCard';
import { useBlocksT } from '../use-blocks-t';
import { ChecksLine } from './ChecksLine';
import { EntitySkeleton, EntityUnavailable } from './EntityState';
import { Reviewers } from './Reviewers';

const stateStyle: Record<
  PullRequest['state'],
  { icon: typeof GitPullRequest; tone: 'success' | 'neutral' | 'ai' | 'danger'; text: string }
> = {
  open: { icon: GitPullRequest, tone: 'success', text: 'text-success' },
  draft: { icon: GitPullRequestDraft, tone: 'neutral', text: 'text-fg-muted' },
  merged: { icon: GitMerge, tone: 'ai', text: 'text-ai' },
  closed: { icon: GitPullRequestClosed, tone: 'danger', text: 'text-danger' },
};

export interface PullRequestCardProps {
  repoId: string;
  number: number;
}

/** PR reference: state, number and title, branches, size, checks, reviewers and actions. */
export function PullRequestCard({ repoId, number }: PullRequestCardProps) {
  const { t } = useBlocksT();
  const navigate = useNavigate();
  const [queued, setQueued] = useState(false);
  const resource = useResource(() => services.code.pullRequest(repoId, number), [repoId, number]);

  if (resource.status === 'loading') return <EntitySkeleton label={t('entity.loading')} />;
  const pr = resource.data;
  if (!pr) return <EntityUnavailable text={t('entity.prUnavailable', { repo: repoId, number })} />;

  const style = stateStyle[pr.state];
  const href = `/code/${pr.repoId}/pulls/${pr.number}`;
  const canMerge = pr.state === 'open' || pr.state === 'draft';

  const queueMerge = () => {
    setQueued(true);
    toast({ title: t('pr.queuedToast', { number: pr.number }), tone: 'success' });
  };

  return (
    <BlockCard narrow className="flex flex-col">
      <div className="flex items-start gap-3 p-3 pb-2.5">
        <style.icon
          strokeWidth={1.75}
          className={cn('mt-0.5 size-4 shrink-0', style.text)}
          aria-hidden
        />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <Link to={href} className="flex min-w-0 items-baseline gap-2 rounded-xs hover:underline">
            <span className="shrink-0 font-mono text-xs text-fg-muted">#{pr.number}</span>
            <span className="truncate text-sm font-medium text-fg">{pr.title}</span>
          </Link>
          <p className="flex min-w-0 items-center gap-2 font-mono text-xs text-fg-muted">
            <span className="truncate">
              {pr.sourceBranch} → {pr.targetBranch}
            </span>
            <span className="shrink-0 text-success">+{pr.added}</span>
            <span className="-ml-1 shrink-0 text-danger">−{pr.removed}</span>
          </p>
        </div>
        <Badge tone={style.tone} size="sm" className="shrink-0">
          {t(`pr.state.${pr.state}`)}
        </Badge>
      </div>
      <div className="flex flex-col gap-2 border-t border-line px-3 py-2.5 text-xs text-fg-secondary">
        <ChecksLine checks={pr.checks} />
        <Reviewers reviewers={pr.reviewers} />
      </div>
      <div className="flex items-center justify-end gap-1.5 border-t border-line bg-inset/40 px-3 py-2">
        <Button size="sm" variant="ghost" onClick={() => navigate(href)}>
          {t('pr.review')}
        </Button>
        {canMerge ? (
          <Button
            size="sm"
            variant={queued ? 'secondary' : 'primary'}
            icon={<GitMerge strokeWidth={1.75} />}
            disabled={queued}
            onClick={queueMerge}
          >
            {queued ? t('pr.queued') : t('pr.mergeWhenReady')}
          </Button>
        ) : null}
      </div>
    </BlockCard>
  );
}
