import type {
  Agent,
  Pipeline,
  Provider,
  PullRequest,
  Repo,
  SourceControlState,
  StatusSnapshot,
  Task,
  TaskWorkflow,
  User,
} from '@/domain';
import {
  loadAgentViews,
  loadProfile,
  loadProviderViews,
  type Resource,
  services,
  useResource,
} from '@/services';
import { currentWorktree, type CurrentWorktree } from '../lib/summary';

/** Everything the home screen reads, loaded in one go so the page paints at once. */
export interface HomeData {
  user: User;
  status: StatusSnapshot;
  tasks: Task[];
  /** The team's workflow states, for each task's glyph and state name. */
  workflow?: TaskWorkflow;
  agents: Agent[];
  providers: Provider[];
  /** Where the user is working, if a repository is open. */
  current?: CurrentWorktree;
  sourceControl?: SourceControlState;
  pipelines: Pipeline[];
  /** Pull requests across every repository. */
  pulls: PullRequest[];
  repos: Repo[];
}

async function loadHome(): Promise<HomeData> {
  const [user, status, tasks, workflow, agents, providers, repos] = await Promise.all([
    loadProfile(),
    services.session.status(),
    services.tasks.list(),
    services.tasks.workflow(),
    loadAgentViews(),
    loadProviderViews().catch(() => []),
    services.code.repos(),
  ]);
  const current = currentWorktree(repos, status.branch);
  const [pulls, sourceControl, pipelines] = await Promise.all([
    Promise.all(repos.map((repo) => services.code.pullRequests(repo.id))).then((lists) =>
      lists.flat(),
    ),
    current ? services.code.sourceControl(current.worktree.id) : Promise.resolve(undefined),
    current ? services.code.pipelines(current.repo.id) : Promise.resolve([]),
  ]);
  return {
    user,
    status,
    tasks,
    workflow,
    agents,
    providers,
    current,
    sourceControl,
    pipelines,
    pulls,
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
    pipelines: [],
    pulls: [],
    repos: [],
  };
}

export function useHomeData(): Resource<HomeData> {
  return useResource(loadHome, []);
}
