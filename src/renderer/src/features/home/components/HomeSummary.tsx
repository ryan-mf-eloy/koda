import { useMemo } from 'react';
import { useAgentLiveStore, resolveAgentLive } from '@/shared/agents';
import type { HomeData } from '../hooks/use-home-data';
import {
  latestPipeline,
  pullsAwaitingReview,
  summarizeAgents,
  summarizeTasks,
  tightestLimit,
  weekEndingToday,
} from '../lib/summary';
import { AgentsArea } from './AgentsArea';
import { CostArea } from './CostArea';
import { GitArea } from './GitArea';
import { HomeHeader } from './HomeHeader';
import { TasksArea } from './TasksArea';

export interface HomeSummaryProps {
  data: HomeData;
  /** Ignore the live store (the fresh-workspace preview). */
  stillAgents?: boolean;
}

/** The header line and the four areas, all from one load. */
export function HomeSummary({ data, stillAgents = false }: HomeSummaryProps) {
  const live = useAgentLiveStore((state) => state.live);
  const now = useMemo(() => new Date(), []);

  const tasks = useMemo(() => summarizeTasks(data.tasks, now), [data.tasks, now]);
  const agents = useMemo(
    () =>
      summarizeAgents(data.agents, (agent) =>
        stillAgents ? { mood: agent.mood } : resolveAgentLive(agent, live[agent.id]),
      ),
    [data.agents, live, stillAgents],
  );
  const limit = useMemo(() => tightestLimit(data.providers), [data.providers]);
  const reviews = useMemo(() => pullsAwaitingReview(data.pulls), [data.pulls]);
  const branch = data.sourceControl?.branch ?? data.current?.worktree.branch;
  const pipeline = useMemo(() => latestPipeline(data.pipelines, branch), [data.pipelines, branch]);
  const repoLabel = (repoId: string) => {
    const repo = data.repos.find((item) => item.id === repoId);
    return repo ? `${repo.owner}/${repo.name}` : repoId;
  };

  return (
    <div className="flex flex-col gap-5 [@media(min-height:860px)]:gap-8">
      <HomeHeader
        name={data.user.name}
        now={now}
        needsYou={tasks.needsYou.length}
        working={agents.working}
        costUsd={data.status.todayCostUsd}
      />
      <div className="grid gap-4 @3xl/home:grid-cols-2 [@media(min-height:860px)]:gap-5">
        <TasksArea summary={tasks} agents={data.agents} index={0} />
        <AgentsArea summary={agents} index={1} />
        <CostArea
          costUsd={data.status.todayCostUsd}
          tokens={data.status.todayTokens}
          week={weekEndingToday(data.week, data.status.todayCostUsd)}
          limit={limit}
          index={2}
        />
        <GitArea
          current={data.current}
          sourceControl={data.sourceControl}
          reviews={reviews}
          pipeline={pipeline}
          repoLabel={repoLabel}
          index={3}
        />
      </div>
    </div>
  );
}
