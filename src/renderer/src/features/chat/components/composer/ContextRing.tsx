import { useTranslation } from 'react-i18next';
import { RingProgress, Tooltip } from '@/design-system/primitives';
import { formatPercent, formatTokens } from '@/shared/lib/format';

export interface ContextRingProps {
  /** 0–1. */
  usage: number;
  contextWindow: number;
}

/** Share of the context window in use; amber from 80%. */
export function ContextRing({ usage, contextWindow }: ContextRingProps) {
  const { t, i18n } = useTranslation('chat');
  const label = t('composer.context', {
    percent: formatPercent(usage),
    used: formatTokens(Math.round(usage * contextWindow), i18n.language),
    total: formatTokens(contextWindow, i18n.language),
  });
  return (
    <Tooltip content={label}>
      <button
        type="button"
        aria-label={label}
        className="flex size-control-md items-center justify-center rounded-md transition-colors duration-(--duration-fast) hover:bg-hover"
      >
        <RingProgress value={usage} size={16} strokeWidth={2} />
      </button>
    </Tooltip>
  );
}
