import { useTranslation } from 'react-i18next';
import { BrandIcon } from '@/design-system/brands';
import { services, useResource } from '@/services';
import { SettingGroup } from '../components/SettingGroup';
import { SettingRow } from '../components/SettingRow';
import { SummaryList } from '../components/SummaryList';

export function IntegrationsSection() {
  const { t } = useTranslation('settings');
  const integrations = useResource(() => services.integrations.list(), []);
  const items = integrations.data
    ?.filter((i) => i.status !== 'available')
    .map((i) => ({
      id: i.id,
      icon: <BrandIcon brand={i.brand} label={null} />,
      name: i.name,
      detail: i.account,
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
            linkTo="/integrations"
            linkLabel={t('summary.manageIntegrations')}
          />
        }
      />
    </SettingGroup>
  );
}
