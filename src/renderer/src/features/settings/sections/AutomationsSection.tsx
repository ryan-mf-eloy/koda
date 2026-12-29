import { useTranslation } from 'react-i18next';
import { SubscriptionList } from '@/features/automations';
import { ON_THIS_COMPUTER, useQuery } from '@/services';
import { NumberSetting } from '../components/NumberSetting';
import { QueryNotice } from '../components/QueryNotice';
import { SettingGroup } from '../components/SettingGroup';
import { SettingRow } from '../components/SettingRow';
import { SettingSwitch } from '../components/SettingSwitch';
import { flattenSettings, writeSettings } from '../lib/core-settings';
import { WebhookAddress } from './WebhookAddress';

/**
 * Settings → Automations (L26 §5.1, L18 §11): the limits of every automation, how Koda looks for
 * events, and the addresses of its webhook listener. Values of the network and of the power of
 * this computer change at this computer only (L26 §7).
 */
export function AutomationsSection() {
  const { t } = useTranslation('settings');
  const query = useQuery('settings.all', {});
  if (query.status !== 'ready' || !query.data) return <QueryNotice query={query} />;
  const values = flattenSettings(query.data);
  const base = values['automations.webhookBaseUrl'];
  const wake = values['automations.wakeToRun'];
  const away = !ON_THIS_COMPUTER;
  return (
    <>
      <SettingGroup id="automationLimits">
        <NumberSetting
          id="maxRunsPerHour"
          settingKey="automations.maxRunsPerHour"
          value={values['automations.maxRunsPerHour']}
          min={10}
          max={300}
          unit="units.runs"
        />
        <NumberSetting
          id="autoPauseAfter"
          settingKey="automations.autoPauseAfter"
          value={values['automations.autoPauseAfter']}
          min={2}
          max={20}
          unit="units.failures"
        />
        <SettingRow
          id="wakeToRun"
          below={<p className="text-xs text-fg-muted">{t('automations.wake_to_run_note')}</p>}
        >
          {typeof wake === 'boolean' ? (
            <SettingSwitch
              rowId="wakeToRun"
              checked={wake}
              disabled={away}
              onCheckedChange={(next) =>
                void writeSettings({ 'automations.wakeToRun': next }).catch(() => undefined)
              }
            />
          ) : (
            <span className="text-xs text-fg-muted">{t('query.unavailable')}</span>
          )}
        </SettingRow>
      </SettingGroup>

      <SettingGroup id="automationEvents">
        <NumberSetting
          id="eventPollSeconds"
          settingKey="automations.eventPollSeconds"
          value={values['automations.eventPollSeconds']}
          min={30}
          max={900}
          unit="units.seconds"
        />
        <NumberSetting
          id="reconcileMinutes"
          settingKey="automations.reconcileMinutes"
          value={values['automations.reconcileMinutes']}
          min={5}
          max={60}
          unit="units.minutes"
        />
      </SettingGroup>

      <SettingGroup
        id="automationWebhooks"
        description={away ? t('automations.thisComputerOnly') : undefined}
      >
        <WebhookAddress value={typeof base === 'string' ? base : null} disabled={away} />
        <NumberSetting
          id="webhookPort"
          settingKey="automations.webhookPort"
          value={values['automations.webhookPort']}
          min={1024}
          max={65_535}
          unit="units.port"
          disabled={away}
        />
        {/* The relay ships in M10 (R4101): until then the switch is off and says why. */}
        <SettingRow
          id="relayWebhooks"
          below={
            <p className="text-xs text-fg-muted">
              {t('automations.relayLater')} {t('automations.relay_webhooks_risk')}
            </p>
          }
        >
          <SettingSwitch
            rowId="relayWebhooks"
            checked={values['automations.relayWebhooks'] === true}
            disabled
            onCheckedChange={() => undefined}
          />
        </SettingRow>
        <SettingRow id="subscriptions" below={<SubscriptionList />} />
      </SettingGroup>
    </>
  );
}
