import type { PullRequest, Worktree } from '@/domain';

/**
 * The pull request a worktree belongs to. The workspace links them by number;
 * when it does not, the PR whose source branch is the worktree's branch.
 */
export function worktreePull<T extends Pick<PullRequest, 'number' | 'sourceBranch'>>(
  pulls: readonly T[] | undefined,
  worktree: Worktree | undefined,
): T | undefined {
  if (!pulls || !worktree) return undefined;
  return worktree.pullRequestNumber
    ? pulls.find((pr) => pr.number === worktree.pullRequestNumber)
    : pulls.find((pr) => pr.sourceBranch === worktree.branch);
}

/** The worktree checked out for a pull request, if any. */
export function pullWorktree(
  worktrees: readonly Worktree[] | undefined,
  pr: Pick<PullRequest, 'number' | 'sourceBranch'> | undefined,
): Worktree | undefined {
  if (!worktrees || !pr) return undefined;
  return worktrees.find((w) =>
    w.pullRequestNumber ? w.pullRequestNumber === pr.number : w.branch === pr.sourceBranch,
  );
}
