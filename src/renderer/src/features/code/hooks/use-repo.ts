import type { Repo, Worktree } from '@/domain';
import { services, useResource } from '@/services';
import { useChangesStore } from '../store/changes-store';

/** The repo of the current route plus the worktree the switcher shows. */
export function useRepo(repoId: string, worktreeId?: string) {
  const repo = useResource(() => services.code.repo(repoId), [repoId]);
  const remembered = useChangesStore((state) => state.activeWorktree[repoId]);
  const data: Repo | undefined = repo.data;
  const worktree: Worktree | undefined =
    data?.worktrees.find((w) => w.id === (worktreeId ?? remembered)) ??
    data?.worktrees.find((w) => w.primary) ??
    data?.worktrees[0];
  return { status: repo.status, repo: data, worktree };
}
