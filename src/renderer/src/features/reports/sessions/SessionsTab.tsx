import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Agent, Model, SessionUsageRow, UsageReport } from '@/domain';
import { Card, SearchInput, SegmentedControl } from '@/design-system/primitives';
import { filterSessions } from '../lib/report-utils';
import { SessionDrawer } from './SessionDrawer';
import { SessionsTable } from './SessionsTable';

export interface SessionsTabProps {
  report: UsageReport;
  agents: Agent[];
  models: Model[];
}

type StatusFilter = SessionUsageRow['status'] | 'all';
const STATUSES: StatusFilter[] = ['all', 'running', 'completed', 'failed'];

/** Searchable list of sessions in the range; a row opens its per-step breakdown. */
export function SessionsTab({ report, agents, models }: SessionsTabProps) {
  const { t } = useTranslation('reports');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [openId, setOpenId] = useState<string | undefined>();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const rows = useMemo(
    () => filterSessions(report.sessions, query, status),
    [report.sessions, query, status],
  );
  const open = report.sessions.find((s) => s.id === openId);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <SearchInput
          value={query}
          onValueChange={setQuery}
          placeholder={t('sessions.search')}
          aria-label={t('sessions.search')}
          clearLabel={t('common:actions.clear')}
          className="max-w-xs"
          containerClassName="max-w-xs flex-1"
        />
        <SegmentedControl<StatusFilter>
          size="md"
          value={status}
          onValueChange={setStatus}
          options={STATUSES.map((value) => ({
            value,
            label: `${t(`sessions.status.${value}`)} ${
              value === 'all'
                ? report.sessions.length
                : report.sessions.filter((s) => s.status === value).length
            }`,
          }))}
          aria-label={t('sessions.statusLabel')}
        />
        <span className="ml-auto text-xs text-fg-muted tabular">
          {t('sessions.count', { count: rows.length })}
        </span>
      </div>
      <Card className="overflow-hidden">
        <SessionsTable
          rows={rows}
          agents={agents}
          models={models}
          selectedId={drawerOpen ? openId : undefined}
          onOpen={(id) => {
            setOpenId(id);
            setDrawerOpen(true);
          }}
        />
      </Card>
      <SessionDrawer
        open={drawerOpen}
        session={open}
        agent={agents.find((a) => a.id === open?.agentId)}
        model={models.find((m) => m.id === open?.modelId)}
        onOpenChange={setDrawerOpen}
      />
    </div>
  );
}
