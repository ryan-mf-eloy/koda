import { useTranslation } from 'react-i18next';
import type { Preferences } from '@/domain';
import { Select } from '@/design-system/primitives';
import { useQuery } from '@/services';
import { usePreferences } from '@/shared/preferences';
import { SettingGroup } from '../components/SettingGroup';
import { SettingRow } from '../components/SettingRow';
import { SettingSwitch } from '../components/SettingSwitch';
import { playChime } from '../lib/chime';
import { useSettingsStore } from '../lib/settings-store';
import { useSave } from '../lib/use-save';
import { EscalationRows } from './EscalationRows';
import {
  PreviewButton,
  useNotificationPreview,
  type NotificationEvent,
} from './NotificationPreview';

const EVENTS: NotificationEvent[] = ['needsYou', 'finished', 'failed', 'mentions'];
const HOURS = Array.from({ length: 24 }, (_, h) => `${String(h).padStart(2, '0')}:00`);

export function NotificationsSection() {
  const { t } = useTranslation('settings');
  const save = useSave();
  const notifications = usePreferences((s) => s.notifications);
  const s = useSettingsStore();

  const setNotification = (key: keyof Preferences['notifications'], value: boolean) =>
    save.preferences(key, { notifications: { ...notifications, [key]: value } });

  const { data: system } = useQuery('notifications.status', {});
  const { pending, send, answer } = useNotificationPreview();

  return (
    <>
      {system?.blocked ? (
        <p role="status" className="rounded-md bg-warning-soft px-3 py-2 text-sm text-warning">
          {t('preview.blocked')}
        </p>
      ) : null}
      <SettingGroup id="events">
        {EVENTS.map((key) => (
          <SettingRow key={key} id={key}>
            <PreviewButton rowId={key} disabled={pending} onClick={() => send(key)} />
            <SettingSwitch
              rowId={key}
              checked={notifications[key]}
              onCheckedChange={(value) => setNotification(key, value)}
            />
          </SettingRow>
        ))}
      </SettingGroup>
      {system?.blocked ? null : answer}

      <SettingGroup id="delivery">
        <SettingRow id="sounds">
          <PreviewButton rowId="sounds" onClick={playChime} />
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
                <span className="ml-1">
                  {t(s.dndFrom === s.dndTo ? 'options.dndAllDay' : 'options.dndHint')}
                </span>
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

      <SettingGroup id="escalation">
        <EscalationRows />
      </SettingGroup>
    </>
  );
}
