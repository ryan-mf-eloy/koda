import { useTranslation } from 'react-i18next';
import { SubscriptionList } from '@/features/automations';
import { ON_THIS_COMPUTER } from '@/services';
import { NumberSetting } from '../components/NumberSetting';
import { QueryNotice } from '../components/QueryNotice';
import { SettingGroup } from '../components/SettingGroup';
import { SettingRow } from '../components/SettingRow';
import { SettingSwitch } from '../components/SettingSwitch';
import { useSettingValues } from '../lib/use-setting-values';
import { WebhookAddress } from './WebhookAddress';

/**
 * Settings → Automations (L26 §5.1, L18 §11): the limits of every automation, how Koda looks for
 * events, and the addresses of its webhook listener. Values of the network and of the power of
 * this computer change at this computer only (L26 §7).
 */
export function AutomationsSection() {
  const { t } = useTranslation('settings');
  const { query, values, number, write } = useSettingValues();
  if (query.status !== 'ready' || !values) return <QueryNotice query={query} />;
  const base = values['automations.webhookBaseUrl'];
  const wake = values['automations.wakeToRun'];
  const away = !ON_THIS_COMPUTER;
  return (
    <>
      <SettingGroup id="automationLimits">
        <NumberSetting
          id="maxRunsPerHour"
          value={number('automations.maxRunsPerHour')}
          min={10}
          max={300}
          unit={t('units.runs', { count: number('automations.maxRunsPerHour') ?? 0 })}
          onSave={(next) => write('maxRunsPerHour', 'automations.maxRunsPerHour', next)}
        />
        <NumberSetting
          id="autoPauseAfter"
          value={number('automations.autoPauseAfter')}
          min={2}
          max={20}
          unit={t('units.failures', { count: number('automations.autoPauseAfter') ?? 0 })}
          onSave={(next) => write('autoPauseAfter', 'automations.autoPauseAfter', next)}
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
              onCheckedChange={(next) => void write('wakeToRun', 'automations.wakeToRun', next)}
            />
          ) : (
            <span className="text-xs text-fg-muted">{t('query.unavailable')}</span>
          )}
        </SettingRow>
      </SettingGroup>

      <SettingGroup id="automationEvents">
        <NumberSetting
          id="eventPollSeconds"
          value={number('automations.eventPollSeconds')}
          min={30}
          max={900}
          unit={t('units.seconds', { count: number('automations.eventPollSeconds') ?? 0 })}
          onSave={(next) => write('eventPollSeconds', 'automations.eventPollSeconds', next)}
        />
        <NumberSetting
          id="reconcileMinutes"
          value={number('automations.reconcileMinutes')}
          min={5}
          max={60}
          unit={t('units.minutes', { count: number('automations.reconcileMinutes') ?? 0 })}
          onSave={(next) => write('reconcileMinutes', 'automations.reconcileMinutes', next)}
        />
      </SettingGroup>

      <SettingGroup
        id="automationWebhooks"
        description={away ? t('automations.thisComputerOnly') : undefined}
      >
        <WebhookAddress value={typeof base === 'string' ? base : null} disabled={away} />
        <NumberSetting
          id="webhookPort"
          value={number('automations.webhookPort')}
          min={1024}
          max={65_535}
          unit={t('units.port', { count: number('automations.webhookPort') ?? 0 })}
          disabled={away}
          onSave={(next) => write('webhookPort', 'automations.webhookPort', next)}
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
