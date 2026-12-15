import { ChartColumn } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ComingSoon,
  Page,
  PageBody,
  PageHeader,
  TabPanel,
  TabPanels,
  Tabs,
} from '@/design-system/primitives';
import { isUnavailable, services, useAgentViews, useModelViews, useResource } from '@/services';
import { RightPanelContent, usePageTab } from '@/shared/layout';
import { applyFilters, isEmptyReport } from '../lib/report-utils';
import { useReportsStore } from '../lib/reports-store';
import { BreakdownTab } from '../breakdown/BreakdownTab';
import { LimitsTab } from '../limits/LimitsTab';
import { OverviewTab } from '../overview/OverviewTab';
import { ReportsActions } from './ReportsActions';
import { ReportsEmpty } from './ReportsEmpty';
import { ReportsRightPanel } from './ReportsRightPanel';
import { ReportsSkeleton } from './ReportsSkeleton';
import { SessionsTab } from '../sessions/SessionsTab';

type ReportTab = 'overview' | 'models' | 'agents' | 'sessions' | 'limits';
const TABS: ReportTab[] = ['overview', 'models', 'agents', 'sessions', 'limits'];

/** A little latency so range changes visibly load and re-animate, like a real query. */
const delayed = <T,>(promise: Promise<T>, ms: number) =>
  promise.then((value) => new Promise<T>((resolve) => setTimeout(() => resolve(value), ms)));

export function ReportsPage() {
  const { t } = useTranslation('reports');
  usePageTab({ title: t('title'), icon: <ChartColumn strokeWidth={1.75} /> });
  const range = useReportsStore((s) => s.range);
  const filters = useReportsStore((s) => s.filters);
  const [tab, setTab] = useState<ReportTab>('overview');

  const report = useResource(() => delayed(services.reports.usage(range), 320), [range]);
  const agents = useAgentViews();
  const models = useModelViews();

  const data = useMemo(
    () => (report.data ? applyFilters(report.data, filters) : undefined),
    [report.data, filters],
  );
  const pending = report.status === 'loading' || data?.range !== range;
  const ready = data && agents.status === 'ready' && models.status === 'ready';

  const body = () => {
    if (tab === 'limits') return <LimitsTab />;
    // Desktop: the usage report is not on the Core yet (the Limits tab reads providers).
    if (isUnavailable(report)) return <ComingSoon fill />;
    if (!ready) return <ReportsSkeleton />;
    if (isEmptyReport(data)) return <ReportsEmpty />;
    const context = { report: data, agents: agents.data, models: models.data };
    return (
      <TabPanels value={tab}>
        <TabPanel value="overview">
          <OverviewTab {...context} />
        </TabPanel>
        <TabPanel value="models">
          <BreakdownTab kind="models" {...context} />
        </TabPanel>
        <TabPanel value="agents">
          <BreakdownTab kind="agents" {...context} />
        </TabPanel>
        <TabPanel value="sessions">
          <SessionsTab {...context} />
        </TabPanel>
      </TabPanels>
    );
  };

  return (
    <Page className="@container/reports">
      <PageHeader
        title={t('title')}
        icon={<ChartColumn strokeWidth={1.75} />}
        description={<span className="hidden @5xl/reports:inline">{t('description')}</span>}
        actions={
          <ReportsActions
            report={data}
            agents={agents.data ?? []}
            models={models.data ?? []}
            pending={pending}
          />
        }
        tabs={
          <Tabs
            value={tab}
            onValueChange={(value) => setTab(value as ReportTab)}
            items={TABS.map((value) => ({ value, label: t(`tabs.${value}`) }))}
            label={t('title')}
          />
        }
      />
      <PageBody maxWidth="lg">
        <div
          aria-busy={pending}
          className="transition-opacity duration-(--duration-base) data-[busy=true]:opacity-70"
          data-busy={pending && Boolean(ready)}
        >
          {body()}
        </div>
      </PageBody>
      {ready && !isEmptyReport(data) ? (
        <RightPanelContent>
          <ReportsRightPanel report={data} agents={agents.data} />
        </RightPanelContent>
      ) : null}
    </Page>
  );
}
