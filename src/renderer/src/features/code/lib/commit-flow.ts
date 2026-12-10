/** What the primary button in the commit panel does next. */
export type CommitStage = 'stage' | 'commit' | 'push' | 'create-pr' | 'view-pr' | 'clean';

export interface CommitFlowInput {
  stagedCount: number;
  unstagedCount: number;
  /** Local commits not on the remote yet. */
  ahead: number;
  /** The branch already has a pull request. */
  hasPullRequest: boolean;
  /** The branch was pushed from this panel. */
  pushed: boolean;
}

/**
 * The stateful primary action: Stage files → Commit → Push → Create PR.
 * Staged work wins over everything, then unpushed commits, then opening a pull request for a
 * freshly pushed branch; leftover unstaged files come next, and finally the existing PR.
 */
export function commitStage(input: CommitFlowInput): CommitStage {
  if (input.stagedCount > 0) return 'commit';
  if (input.ahead > 0) return 'push';
  if (input.pushed && !input.hasPullRequest) return 'create-pr';
  if (input.unstagedCount > 0) return 'stage';
  if (input.hasPullRequest) return 'view-pr';
  return 'clean';
}

/** Local state of a worktree's commit flow. */
export interface CommitFlowState {
  ahead: number;
  pushed: boolean;
  /** Pull request opened from this panel. */
  createdPr?: number;
}

export type CommitFlowEvent =
  { type: 'commit' } | { type: 'push' } | { type: 'create-pr'; number: number };

/** Applies one step of the flow. */
export function reduceCommitFlow(state: CommitFlowState, event: CommitFlowEvent): CommitFlowState {
  switch (event.type) {
    case 'commit':
      return { ...state, ahead: state.ahead + 1, pushed: false };
    case 'push':
      return { ...state, ahead: 0, pushed: true };
    case 'create-pr':
      return { ...state, createdPr: event.number };
  }
}
