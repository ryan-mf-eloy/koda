import { useTranslation } from 'react-i18next';
import type { Automation } from '@/domain';
import { Switch, toast } from '@/design-system/primitives';
import { useAutomationsStore } from '../store/automations-store';

export interface AutomationSwitchProps {
  automation: Automation;
  className?: string;
}

/** Enable/pause toggle; the change shows immediately everywhere. */
export function AutomationSwitch({ automation, className }: AutomationSwitchProps) {
  const { t } = useTranslation('automations');
  const setEnabled = useAutomationsStore((state) => state.setEnabled);
  return (
    <Switch
      size="sm"
      checked={automation.enabled}
      aria-label={t('row.enable', { name: automation.name })}
      className={className}
      onCheckedChange={(enabled) => {
        setEnabled(automation.id, enabled);
        toast({
          id: `automation-toggle-${automation.id}`,
          title: t(enabled ? 'toast.enabled' : 'toast.paused', { name: automation.name }),
          duration: 2500,
        });
      }}
    />
  );
}
