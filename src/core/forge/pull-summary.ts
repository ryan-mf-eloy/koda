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

export function checkChange(current: PullRequestView, previous: PullRequestView | null) {
  const { checks } = current;
  if (!checks.length) return;
  if (
    previous?.headSha === current.headSha &&
    JSON.stringify(previous.checks) === JSON.stringify(checks)
  )
    return;
  const failed = checks.some((j) => j.status === 'failure' || j.status === 'cancelled');
  const running = checks.some((j) => j.status === 'running' || j.status === 'queued');
  // A failure is already visible while other jobs can still change the final timestamp.
  const result = failed ? 'failing' : 'passing';
  return {
    state: running && !failed ? 'running' : result,
    final: running ? undefined : result,
  } as const;
}
