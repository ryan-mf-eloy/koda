import { useTranslation } from 'react-i18next';
import { Input } from '@/design-system/primitives';
import { RuntimeList } from '@/features/providers';
import { useDataLayer, useQuery } from '@/services';
import { SettingGroup } from '../components/SettingGroup';
import { SettingRow } from '../components/SettingRow';
import { QueryNotice } from '../components/QueryNotice';
import { flattenSettings, writeSettings } from '../lib/core-settings';

const limits = [
  ['maxProcesses', 32],
  ['idleProcessMinutes', 60],
  ['turnCapMinutes', 240],
] as const;
export function LabsSection() {
  const { t } = useTranslation('settings');
  const query = useQuery('settings.all', {});
  const local = useDataLayer().target !== 'pwa';
  const values = query.data && flattenSettings(query.data);
  return (
    <SettingGroup id="agentRuntimes">
      <SettingRow id="agentClis" below={<RuntimeList labs />} />
      {query.status !== 'ready' || !values ? (
        <QueryNotice query={query} />
      ) : (
        limits.map(([id, max]) => {
          const key = 'runtimes.' + id;
          const value = values[key];
          return (
            <SettingRow key={key} id={id} htmlFor={id}>
              {typeof value !== 'number' ? (
                <span className="text-xs text-fg-muted">{t('query.unavailable')}</span>
              ) : (
                <Input
                  id={id}
                  key={value}
                  type="number"
                  min={1}
                  max={max}
                  step={1}
                  required
                  defaultValue={value}
                  disabled={!local}
                  containerClassName="w-24"
                  onKeyDown={(event) => {
                    if (event.key === 'Escape') event.currentTarget.value = String(value);
                    if (event.key === 'Enter' || event.key === 'Escape') event.currentTarget.blur();
                  }}
                  onBlur={(event) => {
                    const input = event.currentTarget;
                    if (!input.checkValidity()) {
                      input.value = String(value);
                      return;
                    }
                    if (input.valueAsNumber !== value)
                      void writeSettings({ [key]: input.valueAsNumber }).catch(() => {
                        input.value = String(value);
                      });
                  }}
                />
              )}
            </SettingRow>
          );
        })
      )}
    </SettingGroup>
  );
}
