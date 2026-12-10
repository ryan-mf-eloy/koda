import { useTranslation } from 'react-i18next';
import { BrandIcon } from '@/design-system/brands';
import { Button, Stat, StatusDot, Timestamp } from '@/design-system/primitives';
import { useIntegrations } from '../store';
import { ResultGlyph } from './ResultGlyph';

/** Right panel: how much is connected, what needs fixing and the latest tool calls. */
export function IntegrationsSidePanel() {
  const { t } = useTranslation('integrations');
  const integrations = useIntegrations((state) => state.integrations);
  const servers = useIntegrations((state) => state.mcpServers);
  const agents = useIntegrations((state) => state.agents);
  const openConnect = useIntegrations((state) => state.openConnect);
  const connected = integrations.filter((item) => item.status !== 'available').length;
  const attention = integrations.flatMap((integration) =>
    integration.accounts
      .filter((account) => account.status !== 'connected')
      .map((account) => ({ integration, account })),
  );
  const brokenServers = servers.filter((server) => server.status === 'error');
  const activity = integrations
    .flatMap((integration) =>
      (integration.activity ?? []).map((item) => ({ ...item, integration })),
    )
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 8);

  return (
    <div className="flex flex-col gap-6 p-4 text-sm">
      <div className="grid grid-cols-2 gap-3">
        <Stat
          label={t('panel.connected')}
          value={connected}
          hint={t('panel.ofTotal', { total: integrations.length })}
        />
        <Stat
          label={t('panel.mcpServers')}
          value={servers.length}
          hint={t('panel.running', { count: servers.filter((s) => s.status === 'running').length })}
        />
      </div>

      {attention.length + brokenServers.length > 0 ? (
        <section className="flex flex-col gap-2">
          <h2 className="text-2xs font-medium text-fg-muted">{t('panel.attention')}</h2>
          {attention.map(({ integration, account }) => (
            <div key={account.id} className="flex items-center gap-2">
              <StatusDot tone="warning" pulse />
              <BrandIcon brand={integration.brand} size={14} className="text-fg-muted" />
              <span className="min-w-0 flex-1 truncate" title={account.handle}>
                {t('panel.tokenExpired', { name: integration.name, account: account.handle })}
              </span>
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  openConnect(integration.id, { kind: 'reconnect', accountId: account.id })
                }
              >
                {t('attention.reconnect')}
              </Button>
            </div>
          ))}
          {brokenServers.map((server) => (
            <div key={server.id} className="flex items-center gap-2">
              <StatusDot tone="danger" />
              <span className="min-w-0 flex-1 truncate">
                {t('panel.serverError', { name: server.name })}
              </span>
            </div>
          ))}
        </section>
      ) : null}

      <section className="flex flex-col gap-1">
        <h2 className="pb-1 text-2xs font-medium text-fg-muted">{t('panel.activity')}</h2>
        {activity.map((item) => {
          const agent = agents.find((candidate) => candidate.id === item.agentId);
          return (
            <div key={item.id} className="flex items-start gap-2 py-1">
              <BrandIcon
                brand={item.integration.brand}
                size={14}
                className="mt-0.5 shrink-0 text-fg-muted"
              />
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="line-clamp-2 text-sm text-fg-secondary">
                  <span className="font-medium text-fg">{agent?.name}</span> {item.action}
                </span>
                <Timestamp date={item.at} className="text-xs" />
              </div>
              <ResultGlyph result={item.result} />
            </div>
          );
        })}
      </section>
    </div>
  );
}
