import { useTranslation } from 'react-i18next';
import { Select } from '@/design-system/primitives';
import { useQuery } from '@/services';
import { NumberSetting } from '../components/NumberSetting';
import { QueryNotice } from '../components/QueryNotice';
import { SettingRow } from '../components/SettingRow';
import { flattenSettings, writeSettings } from '../lib/core-settings';

const KEY = 'notifications.escalateAfterMinutes';
const NEVER = 'never';
const MINUTES = [0, 1, 3, 5, 10, 15, 30, 60];

/** When a paired device hears of what needs you (L25 §5.11). `null` is "never" (R41). */
export function EscalationRows() {
  const { t } = useTranslation('settings');
  const query = useQuery('settings.all', {});
  if (query.status !== 'ready' || !query.data) return <QueryNotice query={query} />;
  const values = flattenSettings(query.data);
  const value = values[KEY];
  const known = value === null || typeof value === 'number';
  const minutes =
    typeof value === 'number' && !MINUTES.includes(value)
      ? [...MINUTES, value].sort((a, b) => a - b)
      : MINUTES;
  return (
    <>
      <SettingRow id="escalateAfterMinutes">
        {known ? (
          <Select
            size="md"
            className="w-44"
            value={value === null ? NEVER : String(value)}
            onValueChange={(next) =>
              void writeSettings({ [KEY]: next === NEVER ? null : Number(next) }).catch(
                () => undefined,
              )
            }
            options={[
              { value: NEVER, label: t('options.escalateNever') },
              ...minutes.map((count) => ({
                value: String(count),
                label:
                  count === 0 ? t('options.escalateNow') : t('options.escalateAfter', { count }),
              })),
            ]}
            aria-label={t('rows.escalateAfterMinutes.label')}
          />
        ) : (
          <span className="text-xs text-fg-muted">{t('query.unavailable')}</span>
        )}
      </SettingRow>
      <NumberSetting
        id="idleSeconds"
        settingKey="notifications.idleSeconds"
        value={values['notifications.idleSeconds']}
        min={15}
        max={600}
        unit="units.seconds"
      />
    </>
  );
}
