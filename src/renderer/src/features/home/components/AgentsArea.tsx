import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { useElementSize } from '@/design-system/charts';
import { Button } from '@/design-system/primitives';
import { cn } from '@/shared/lib/cn';
import { teamFit, type AgentsSummary } from '../lib/summary';
import { heroNumber } from '../lib/styles';
import { AgentActivityLink } from './AgentActivityLink';
import { HomeArea } from './HomeArea';
import { TeamMember } from './TeamMember';

export interface AgentsAreaProps {
  summary: AgentsSummary;
  index: number;
}

/** Rows of "who is doing what" under the team; the rest of the team stays in the mascot row. */
const MAX_ROWS = 3;

/** The team as live mascots, then who needs you, who failed and who is working, in that order. */
export function AgentsArea({ summary, index }: AgentsAreaProps) {
  const { t } = useTranslation('home');
  const rows = summary.active.slice(0, MAX_ROWS);
  const [ref, { width }] = useElementSize<HTMLDivElement>();
  const fit = teamFit(width, summary.team.length);
  const hidden = summary.team.length - fit.shown;

  return (
    <HomeArea
      id="agents"
      title={t('agents.title')}
      to="/agents"
      linkLabel={t('agents.open')}
      index={index}
    >
      {summary.team.length === 0 ? (
        <div className="flex flex-1 flex-col items-start justify-center gap-3">
          <p className="text-sm text-fg-secondary">{t('agents.empty')}</p>
          <Button asChild size="sm">
            <Link to="/agents/new">{t('agents.create')}</Link>
          </Button>
        </div>
      ) : (
        <>
          <div className="flex items-end justify-between gap-4">
            <p className="flex shrink-0 items-baseline gap-2">
              <span className={cn(heroNumber, summary.working === 0 && 'text-fg-muted')}>
                {summary.working}
              </span>
              <span className="text-sm text-fg-secondary">{t('agents.working')}</span>
            </p>
            <div ref={ref} className="-mb-1 min-w-0 flex-1">
              {width > 0 ? (
                <ul className="flex items-end justify-end gap-1">
                  {summary.team.slice(0, fit.shown).map((entry) => (
                    <li key={entry.agent.id}>
                      <TeamMember entry={entry} size={fit.size} />
                    </li>
                  ))}
                  {hidden > 0 ? (
                    <li>
                      <Link
                        to="/agents"
                        className="flex size-[42px] items-center justify-center rounded-lg text-xs font-medium text-fg-muted tabular outline-none hover:bg-hover hover:text-fg focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <span aria-hidden>+{hidden}</span>
                        <span className="sr-only">{t('agents.more', { count: hidden })}</span>
                      </Link>
                    </li>
                  ) : null}
                </ul>
              ) : null}
            </div>
          </div>
          <div className="flex-1">
            {rows.length ? (
              <ul className="flex flex-col">
                {rows.map((entry) => (
                  <li key={entry.agent.id}>
                    <AgentActivityLink entry={entry} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-fg-muted">{t('agents.resting')}</p>
            )}
          </div>
        </>
      )}
    </HomeArea>
  );
}
