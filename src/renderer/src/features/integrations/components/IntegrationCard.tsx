import { Sparkles } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Agent, Integration } from '@/domain';
import { AgentStack } from '@/design-system/mascots';
import { Badge, Button, Card } from '@/design-system/primitives';
import { useCatalogText } from '../lib/use-catalog-text';
import { useIntegrations } from '../store';
import { BrandTile } from './BrandTile';

export interface IntegrationCardProps {
  integration: Integration;
  agents: Agent[];
}

/** Catalog card: glyph, name, category, one-line description and a status footer. */
export function IntegrationCard({ integration, agents }: IntegrationCardProps) {
  const { t } = useTranslation('integrations');
  const text = useCatalogText();
  const openDrawer = useIntegrations((state) => state.openDrawer);
  const openConnect = useIntegrations((state) => state.openConnect);
  const users = agents.filter((agent) => integration.agentIds.includes(agent.id));
  const setUp = integration.status !== 'available';
  const open = () => (setUp ? openDrawer(integration.id) : openConnect(integration.id));

  return (
    <Card interactive className="@container relative h-full gap-3 p-4">
      <div className="flex items-start gap-3">
        <BrandTile brand={integration.brand} />
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={open}
              className="truncate text-left text-sm font-medium text-fg outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:outline-2 focus-visible:after:outline-ring"
            >
              {integration.name}
            </button>
            {integration.popular ? (
              <Badge size="sm" className="shrink-0 gap-1">
                <Sparkles strokeWidth={1.75} className="size-2.5" />
                {t('popular')}
              </Badge>
            ) : null}
          </div>
          <span className="text-xs text-fg-muted">{t(`categories.${integration.category}`)}</span>
        </div>
      </div>
      <p className="line-clamp-2 min-h-10 text-sm text-fg-secondary">
        {text.description(integration)}
      </p>
      <div className="relative z-10 mt-auto flex h-control-md items-center gap-2">
        {integration.status === 'available' ? (
          <Button size="sm" variant="secondary" onClick={() => openConnect(integration.id)}>
            {t('common:actions.connect')}
          </Button>
        ) : null}
        {integration.status === 'connected' ? (
          <>
            <Badge tone="success" dot>
              {t('status.connected')}
            </Badge>
            {/* Who uses it is a nice-to-have; on a narrow card it would push Manage out. */}
            {users.length ? (
              <span className="hidden @3xs:flex">
                <AgentStack
                  agents={users}
                  size="xs"
                  max={4}
                  ringClassName="ring-surface"
                  surfaceClassName="bg-surface"
                />
              </span>
            ) : null}
            <Button
              size="sm"
              variant="ghost"
              className="ml-auto"
              onClick={() => openDrawer(integration.id)}
            >
              {t('manage')}
            </Button>
          </>
        ) : null}
        {integration.status === 'needs-attention' ? (
          <>
            <Badge tone="warning" dot>
              {t('status.needsAttention')}
            </Badge>
            <Button
              size="sm"
              variant="secondary"
              className="ml-auto"
              onClick={() => openConnect(integration.id)}
            >
              {t('fix')}
            </Button>
          </>
        ) : null}
      </div>
    </Card>
  );
}
