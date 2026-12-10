import { useMemo } from 'react';
import type { PullRequest } from '@/domain';
import { prKey, useReviewStore } from '../store/review-store';

/** The current user's name as listed among reviewers. */
const ME = 'Maya Costa';

/** A pull request with this session's merges, reviews, comments and re-runs applied. */
export function useEffectivePull(pr: PullRequest): PullRequest {
  const key = prKey(pr.repoId, pr.number);
  const merged = useReviewStore((s) => s.merged[key]);
  const review = useReviewStore((s) => s.reviews[key]);
  const added = useReviewStore((s) => s.comments[key]);
  const requested = useReviewStore((s) => s.requested[key]);
  const statuses = useReviewStore((s) => s.statuses);

  return useMemo(() => {
    const checks = pr.checks.map((check) => ({
      ...check,
      status: statuses[`${key}:${check.id}`] ?? check.status,
    }));
    let reviewers = pr.reviewers;
    for (const name of requested ?? []) {
      if (!reviewers.some((r) => r.name === name))
        reviewers = [...reviewers, { name, state: 'pending' }];
    }
    let reviewDecision = pr.reviewDecision;
    if (review === 'approve' || review === 'request-changes') {
      const state = review === 'approve' ? 'approved' : 'changes-requested';
      reviewers = reviewers.some((r) => r.name === ME)
        ? reviewers.map((r) => (r.name === ME ? { ...r, state } : r))
        : [...reviewers, { name: ME, state }];
      reviewDecision = reviewers.some((r) => r.state === 'changes-requested')
        ? 'changes-requested'
        : reviewers.every((r) => r.state === 'approved')
          ? 'approved'
          : pr.reviewDecision;
    }
    return {
      ...pr,
      state: merged ? 'merged' : pr.state,
      updatedAt: merged?.at ?? pr.updatedAt,
      checks,
      reviewers,
      reviewDecision,
      comments: [...pr.comments, ...(added ?? [])],
    };
  }, [pr, key, merged, review, added, requested, statuses]);
}
