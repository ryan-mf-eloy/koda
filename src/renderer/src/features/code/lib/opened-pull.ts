import type { PullRequest } from '@/domain';

export interface OpenedPullInput {
  repoId: string;
  number: number;
  branch: string;
  baseBranch: string;
  /** Newest first; the first line of the newest one becomes the title. */
  commitMessages: string[];
  author: string;
  added: number;
  removed: number;
  filesChanged: number;
  at: string;
}

/** The pull request the Changes flow opens for a freshly pushed branch (simulated). */
export function openedPullRequest(input: OpenedPullInput): PullRequest {
  const [latest = ''] = input.commitMessages;
  const [first, ...rest] = latest.split('\n');
  return {
    repoId: input.repoId,
    number: input.number,
    title: first?.trim() || input.branch,
    body:
      rest.join('\n').trim() || input.commitMessages.map((m) => `- ${m.split('\n')[0]}`).join('\n'),
    state: 'open',
    author: { name: input.author, kind: 'human' },
    sourceBranch: input.branch,
    targetBranch: input.baseBranch,
    added: input.added,
    removed: input.removed,
    filesChanged: input.filesChanged,
    commits: Math.max(1, input.commitMessages.length),
    labels: [],
    reviewers: [],
    reviewDecision: 'review-required',
    mergeable: 'checking',
    // CI starts as soon as the pull request opens.
    checks: [{ id: 'ci', name: 'CI', status: 'queued' }],
    comments: [],
    files: [],
    createdAt: input.at,
    updatedAt: input.at,
  };
}

/** Fixture pull requests plus the ones opened this session, without duplicate numbers. */
export function withOpenedPulls(
  fixtures: readonly PullRequest[],
  opened: readonly PullRequest[] = [],
): PullRequest[] {
  const taken = new Set(fixtures.map((pr) => pr.number));
  return [...fixtures, ...opened.filter((pr) => !taken.has(pr.number))];
}
