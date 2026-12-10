import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { EmptyState, ScrollArea, Skeleton, Tabs } from '@/design-system/primitives';
import { Mascot } from '@/design-system/mascots';
import { services, useResource } from '@/services';
import { useAgent } from '../store/use-agents';
import { HomeFilesTab } from './HomeFilesTab';
import { HomeOverviewTab } from './HomeOverviewTab';
import { HomeSettingsTab } from './HomeSettingsTab';
import { HomeTasksTab } from './HomeTasksTab';

export interface AgentHomePanelProps {
  agentId: string;
}

type PanelTab = 'home' | 'tasks' | 'files' | 'settings';

/**
 * Right-panel content beside a direct chat: the agent's home, tasks, files and quick settings.
 * Self-sufficient (loads its own data) and designed for a 280–640px wide panel.
 */
export function AgentHomePanel({ agentId }: AgentHomePanelProps) {
  const { t } = useTranslation('agents');
  const [tab, setTab] = useState<PanelTab>('home');
  const agent = useAgent(agentId);
  const tasks = useResource(() => services.tasks.list(), []);

  if (agent.status === 'loading' || tasks.status === 'loading') {
    return (
      <div className="flex flex-col gap-4 p-3" aria-busy>
        <Skeleton className="h-8 w-48" />
        <div className="flex items-center gap-3">
          <Skeleton className="size-16 rounded-full" />
          <Skeleton lines={2} className="flex-1" />
        </div>
        <Skeleton lines={5} />
      </div>
    );
  }

  if (!agent.data) {
    return (
      <EmptyState
        size="sm"
        icon={
          <Mascot
            spec={{ seed: agentId, shape: 'bean', hue: 'coral', accessory: 'none' }}
            mood="sleeping"
            size="xl"
          />
        }
        title={t('home.missing')}
      />
    );
  }

  const agentTasks = (tasks.data ?? []).filter((task) => task.assigneeAgentId === agentId);

  return (
    <div className="@container flex h-full min-h-0 flex-col">
      <div className="shrink-0 border-b border-line px-3">
        <Tabs
          size="sm"
          value={tab}
          onValueChange={(value) => setTab(value as PanelTab)}
          label={t('home.tabsLabel')}
          items={[
            { value: 'home', label: t('home.tabs.home') },
            { value: 'tasks', label: t('home.tabs.tasks'), count: agentTasks.length || undefined },
            { value: 'files', label: t('home.tabs.files') },
            { value: 'settings', label: t('home.tabs.settings') },
          ]}
        />
      </div>
      <ScrollArea className="min-h-0 flex-1">
        <div className="p-3">
          {tab === 'home' ? <HomeOverviewTab agent={agent.data} tasks={agentTasks} /> : null}
          {tab === 'tasks' ? <HomeTasksTab agent={agent.data} tasks={agentTasks} /> : null}
          {tab === 'files' ? <HomeFilesTab agent={agent.data} /> : null}
          {tab === 'settings' ? <HomeSettingsTab agent={agent.data} /> : null}
        </div>
      </ScrollArea>
    </div>
  );
}
