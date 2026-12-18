import { useQuery } from '@/services';
import { pullInput, useOpenPulls, type Checkout } from '@/services/code';
import { worktreePull } from '../lib/worktree-pull';

export function useWorktreePull(worktree: Checkout) {
  const { repoId, pullRequestNumber } = worktree;
  const { items } = useOpenPulls(repoId);
  const linked = useQuery('code.getPull', pullInput(repoId, pullRequestNumber ?? 0), {
    enabled: !!pullRequestNumber,
  });
  return (pullRequestNumber ? linked.data : undefined) ?? worktreePull(items, worktree);
}
