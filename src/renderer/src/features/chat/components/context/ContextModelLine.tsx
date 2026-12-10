import { useTranslation } from 'react-i18next';
import { ModelIcon } from '@/design-system/brands';
import { EffortPill } from '@/design-system/primitives';
import { cn } from '@/shared/lib/cn';
import { useChat } from '../chat-context';
import { useEffortLabels } from '../composer/use-effort-labels';
import { useChatStore } from '../model';

/** "Running on" + the conversation's model and its effort pill (the composer's current choice). */
export function ContextModelLine({ className }: { className?: string }) {
  const { t } = useTranslation('chat');
  const { conversation, providers } = useChat();
  const settings = useChatStore((state) => state.chats[conversation.id]?.composer);
  const efforts = useEffortLabels();
  if (!settings) return null;
  const provider = providers.find((p) => p.models.some((m) => m.id === settings.modelId));
  const model = provider?.models.find((m) => m.id === settings.modelId);

  return (
    <p className={cn('flex min-w-0 items-center gap-1.5 text-xs', className)}>
      <span className="shrink-0 text-fg-muted">{t('composer.runningOn')}</span>
      <ModelIcon
        model={model?.slug ?? settings.modelId}
        provider={provider?.brand}
        size={14}
        label={null}
        color
        className="shrink-0"
      />
      <span className="min-w-0 truncate font-medium text-fg">
        {model?.name ?? settings.modelId}
      </span>
      <EffortPill effort={settings.effort} label={efforts[settings.effort]} size="sm" />
    </p>
  );
}
