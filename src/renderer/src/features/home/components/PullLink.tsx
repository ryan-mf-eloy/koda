import { GitPullRequest } from 'lucide-react';
import { Link } from 'react-router';
import type { PullRequest } from '@/domain';
import { rowLink } from '../lib/styles';

export interface PullLinkProps {
  pull: PullRequest;
  /** `owner/name` of its repository. */
  repo: string;
}

/** A pull request waiting for review. Opens it. */
export function PullLink({ pull, repo }: PullLinkProps) {
  return (
    <Link to={`/code/${pull.repoId}/pulls/${pull.number}`} className={rowLink}>
      <GitPullRequest aria-hidden strokeWidth={1.75} className="size-4 shrink-0 text-fg-muted" />
      <span className="shrink-0 text-fg-muted tabular">#{pull.number}</span>
      <span className="min-w-0 flex-1 truncate text-fg">{pull.title}</span>
      <span className="shrink-0 font-mono text-xs text-fg-muted">{repo}</span>
    </Link>
  );
}
