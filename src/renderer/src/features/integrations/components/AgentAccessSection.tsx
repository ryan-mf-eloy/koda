import { useTranslation } from 'react-i18next';
import type { Agent, Integration } from '@/domain';
import { AgentAvatar } from '@/design-system/mascots';
import { SegmentedControl, Switch } from '@/design-system/primitives';
import { cn } from '@/shared/lib/cn';
import { useIntegrations, type AgentAccessLevel } from '../store';
import { DrawerSection } from './DrawerSection';

export interface AgentAccessSectionProps {
  integration: Integration;
  agents: Agent[];
}

/** Per-agent access level (Off / Read / Read & write) and "Ask before acting". */
export function AgentAccessSection({ integration, agents }: AgentAccessSectionProps) {
  const { t } = useTranslation('integrations');
  const row = useIntegrations((state) => state.access[integration.id]);
  const setAgentAccess = useIntegrations((state) => state.setAgentAccess);
  const setAskFirst = useIntegrations((state) => state.setAskFirst);
  const options: { value: AgentAccessLevel; label: string }[] = [
    { value: 'off', label: t('access.off') },
    { value: 'read', label: t('access.read') },
    { value: 'write', label: t('access.write') },
  ];

  return (
    <DrawerSection
      title={t('drawer.agents')}
      meta={t('drawer.agentsCount', { count: integration.agentIds.length })}
    >
      <ul className="divide-y divide-line rounded-lg border border-line bg-surface">
        {agents.map((agent) => {
          const access = row?.[agent.id] ?? { access: 'off', askFirst: true };
          const off = access.access === 'off';
          const askId = `ask-${integration.id}-${agent.id}`;
          return (
            <li key={agent.id} className="flex flex-col gap-1.5 px-3 py-2">
              <div className="flex items-center gap-2.5">
                <AgentAvatar
                  agent={agent}
                  size="sm"
                  showStatus={false}
                  animated={false}
                  label={null}
                />
                <span className={cn('flex min-w-0 flex-1 flex-col', off && 'opacity-60')}>
                  <span className="truncate text-sm font-medium">{agent.name}</span>
                  <span className="truncate text-xs text-fg-muted">{agent.role}</span>
                </span>
                <SegmentedControl
                  size="sm"
                  value={access.access}
                  onValueChange={(value) => setAgentAccess(integration.id, agent.id, value)}
                  options={options}
                  aria-label={t('drawer.accessFor', { name: agent.name })}
                />
              </div>
              {!off ? (
                <div className="flex items-center justify-between pl-8.5">
                  <label htmlFor={askId} className="text-xs text-fg-muted">
                    {t('drawer.askFirst')}
                  </label>
                  <Switch
                    id={askId}
                    size="sm"
                    checked={access.askFirst}
                    onCheckedChange={(checked) => setAskFirst(integration.id, agent.id, checked)}
                  />
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
    </DrawerSection>
  );
}
