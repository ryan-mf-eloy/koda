import type { PullRequestView } from '@koda/contracts/entities/forge';

export function retainDetail(summary: PullRequestView, previous: PullRequestView | null) {
  if (
    !previous ||
    summary.repoId !== previous.repoId ||
    summary.number !== previous.number ||
    summary.createdAt !== previous.createdAt ||
    summary.headSha !== previous.headSha ||
    summary.sourceBranch !== previous.sourceBranch ||
    summary.targetBranch !== previous.targetBranch
  )
    return summary;
  return {
    ...summary,
    commentCount: summary.commentCount ?? previous.commentCount,
    comments: previous.comments,
    checks: previous.checks,
  };
}

export function pullSummary(p: PullRequestView) {
  return {
    ...p,
    comments: p.comments.slice(-3),
    checks: p.checks.map(({ log: _log, ...check }) => check),
  };
}
