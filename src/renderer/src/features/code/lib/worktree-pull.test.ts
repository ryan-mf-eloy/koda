import { describe, expect, it } from 'vitest';
import type { PullRequest, Worktree } from '@/domain';
import { pullWorktree, worktreePull } from './worktree-pull';

const pr = (number: number, sourceBranch: string) => ({ number, sourceBranch }) as PullRequest;
const wt = (id: string, branch: string, pullRequestNumber?: number) =>
  ({ id, branch, pullRequestNumber }) as Worktree;

describe('worktreePull', () => {
  const pulls = [pr(412, 'feature/a'), pr(409, 'fix/b')];

  it('prefers the linked PR number over the branch', () => {
    expect(worktreePull(pulls, wt('w', 'fix/b', 412))?.number).toBe(412);
  });

  it('falls back to the branch name', () => {
    expect(worktreePull(pulls, wt('w', 'fix/b'))?.number).toBe(409);
    expect(worktreePull(pulls, wt('w', 'nope'))).toBeUndefined();
  });

  it('finds the worktree of a PR both ways', () => {
    const worktrees = [wt('one', 'other', 412), wt('two', 'fix/b')];
    expect(pullWorktree(worktrees, pulls[0])?.id).toBe('one');
    expect(pullWorktree(worktrees, pulls[1])?.id).toBe('two');
    expect(pullWorktree(worktrees, pr(1, 'x'))).toBeUndefined();
  });
});
