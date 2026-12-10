import { useTranslation } from 'react-i18next';
import type { Locale } from '@/domain';
import { SegmentedControl, Select } from '@/design-system/primitives';
import { usePreferences } from '@/shared/preferences';
import { SettingGroup } from '../components/SettingGroup';
import { SettingRow } from '../components/SettingRow';
import { useSettingsStore, type SettingsValues } from '../lib/settings-store';
import { useSave } from '../lib/use-save';

const DATE_FORMATS: SettingsValues['dateFormat'][] = ['auto', 'dmy', 'mdy', 'ymd'];
const ZONES = [
  'auto',
  'America/Sao_Paulo',
  'America/New_York',
  'America/Los_Angeles',
  'Europe/Lisbon',
  'Europe/London',
  'Europe/Berlin',
  'Asia/Tokyo',
];
// A fixed sample date keeps the examples stable: 24 Dec 2026.
const SAMPLE = new Date(2026, 11, 24, 15, 30);

function sampleDate(format: SettingsValues['dateFormat'], locale: string): string {
  const d = String(SAMPLE.getDate()).padStart(2, '0');
  const m = String(SAMPLE.getMonth() + 1).padStart(2, '0');
  const y = SAMPLE.getFullYear();
  if (format === 'dmy') return `${d}/${m}/${y}`;
  if (format === 'mdy') return `${m}/${d}/${y}`;
  if (format === 'ymd') return `${y}-${m}-${d}`;
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(SAMPLE);
}

export function LanguageSection() {
  const { t, i18n } = useTranslation('settings');
  const save = useSave();
  const locale = usePreferences((s) => s.locale);
  const s = useSettingsStore();

  return (
    <>
      <SettingGroup id="language">
        <SettingRow id="language">
          <Select<Locale>
            className="w-52"
            value={locale}
            onValueChange={(value) => save.preferences('language', { locale: value })}
            options={[
              { value: 'en', label: 'English' },
              { value: 'pt-BR', label: 'Português (Brasil)' },
            ]}
            aria-label={t('rows.language.label')}
          />
        </SettingRow>
      </SettingGroup>

      <SettingGroup id="formats">
        <SettingRow id="dateFormat">
          <Select<SettingsValues['dateFormat']>
            className="w-52"
            value={s.dateFormat}
            onValueChange={(dateFormat) => save.settings('dateFormat', { dateFormat })}
            options={DATE_FORMATS.map((value) => ({
              value,
              label: sampleDate(value, i18n.language),
              description: t(`options.dateFormat.${value}`),
            }))}
            aria-label={t('rows.dateFormat.label')}
          />
        </SettingRow>
        <SettingRow id="timeFormat">
          <SegmentedControl<SettingsValues['timeFormat']>
            value={s.timeFormat}
            onValueChange={(timeFormat) => save.settings('timeFormat', { timeFormat })}
            options={(['12h', '24h'] as const).map((value) => ({
              value,
              label: new Intl.DateTimeFormat(i18n.language, {
                hour: 'numeric',
                minute: '2-digit',
                hour12: value === '12h',
              }).format(SAMPLE),
            }))}
            aria-label={t('rows.timeFormat.label')}
          />
        </SettingRow>
        <SettingRow id="timezone">
          <Select
            className="w-52"
            value={s.timezone}
            onValueChange={(timezone) => save.settings('timezone', { timezone })}
            options={ZONES.map((zone) => ({
              value: zone,
              label:
                zone === 'auto'
                  ? t('options.timezoneAuto', {
                      zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
                    })
                  : zone.replace('_', ' ').split('/')[1]!,
              description: zone === 'auto' ? undefined : zone,
            }))}
            aria-label={t('rows.timezone.label')}
          />
        </SettingRow>
      </SettingGroup>
    </>
  );
}
