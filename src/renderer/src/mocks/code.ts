import type { Issue, Pipeline, PullRequest, SourceControlState, TerminalSession } from '@/domain';

/** Owned by features/code. */
export const sourceControlByWorktree: Record<string, SourceControlState> = {};
export const pullRequests: PullRequest[] = [];
export const issues: Issue[] = [];
export const pipelines: Pipeline[] = [];
export const terminalsByWorktree: Record<string, TerminalSession[]> = {};
