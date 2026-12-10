import { useTranslation } from 'react-i18next';
import type { Agent, Integration } from '@/domain';
import { AgentStack } from '@/design-system/mascots';
import { StatusDot } from '@/design-system/primitives';
import { useIntegrations } from '../store';
import { BrandTile } from './BrandTile';

export interface ConnectedStripProps {
  integrations: Integration[];
  agents: Agent[];
}

/** Compact cards for everything already set up, above the catalog. */
export function ConnectedStrip({ integrations, agents }: ConnectedStripProps) {
  const { t } = useTranslation('integrations');
  const openDrawer = useIntegrations((state) => state.openDrawer);
  if (integrations.length === 0) return null;

  return (
    <section aria-labelledby="connected-strip" className="flex flex-col gap-2">
      <h2 id="connected-strip" className="text-2xs font-medium text-fg-muted">
        {t('connectedStrip', { count: integrations.length })}
      </h2>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-2">
        {integrations.map((integration) => {
          const users = agents.filter((agent) => integration.agentIds.includes(agent.id));
          const attention = integration.status === 'needs-attention';
          return (
            <button
              key={integration.id}
              type="button"
              onClick={() => openDrawer(integration.id)}
              className="flex items-center gap-2.5 rounded-lg border border-line bg-surface px-2.5 py-2 text-left transition-colors duration-(--duration-fast) hover:border-line-strong hover:bg-raised"
            >
              <BrandTile brand={integration.brand} size="sm" />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-sm font-medium">{integration.name}</span>
                <span className="flex min-w-0 items-center gap-1.5 text-xs text-fg-muted">
                  <StatusDot tone={attention ? 'warning' : 'success'} size={6} pulse={attention} />
                  <span className="truncate">
                    {attention ? t('status.needsAttention') : integration.account}
                  </span>
                </span>
              </span>
              {users.length ? (
                <AgentStack
                  agents={users}
                  size="xs"
                  max={3}
                  ringClassName="ring-surface"
                  surfaceClassName="bg-surface"
                />
              ) : null}
            </button>
          );
        })}
      </div>
    </section>
  );
}
