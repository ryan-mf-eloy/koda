import { services, useResource } from '@/services';
export function usePullRequests(repoId: string) {
  return useResource(() => services.code.pullRequests(repoId), [repoId]);
}
