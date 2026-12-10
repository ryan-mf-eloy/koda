import type {
  Agent,
  Pipeline,
  Provider,
  PullRequest,
  Repo,
  SourceControlState,
  StatusSnapshot,
  Task,
  UsagePoint,
  User,
} from '@/domain';
import { services, useResource, type Resource } from '@/services';
import { currentWorktree, type CurrentWorktree } from '../lib/summary';

/** Everything the home screen reads, loaded in one go so the page paints at once. */
export interface HomeData {
  user: User;
  status: StatusSnapshot;
  tasks: Task[];
  agents: Agent[];
  providers: Provider[];
  /** Daily usage of the last seven days, oldest first. */
  week: UsagePoint[];
  /** Where the user is working, if a repository is open. */
  current?: CurrentWorktree;
  sourceControl?: SourceControlState;
  pipelines: Pipeline[];
  /** Pull requests across every repository. */
  pulls: PullRequest[];
  repos: Repo[];
}

async function loadHome(): Promise<HomeData> {
  const [user, status, tasks, agents, providers, report, repos] = await Promise.all([
    services.session.user(),
    services.session.status(),
    services.tasks.list(),
    services.agents.list(),
    services.providers.list(),
    services.reports.usage('7d'),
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
    agents,
    providers,
    week: report.series,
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
    week: data.week.map((point) => ({ ...point, costUsd: 0, costByProvider: {} })),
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
