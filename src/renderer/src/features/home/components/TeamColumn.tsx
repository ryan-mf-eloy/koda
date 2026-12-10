import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { Task, TaskWorkflow } from '@/domain';
import { Button } from '@/design-system/primitives';
import { capRows, type AgentsSummary } from '../lib/summary';
import { MoreLink } from './MoreLink';
import { SectionHeading } from './SectionHeading';
import { TeamRow } from './TeamRow';

export interface TeamColumnProps {
  summary: AgentsSummary;
  tasksByAgent: Map<string, Task[]>;
  workflow?: TaskWorkflow;
  short: boolean;
  still?: boolean;
}

/** The left column: every agent, its state, what it is doing and the tasks it is on. */
export function TeamColumn({ summary, tasksByAgent, workflow, short, still }: TeamColumnProps) {
  const { t } = useTranslation('home');
  const { shown, more } = capRows(summary.team, short ? 7 : 9);
  const counts = [
    summary.needsYou ? t('agents.count.needsYou', { count: summary.needsYou }) : null,
    summary.failed ? t('agents.count.failed', { count: summary.failed }) : null,
    summary.working ? t('agents.count.working', { count: summary.working }) : null,
  ].filter(Boolean);

  return (
    <section aria-labelledby="home-agents" className="flex min-w-0 flex-col gap-2">
      <SectionHeading
        id="home-agents"
        title={t('agents.title')}
        detail={counts.length ? counts.join(' · ') : undefined}
        to="/agents"
        linkLabel={t('agents.open')}
      />
      {summary.team.length === 0 ? (
        <div className="flex flex-col items-start gap-3 py-2">
          <p className="text-sm text-fg-secondary">{t('agents.empty')}</p>
          <Button asChild size="sm">
            <Link to="/agents/new">{t('agents.create')}</Link>
          </Button>
        </div>
      ) : (
        <>
          <ul className="flex flex-col gap-1 [@media(max-height:800px)]:gap-0">
            {shown.map((entry) => (
              <TeamRow
                key={entry.agent.id}
                entry={entry}
                tasks={tasksByAgent.get(entry.agent.id) ?? []}
                maxTasks={short ? 1 : 2}
                workflow={workflow}
                still={still}
              />
            ))}
          </ul>
          {more > 0 ? <MoreLink to="/agents">{t('agents.more', { count: more })}</MoreLink> : null}
        </>
      )}
    </section>
  );
}
