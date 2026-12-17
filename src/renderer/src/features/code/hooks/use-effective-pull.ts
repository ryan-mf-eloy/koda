import { useMemo } from 'react';
import { usePagedQuery } from '@/services';
import { pullInput, type PullRequestView } from '@/services/code';

/** The first page lives in the detail, later pages belong to the timeline query. */
export function useEffectivePull(pr: PullRequestView) {
  const timeline = usePagedQuery('code.pullTimeline', pullInput(pr.repoId, pr.number));
  const current = useMemo(
    () => (timeline.status === 'ready' ? { ...pr, comments: timeline.items } : pr),
    [pr, timeline.status, timeline.items],
  );
  return { pr: current, timeline };
}
