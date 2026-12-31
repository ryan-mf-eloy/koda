import { useTranslation } from 'react-i18next';
import type { Provider } from '@/domain';
import { ProviderIcon } from '@/design-system/brands';
import type { BadgeTone } from '@/design-system/primitives';
import { useProviderViews } from '@/services';
import { SettingGroup } from '../components/SettingGroup';
import { SettingRow } from '../components/SettingRow';
import { SummaryList } from '../components/SummaryList';
import { ProviderRequests } from './ProviderRequests';

const tone: Record<Provider['status'], BadgeTone> = {
  connected: 'success',
  disconnected: 'neutral',
  error: 'danger',
};

export function ProvidersSection() {
  const { t } = useTranslation('settings');
  const providers = useProviderViews();
  const items = providers.data?.map((p) => ({
    id: p.id,
    icon: <ProviderIcon brand={p.brand} label={null} color />,
    name: p.name,
    detail: t('summary.models', {
      count: p.models.filter((m) => m.enabled).length,
      auth: p.plan ?? t(`summary.auth.${p.auth}`),
    }),
    status: { tone: tone[p.status], label: t(`common:status.${p.status}`) },
  }));

  return (
    <>
      <SettingGroup id="providers">
        <SettingRow
          id="providersList"
          below={
            <SummaryList items={items} linkTo="/providers" linkLabel={t('summary.manageModels')} />
          }
        />
      </SettingGroup>
      <ProviderRequests />
    </>
  );
}
