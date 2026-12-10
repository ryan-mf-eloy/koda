import { useTranslation } from 'react-i18next';
import type { Preferences } from '@/domain';
import { Button, Select, toast, type ToastTone } from '@/design-system/primitives';
import { usePreferences } from '@/shared/preferences';
import { SettingGroup } from '../components/SettingGroup';
import { SettingRow } from '../components/SettingRow';
import { SettingSwitch } from '../components/SettingSwitch';
import { playChime } from '../lib/chime';
import { useSettingsStore } from '../lib/settings-store';
import { useSave } from '../lib/use-save';

type EventKey = 'needsYou' | 'finished' | 'failed' | 'mentions';
const EVENTS: { key: EventKey; tone: ToastTone }[] = [
  { key: 'needsYou', tone: 'warning' },
  { key: 'finished', tone: 'success' },
  { key: 'failed', tone: 'danger' },
  { key: 'mentions', tone: 'info' },
];
const HOURS = Array.from({ length: 24 }, (_, h) => `${String(h).padStart(2, '0')}:00`);

export function NotificationsSection() {
  const { t } = useTranslation('settings');
  const save = useSave();
  const notifications = usePreferences((s) => s.notifications);
  const s = useSettingsStore();

  const setNotification = (key: keyof Preferences['notifications'], value: boolean) =>
    save.preferences(key, { notifications: { ...notifications, [key]: value } });

  const preview = (key: EventKey | 'sounds', tone: ToastTone) => {
    if (notifications.sounds || key === 'sounds') playChime();
    toast({
      title: t(`preview.toast.${key}.title`),
      description: t(`preview.toast.${key}.description`),
      tone,
    });
  };

  const previewButton = (key: EventKey | 'sounds', tone: ToastTone) => (
    <Button size="sm" variant="ghost" onClick={() => preview(key, tone)}>
      {t('actions.preview')}
    </Button>
  );

  return (
    <>
      <SettingGroup id="events">
        {EVENTS.map(({ key, tone }) => (
          <SettingRow key={key} id={key}>
            {previewButton(key, tone)}
            <SettingSwitch
              rowId={key}
              checked={notifications[key]}
              onCheckedChange={(value) => setNotification(key, value)}
            />
          </SettingRow>
        ))}
      </SettingGroup>

      <SettingGroup id="delivery">
        <SettingRow id="sounds">
          {previewButton('sounds', 'neutral')}
          <SettingSwitch
            rowId="sounds"
            checked={notifications.sounds}
            onCheckedChange={(value) => setNotification('sounds', value)}
          />
        </SettingRow>
        <SettingRow
          id="doNotDisturb"
          below={
            s.doNotDisturb ? (
              <div className="flex items-center gap-2 text-xs text-fg-muted">
                <span>{t('options.dndFrom')}</span>
                <Select
                  size="md"
                  className="w-24"
                  value={s.dndFrom}
                  onValueChange={(dndFrom) => save.settings('doNotDisturb', { dndFrom })}
                  options={HOURS.map((value) => ({ value, label: value }))}
                  aria-label={t('options.dndFrom')}
                />
                <span>{t('options.dndTo')}</span>
                <Select
                  size="md"
                  className="w-24"
                  value={s.dndTo}
                  onValueChange={(dndTo) => save.settings('doNotDisturb', { dndTo })}
                  options={HOURS.map((value) => ({ value, label: value }))}
                  aria-label={t('options.dndTo')}
                />
                <span className="ml-1">{t('options.dndHint')}</span>
              </div>
            ) : null
          }
        >
          <SettingSwitch
            rowId="doNotDisturb"
            checked={s.doNotDisturb}
            onCheckedChange={(doNotDisturb) => save.settings('doNotDisturb', { doNotDisturb })}
          />
        </SettingRow>
        <SettingRow id="badge">
          <SettingSwitch
            rowId="badge"
            checked={s.badge}
            onCheckedChange={(badge) => save.settings('badge', { badge })}
          />
        </SettingRow>
      </SettingGroup>
    </>
  );
}
