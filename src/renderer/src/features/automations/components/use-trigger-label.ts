import { useTranslation } from 'react-i18next';
import type { Automation } from '@/domain';
import { eventKey } from '../lib/draft';
import { parseCron, scheduleChip } from '../lib/schedule';
import { useAutomationsStore } from '../store/automations-store';

/** Localized chip text for an automation's trigger ("Weekdays 9:00 AM", "New GitHub issue"). */
export function useTriggerLabel(): (automation: Automation) => string {
  const { t, i18n } = useTranslation('automations');
  const extras = useAutomationsStore((state) => state.extras);
  return (automation) => {
    const { trigger } = automation;
    if (trigger.kind === 'schedule') {
      const zone = extras[automation.id]?.timezone;
      return scheduleChip(parseCron(trigger.cron, zone), t, i18n.language);
    }
    if (trigger.kind === 'event') {
      return t(eventKey(trigger.integrationId, trigger.event), { defaultValue: trigger.label });
    }
    return t('chip.webhook');
  };
}
