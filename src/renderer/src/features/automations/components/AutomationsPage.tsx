import { Plus, Workflow } from 'lucide-react';
import { motion } from 'motion/react';
import { useTranslation } from 'react-i18next';
import type { Automation } from '@/domain';
import {
  Button,
  ComingSoon,
  EmptyState,
  Page,
  PageBody,
  PageHeader,
  Tabs,
} from '@/design-system/primitives';
import { listItem, stagger, useVariants } from '@/design-system/motion';
import { RightPanelContent, usePageTab } from '@/shared/layout';
import { upcomingRuns } from '../lib/upcoming';
import { useAutomationsStore } from '../store/automations-store';
import { useAutomationsView, type AutomationsTab } from '../store/view-store';
import { AutomationRow } from './AutomationRow';
import { AutomationsEmpty } from './AutomationsEmpty';
import { AutomationsSidePanel } from './AutomationsSidePanel';
import { AutomationsSkeleton } from './AutomationsSkeleton';
import { AutomationStats } from './AutomationStats';
import { NewAutomationDialog } from './NewAutomationDialog';
import { UpcomingStrip } from './UpcomingStrip';
import { useAutomationsData } from './use-automations-data';
import { useNewParam } from './use-new-param';

const inTab: Record<AutomationsTab, (automation: Automation) => boolean> = {
  all: () => true,
  scheduled: (automation) => automation.trigger.kind === 'schedule',
  event: (automation) => automation.trigger.kind !== 'schedule',
  paused: (automation) => !automation.enabled,
};

const tabs: AutomationsTab[] = ['all', 'scheduled', 'event', 'paused'];

/** `/automations` — stats, upcoming runs and every automation as a row. */
export function AutomationsPage() {
  const { t } = useTranslation('automations');
  const { ready, unavailable, agents, agentMap } = useAutomationsData();
  const automations = useAutomationsStore((state) => state.automations);
  const extras = useAutomationsStore((state) => state.extras);
  const tab = useAutomationsView((state) => state.tab);
  const setTab = useAutomationsView((state) => state.setTab);
  const setNewOpen = useAutomationsView((state) => state.setNewOpen);
  const newOpen = useAutomationsView((state) => state.newOpen);
  useNewParam(newOpen, setNewOpen);
  const parent = useVariants(stagger());
  const item = useVariants(listItem);

  usePageTab({ title: t('title'), icon: <Workflow strokeWidth={1.75} /> });

  if (unavailable) {
    return (
      <Page>
        <PageHeader title={t('title')} icon={<Workflow strokeWidth={1.75} />} />
        <ComingSoon fill />
      </Page>
    );
  }

  const visible = automations.filter(inTab[tab]);
  const empty = ready && automations.length === 0;

  return (
    <Page>
      <PageHeader
        title={t('title')}
        icon={<Workflow strokeWidth={1.75} />}
        count={ready ? automations.length : undefined}
        actions={
          <Button
            variant="primary"
            size="sm"
            icon={<Plus strokeWidth={1.75} />}
            onClick={() => setNewOpen(true)}
          >
            {t('newButton')}
          </Button>
        }
        tabs={
          empty ? undefined : (
            <Tabs
              label={t('tabs.label')}
              value={tab}
              onValueChange={(value) => setTab(value as AutomationsTab)}
              items={tabs.map((value) => ({
                value,
                label: t(`tabs.${value}`),
                count: ready ? automations.filter(inTab[value]).length : undefined,
              }))}
            />
          )
        }
      />
      <PageBody maxWidth="lg">
        {!ready ? (
          <AutomationsSkeleton />
        ) : empty ? (
          <AutomationsEmpty lead={agentMap.get('nova')} onTemplate={(id) => setNewOpen(true, id)} />
        ) : (
          <div className="flex flex-col gap-6">
            <AutomationStats automations={automations} />
            <UpcomingStrip runs={upcomingRuns(automations, extras)} agents={agentMap} />
            {visible.length === 0 ? (
              <EmptyState size="sm" title={t('empty.tab')} />
            ) : (
              <motion.div
                key={tab}
                variants={parent}
                initial="hidden"
                animate="visible"
                role="list"
                className="@container flex flex-col divide-y divide-line overflow-hidden rounded-lg border border-line bg-surface"
              >
                {visible.map((automation) => (
                  <motion.div key={automation.id} role="listitem" variants={item} layout="position">
                    <AutomationRow
                      automation={automation}
                      agent={agentMap.get(automation.agentId ?? '')}
                    />
                  </motion.div>
                ))}
              </motion.div>
            )}
          </div>
        )}
      </PageBody>
      <NewAutomationDialog agents={agents} />
      <RightPanelContent>
        <AutomationsSidePanel automations={automations} />
      </RightPanelContent>
    </Page>
  );
}
