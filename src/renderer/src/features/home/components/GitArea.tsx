import { GitBranch } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { Pipeline, PullRequest, SourceControlState } from '@/domain';
import { Button } from '@/design-system/primitives';
import { cn } from '@/shared/lib/cn';
import { changeTotals, type CurrentWorktree } from '../lib/summary';
import { heroNumber } from '../lib/styles';
import { HomeArea } from './HomeArea';
import { PipelineLink } from './PipelineLink';
import { PullLink } from './PullLink';

export interface GitAreaProps {
  current?: CurrentWorktree;
  sourceControl?: SourceControlState;
  /** Pull requests waiting for review, across repositories. */
  reviews: PullRequest[];
  pipeline?: Pipeline;
  /** `owner/name` of a repository id. */
  repoLabel: (repoId: string) => string;
  index: number;
}

const MAX_PULLS = 2;

/** Where the code stands: branch, uncommitted work, reviews waiting and the latest CI run. */
export function GitArea({
  current,
  sourceControl,
  reviews,
  pipeline,
  repoLabel,
  index,
}: GitAreaProps) {
  const { t, i18n } = useTranslation('home');
  const number = (value: number) => value.toLocaleString(i18n.language);
  const to = current ? `/code/${current.repo.id}` : '/code';

  if (!current) {
    return (
      <HomeArea id="git" title={t('git.title')} to={to} linkLabel={t('git.open')} index={index}>
        <div className="flex flex-1 flex-col items-start justify-center gap-3">
          <p className="max-w-80 text-sm text-fg-secondary">{t('git.empty')}</p>
          <Button asChild size="sm">
            <Link to="/integrations">{t('git.connect')}</Link>
          </Button>
        </div>
      </HomeArea>
    );
  }

  const { repo, worktree } = current;
  const totals = changeTotals(sourceControl?.changes ?? []);
  const branch = sourceControl?.branch ?? worktree.branch;

  return (
    <HomeArea id="git" title={t('git.title')} to={to} linkLabel={t('git.open')} index={index}>
      <div className="flex flex-1 flex-col gap-2">
        <Link
          to={`/code/${repo.id}/changes/${worktree.id}`}
          className="-mx-2 flex min-w-0 flex-col gap-1 rounded-md px-2 py-1 transition-colors duration-(--duration-fast) ease-out outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="sr-only">{t('git.changes')}: </span>
          <span className="flex min-w-0 items-center gap-1.5 font-mono text-xs text-fg-muted">
            <span className="shrink-0 text-fg-secondary">
              {repo.owner}/{repo.name}
            </span>
            <GitBranch aria-hidden strokeWidth={1.75} className="size-3.5 shrink-0" />
            <span className="truncate">{branch}</span>
          </span>
          <span className="flex items-baseline gap-2">
            <span className={cn(heroNumber, totals.files === 0 && 'text-fg-muted')}>
              {totals.files}
            </span>
            <span className="min-w-0 truncate text-sm text-fg-secondary">
              {totals.files ? t('git.files', { count: totals.files }) : t('git.clean')}
            </span>
            {totals.files ? (
              <span className="ml-auto shrink-0 font-mono text-xs tabular">
                <span className="text-success">+{number(totals.added)}</span>{' '}
                <span className="text-danger">−{number(totals.removed)}</span>
              </span>
            ) : null}
          </span>
        </Link>
      </div>
      <div className="flex flex-col border-t border-line pt-3">
        {reviews.length ? (
          <ul className="flex flex-col">
            {reviews.slice(0, MAX_PULLS).map((pull) => (
              <li key={`${pull.repoId}-${pull.number}`}>
                <PullLink pull={pull} repo={repoLabel(pull.repoId)} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="flex h-9 items-center text-sm text-fg-muted">{t('git.noReviews')}</p>
        )}
        {pipeline ? (
          <PipelineLink pipeline={pipeline} />
        ) : (
          <p className="flex h-9 items-center text-sm text-fg-muted">{t('git.noCi')}</p>
        )}
      </div>
    </HomeArea>
  );
}
