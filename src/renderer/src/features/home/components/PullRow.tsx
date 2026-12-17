import { GitPullRequest, GitPullRequestDraft } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { HomePull as PullRequest } from '../lib/summary';
import { StatusGlyph, type AgentStatus } from '@/design-system/primitives';
import { cn } from '@/shared/lib/cn';
import { checksState, pullStatus, type ChecksState, type PullStatus } from '../lib/summary';
import { rowLink } from '../lib/styles';

export interface PullRowProps {
  pull: PullRequest;
  /** `owner/name` of its repository. */
  repo: string;
}

const statusText: Record<PullStatus, string> = {
  draft: 'text-fg-muted',
  'changes-requested': 'text-warning',
  'review-required': 'text-fg-secondary',
  approved: 'text-success',
};

const checkGlyph: Record<Exclude<ChecksState, 'none'>, AgentStatus> = {
  failure: 'failed',
  running: 'working',
  success: 'done',
};

/** `⑂ #412  Read pricing plans from config   Changes requested  ✕`. Opens the pull request. */
export function PullRow({ pull, repo }: PullRowProps) {
  const { t } = useTranslation('home');
  const status = pullStatus(pull);
  const checks = checksState(pull);
  const Icon = status === 'draft' ? GitPullRequestDraft : GitPullRequest;

  return (
    <Link to={`/code/${pull.repoId}/pulls/${pull.number}`} title={repo} className={rowLink}>
      <Icon aria-hidden strokeWidth={1.75} className="size-3.5 shrink-0 text-fg-muted" />
      <span className="w-[34px] shrink-0 text-xs text-fg-muted tabular">#{pull.number}</span>
      <span className="min-w-0 flex-1 truncate text-fg">{pull.title}</span>
      <span className="hidden shrink-0 truncate text-xs text-fg-muted @lg/work:inline">
        {pull.author.name}
      </span>
      <span className={cn('shrink-0 text-xs', statusText[status])}>{t(`git.pull.${status}`)}</span>
      {checks === 'none' ? (
        <span aria-hidden className="size-3.5 shrink-0" />
      ) : (
        <StatusGlyph status={checkGlyph[checks]} size={14} label={t(`git.checks.${checks}`)} />
      )}
    </Link>
  );
}
