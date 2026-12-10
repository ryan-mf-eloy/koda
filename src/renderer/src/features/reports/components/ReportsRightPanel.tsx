import { FolderGit2, FolderX } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { Agent, UsageReport } from '@/domain';
import { AgentAvatar } from '@/design-system/mascots';
import { useFormatters } from '../lib/use-formatters';
import { ShareBar } from './ShareBar';

export interface ReportsRightPanelProps {
  report: UsageReport;
  agents: Agent[];
}

/** Side context: spend by project and the most expensive sessions of the range. */
export function ReportsRightPanel({ report, agents }: ReportsRightPanelProps) {
  const { t } = useTranslation('reports');
  const f = useFormatters();
  const top = [...report.sessions].sort((a, b) => b.costUsd - a.costUsd).slice(0, 4);

  return (
    <div className="flex flex-col gap-6 p-3">
      <section className="flex flex-col gap-3">
        <h2 className="text-2xs font-medium text-fg-muted">{t('panel.byProject')}</h2>
        {report.byProject.map((row) => {
          const Icon = row.id === 'none' ? FolderX : FolderGit2;
          return (
            <div key={row.id} className="flex flex-col gap-1.5">
              <div className="flex items-center gap-2 text-sm">
                <Icon strokeWidth={1.75} className="size-3.5 text-fg-muted" />
                <span className="min-w-0 flex-1 truncate font-mono text-xs text-fg-secondary">
                  {row.id === 'none' ? t('filters.noProject') : row.label}
                </span>
                <span className="font-mono text-xs text-fg tabular">{f.cost(row.costUsd)}</span>
              </div>
              <ShareBar value={row.share} className="h-1" />
            </div>
          );
        })}
      </section>
      <section className="flex flex-col gap-1">
        <h2 className="mb-1 text-2xs font-medium text-fg-muted">{t('panel.topSessions')}</h2>
        {top.map((session) => {
          const agent = agents.find((a) => a.id === session.agentId);
          return (
            <div key={session.id} className="flex items-center gap-2 py-1">
              {agent ? (
                <AgentAvatar
                  agent={agent}
                  size="sm"
                  showStatus={false}
                  animated={false}
                  label={null}
                />
              ) : null}
              <span
                className="min-w-0 flex-1 truncate text-xs text-fg-secondary"
                title={session.title}
              >
                {session.title}
              </span>
              <span className="font-mono text-xs text-fg tabular">{f.cost(session.costUsd)}</span>
            </div>
          );
        })}
      </section>
      <p className="text-xs text-fg-muted">
        {t('panel.pricesNote')}{' '}
        <Link to="/providers" className="text-info underline underline-offset-2">
          {t('panel.models')}
        </Link>
      </p>
    </div>
  );
}
