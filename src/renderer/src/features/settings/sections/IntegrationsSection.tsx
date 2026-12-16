import { McpRuntimes } from '@/features/integrations';
import { SettingSwitch } from '../components/SettingSwitch';
import { useSettingsStore } from '../lib/settings-store';
import { useTranslation } from 'react-i18next';
import { BrandIcon } from '@/design-system/brands';
import { useDataLayer } from '@/services';
import { useGitIntegrations } from '@/services/integrations';
import { useGitProfiles } from '@/shared/git-profiles';
import { SettingGroup } from '../components/SettingGroup';
import { SettingRow } from '../components/SettingRow';
import { SummaryList } from '../components/SummaryList';
import { profilesUsingAccount } from '../lib/git-profile-view';

export function IntegrationsSection() {
  const { t } = useTranslation('settings');
  const layer = useDataLayer();
  const { loaded, mcpApps, update } = useSettingsStore();
  const integrations = useGitIntegrations();
  const { profiles } = useGitProfiles();
  const items = integrations.data
    ?.filter((i) => i.status !== 'available')
    .map((i) => ({
      id: i.id,
      icon: <BrandIcon brand={i.brand} label={null} />,
      name: i.name,
      detail: i.account,
      // Accounts that Git profiles act through say which ones.
      notes: i.accounts.flatMap((account) => {
        const labels = profilesUsingAccount(profiles, i.id, account.id);
        return labels.length
          ? [t('profiles.usedByAccount', { account: account.name, labels: labels.join(', ') })]
          : [];
      }),
      status:
        i.status === 'connected'
          ? { tone: 'success' as const, label: t('common:status.connected') }
          : { tone: 'warning' as const, label: t('summary.needsAttention') },
    }));

  return (
    <SettingGroup id="integrations">
      <SettingRow
        id="integrationsList"
        below={
          <SummaryList
            items={items}
            unavailable={integrations.status === 'unavailable' || integrations.status === 'error'}
            linkTo="/integrations"
            linkLabel={t('summary.manageIntegrations')}
          />
        }
      />
      <SettingRow id="mcpApps">
        <SettingSwitch
          rowId="mcpApps"
          disabled={!loaded || layer.target === 'pwa'}
          checked={mcpApps}
          onCheckedChange={(value) => update('mcpApps', { mcpApps: value })}
        />
      </SettingRow>
      {layer.target !== 'pwa' && <McpRuntimes />}
    </SettingGroup>
  );
}
