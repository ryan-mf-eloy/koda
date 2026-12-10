import { useMemo } from 'react';
import { services, useResource } from '@/services';
import { withOpenedPulls } from '../lib/opened-pull';
import { useChangesStore } from '../store/changes-store';

/** A repo's pull requests, including the ones opened from the Changes flow this session. */
export function usePullRequests(repoId: string) {
  const pulls = useResource(() => services.code.pullRequests(repoId), [repoId]);
  const opened = useChangesStore((s) => s.openedPulls[repoId]);
  const data = useMemo(
    () => (pulls.data ? withOpenedPulls(pulls.data, opened) : undefined),
    [pulls.data, opened],
  );
  return { status: pulls.status, data };
}
