import type {
  DiffNoteView,
  GitProfileView,
  RepoView,
  SourceControlView,
  WorktreeView,
} from '@koda/contracts/entities/code';
import type {
  ExplanationEvent,
  IssueView,
  PipelineView,
  PullRequestView,
  ReviewCommentView,
} from '@koda/contracts/entities/forge';
import type { Task } from '@/domain';
import type { OutputOf } from '../../procedures';
import { fail, type MockKernel } from '../kernel';
import { seedProjects } from './seed';
import { MockTerminals } from './terminal-state';

type Stash = { at: string; message: string; changes: SourceControlView['changes'] };
export type Diff = OutputOf<'code.diff'>;
export type Panel = {
  changes: SourceControlView['changes'];
  diffs: Diff[];
  committed: Set<string>;
  commits: SourceControlView['recentCommits'];
  stashes: Stash[];
  ahead: number;
  behind: number;
  pushed: boolean;
};
export type Review = {
  realpath: string;
  setup: string[];
  archive: string[];
  approved: Set<'setup' | 'archive'>;
};
export type ProfileUndo = {
  token: string;
  client: string;
  until: number;
  profiles: GitProfileView[];
  before: Map<string, RepoView['gitProfileId']>;
  after: string;
};
export class MockCode {
  readonly repos = new Map<string, RepoView>();
  readonly reviews = new Map<string, Review>();
  readonly panels = new Map<string, Panel>();
  readonly notes = new Map<string, DiffNoteView>();
  readonly deletedSources = new Set<string>();
  readonly pullAccounts = new Map<string, string>();
  readonly pulls = new Map<string, PullRequestView>();
  readonly timeline = new Map<string, ReviewCommentView[]>();
  readonly files = new Map<string, Diff[]>();
  readonly assignments = new Map<string, OutputOf<'code.assignIssue'>['value'] & { task: Task }>();
  readonly issues = new Map<string, IssueView>();
  readonly pipelines = new Map<string, PipelineView>();
  readonly explanations = new Map<
    string,
    {
      id: OutputOf<'code.explainFailure'>['value']['explanationId'];
      key: string;
      accountId: string;
      repoId: string;
      pipelineId: string;
      events: ExplanationEvent[];
    }
  >();
  readonly hosts: OutputOf<'code.listHosts'> = [];
  readonly terminals: MockTerminals;
  readonly profiles: GitProfileView[] = [];
  undo?: ProfileUndo;
  constructor(kernel: MockKernel, demo: boolean) {
    this.terminals = new MockTerminals(kernel);
    seedProjects(this, demo);
  }
  repo(id: string) {
    return this.repos.get(id) ?? fail('code.repo_not_found');
  }
  tree(id: string): WorktreeView {
    for (const repo of this.repos.values()) {
      const found = repo.worktrees.find((tree) => tree.id === id);
      if (found) return found;
    }
    fail('code.worktree_not_found');
  }
  active(id: string) {
    const tree = this.tree(id);
    if (tree.state !== 'ready') fail('code.worktree_not_found');
    return tree;
  }
  panel(id: string) {
    return this.panels.get(this.active(id).id) ?? fail('code.worktree_not_found');
  }
  scoped(scope: string) {
    return [...this.notes.values()].filter((n) => n.scope === scope);
  }
}
export function cleanPanel(commits: Panel['commits'] = []): Panel {
  return {
    changes: [],
    diffs: [],
    committed: new Set(),
    commits,
    stashes: [],
    ahead: 0,
    behind: 0,
    pushed: false,
  };
}
