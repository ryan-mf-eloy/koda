import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Reveal } from '@/design-system/motion';
import { useAgentLiveStore, resolveAgentLive } from '@/shared/agents';
import { formatMoney } from '@/shared/lib/format';
import type { HomeData } from '../hooks/use-home-data';
import { useShortWindow } from '../hooks/use-short-window';
import {
  activeTasks,
  openPullRequests,
  recentPipelines,
  summarizeAgents,
  summarizeTasks,
  tasksByAgent,
  tightestLimit,
} from '../lib/summary';
import { GitSection } from './GitSection';
import { HomeHeader } from './HomeHeader';
import { TasksSection } from './TasksSection';
import { TeamColumn } from './TeamColumn';

export interface HomeSummaryProps {
  data: HomeData;
  /** Ignore the live store (the fresh-workspace preview). */
  stillAgents?: boolean;
}

/**
 * The header line and two columns from one load: the team on the left (who is doing what), the
 * work on the right (tasks, then git). No surfaces — a hairline between the columns and headings.
 */
export function HomeSummary({ data, stillAgents = false }: HomeSummaryProps) {
  const { i18n } = useTranslation('home');
  const live = useAgentLiveStore((state) => state.live);
  const now = useMemo(() => new Date(), []);
  const short = useShortWindow();

  const tasks = useMemo(() => summarizeTasks(data.tasks, now), [data.tasks, now]);
  const active = useMemo(() => activeTasks(data.tasks), [data.tasks]);
  const byAgent = useMemo(() => tasksByAgent(data.tasks), [data.tasks]);
  const agents = useMemo(
    () =>
      summarizeAgents(data.agents, (agent) =>
        stillAgents ? { mood: agent.mood } : resolveAgentLive(agent, live[agent.id]),
      ),
    [data.agents, live, stillAgents],
  );
  const limit = useMemo(() => tightestLimit(data.providers), [data.providers]);
  const pulls = useMemo(() => openPullRequests(data.pulls), [data.pulls]);
  const pipelines = useMemo(() => recentPipelines(data.pipelines), [data.pipelines]);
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
        cost={formatMoney(
          data.status.todayCostUsd,
          { partial: data.status.today.unpricedRequests > 0 },
          i18n.language,
        )}
        limit={limit}
      />
      <div className="grid gap-y-8 @3xl/home:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        <Reveal index={1} delay={0.04} className="min-w-0 @3xl/home:pr-8">
          <TeamColumn
            summary={agents}
            tasksByAgent={byAgent}
            workflow={data.workflow}
            short={short}
            still={stillAgents}
          />
        </Reveal>
        <Reveal
          index={2}
          delay={0.04}
          className="@container/work flex min-w-0 flex-col gap-5 @3xl/home:border-l @3xl/home:border-line @3xl/home:pl-8 [@media(min-height:860px)]:gap-7"
        >
          <TasksSection
            summary={tasks}
            active={active}
            agents={data.agents}
            workflow={data.workflow}
            max={short ? 5 : 7}
          />
          <GitSection
            current={data.current}
            sourceControl={data.sourceControl}
            partialActivity={data.partialActivity}
            pulls={pulls}
            pipelines={pipelines}
            repoLabel={repoLabel}
            maxPulls={short ? 3 : 4}
            maxPipelines={short ? 2 : 3}
            now={now}
          />
        </Reveal>
      </div>
    </div>
  );
}
