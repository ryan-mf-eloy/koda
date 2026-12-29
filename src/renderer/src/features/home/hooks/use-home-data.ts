import type { Agent, Provider, Repo, SourceControlState, Task, TaskWorkflow, User } from '@/domain';
import {
  loadAgentViews,
  loadProfile,
  loadProviderViews,
  readQuery,
  type Resource,
  services,
  type StatusSnapshotEntity,
  useResource,
} from '@/services';
import { loadProjects, loadProjectActivity } from '@/services/code';
import {
  currentWorktree,
  type CurrentWorktree,
  type HomePull,
  type HomePipeline,
} from '../lib/summary';

/** Everything the home screen reads, loaded in one go so the page paints at once. */
export interface HomeData {
  user: User;
  status: StatusSnapshotEntity;
  tasks: Task[];
  /** The team's workflow states, for each task's glyph and state name. */
  workflow?: TaskWorkflow;
  agents: Agent[];
  providers: Provider[];
  /** Where the user is working, if a repository is open. */
  current?: CurrentWorktree;
  sourceControl?: Pick<SourceControlState, 'branch' | 'changes'> & { truncated?: boolean };
  pipelines: HomePipeline[];
  partialActivity?: boolean;
  /** Pull requests across every repository. */
  pulls: HomePull[];
  repos: Repo[];
}

async function loadHome(): Promise<HomeData> {
  const [user, status, tasks, workflow, agents, providers, repos] = await Promise.all([
    loadProfile(),
    readQuery('status.snapshot', {}),
    services.tasks.list(),
    services.tasks.workflow(),
    loadAgentViews(),
    loadProviderViews().catch(() => []),
    loadProjects(),
  ]);
  const current = currentWorktree(repos, status.branch);
  const activity = await loadProjectActivity(repos, current);
  return {
    user,
    status,
    tasks,
    workflow,
    agents,
    providers,
    current,
    ...activity,
    repos,
  };
}

/** A workspace with nothing in it yet: the same user and team, no work, no spend, no repository. */
export function freshWorkspace(data: HomeData): HomeData {
  return {
    ...data,
    status: { ...data.status, todayCostUsd: 0, todayTokens: 0, branch: undefined, ci: undefined },
    tasks: [],
    agents: data.agents.map((agent) => ({ ...agent, mood: 'idle', activity: undefined })),
    providers: data.providers.map((provider) => ({ ...provider, usage: [] })),
    current: undefined,
    sourceControl: undefined,
    partialActivity: false,
    pipelines: [],
    pulls: [],
    repos: [],
  };
}

export function useHomeData(): Resource<HomeData> {
  return useResource(loadHome, []);
}
