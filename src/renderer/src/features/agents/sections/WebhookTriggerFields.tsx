import { Check, Copy } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { IconButton } from '@/design-system/primitives';
import { useTimeouts } from '@/shared/hooks/use-timeouts';
import { webhookUrl } from '../lib/routine-events';

export interface WebhookTriggerFieldsProps {
  agentId: string;
  routineId: string;
}

export function WebhookTriggerFields({ agentId, routineId }: WebhookTriggerFieldsProps) {
  const { t } = useTranslation('agents');
  const [copied, setCopied] = useState(false);
  const { later, clear } = useTimeouts();
  const url = webhookUrl(agentId, routineId);
  const copy = () => {
    void navigator.clipboard?.writeText(url).catch(() => undefined);
    setCopied(true);
    clear();
    later(() => setCopied(false), 1600);
  };
  return (
    <div className="flex flex-col gap-2">
      <span className="text-xs font-medium text-fg-secondary">{t('routines.webhookUrl')}</span>
      <div className="flex h-control-lg items-center gap-2 rounded-md border border-line bg-surface pr-1 pl-3">
        <code className="min-w-0 flex-1 truncate font-mono text-xs">{url}</code>
        <IconButton
          size="sm"
          label={copied ? t('common:actions.copied') : t('common:actions.copy')}
          onClick={copy}
        >
          {copied ? (
            <Check strokeWidth={1.75} className="text-success" />
          ) : (
            <Copy strokeWidth={1.75} />
          )}
        </IconButton>
      </div>
      <p className="text-xs text-fg-muted">{t('routines.webhookHint')}</p>
    </div>
  );
}
