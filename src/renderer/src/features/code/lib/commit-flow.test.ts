import { describe, expect, it } from 'vitest';
import {
  commitStage,
  reduceCommitFlow,
  type CommitFlowInput,
  type CommitFlowState,
} from './commit-flow';

const input = (overrides: Partial<CommitFlowInput> = {}): CommitFlowInput => ({
  stagedCount: 0,
  unstagedCount: 0,
  ahead: 0,
  hasPullRequest: false,
  pushed: false,
  ...overrides,
});

describe('commitStage', () => {
  it('offers Commit while anything is staged, even with unpushed commits', () => {
    expect(commitStage(input({ stagedCount: 2, unstagedCount: 3, ahead: 2 }))).toBe('commit');
  });

  it('offers Push when local commits are ahead', () => {
    expect(commitStage(input({ ahead: 1, unstagedCount: 2 }))).toBe('push');
  });

  it('offers Create PR after pushing a branch without one', () => {
    expect(commitStage(input({ pushed: true, unstagedCount: 1 }))).toBe('create-pr');
    expect(commitStage(input({ pushed: true, hasPullRequest: true }))).toBe('view-pr');
  });

  it('offers Stage when only unstaged changes remain', () => {
    expect(commitStage(input({ unstagedCount: 3 }))).toBe('stage');
  });

  it('falls back to the existing PR, then to clean', () => {
    expect(commitStage(input({ hasPullRequest: true }))).toBe('view-pr');
    expect(commitStage(input())).toBe('clean');
  });
});

describe('reduceCommitFlow', () => {
  it('walks Stage → Commit → Push → Create PR', () => {
    let state: CommitFlowState = { ahead: 0, pushed: false };
    let files = { stagedCount: 0, unstagedCount: 2 };
    const stage = () =>
      commitStage({ ...files, ...state, hasPullRequest: state.createdPr !== undefined });

    expect(stage()).toBe('stage');
    files = { stagedCount: 2, unstagedCount: 0 };
    expect(stage()).toBe('commit');

    state = reduceCommitFlow(state, { type: 'commit' });
    files = { stagedCount: 0, unstagedCount: 0 };
    expect(state).toEqual({ ahead: 1, pushed: false });
    expect(stage()).toBe('push');

    state = reduceCommitFlow(state, { type: 'push' });
    expect(state).toEqual({ ahead: 0, pushed: true });
    expect(stage()).toBe('create-pr');

    state = reduceCommitFlow(state, { type: 'create-pr', number: 419 });
    expect(state.createdPr).toBe(419);
    expect(stage()).toBe('view-pr');
  });

  it('marks the branch unpushed again after a new commit', () => {
    const state = reduceCommitFlow({ ahead: 0, pushed: true }, { type: 'commit' });
    expect(state).toEqual({ ahead: 1, pushed: false });
  });
});
