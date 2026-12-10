import { Check } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Model } from '@/domain';
import { cn } from '@/shared/lib/cn';
import { formatCost, formatTokens } from '@/shared/lib/format';

export interface ModelCardProps {
  model: Model;
  selected: boolean;
  onSelect: () => void;
}

export function ModelCard({ model, selected, onSelect }: ModelCardProps) {
  const { t, i18n } = useTranslation('agents');
  const local = model.tier === 'local';
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={cn(
        'relative flex flex-col gap-2 rounded-lg border p-3 text-left outline-none',
        'transition-colors duration-(--duration-fast) focus-visible:outline-2 focus-visible:outline-ring',
        selected
          ? 'border-fg-secondary bg-selected'
          : 'border-line bg-surface hover:border-line-strong',
      )}
    >
      <span className="flex items-center gap-2 pr-6">
        <span className="truncate text-sm font-medium">{model.name}</span>
        <span className="shrink-0 rounded-sm bg-hover px-1.5 text-2xs text-fg-secondary">
          {t(`model.tiers.${model.tier}`)}
        </span>
      </span>
      <span className="truncate font-mono text-2xs text-fg-muted">{model.slug}</span>
      <span className="flex flex-wrap items-center gap-x-3 text-xs whitespace-nowrap text-fg-muted tabular">
        <span>
          {t('model.contextWindow', { value: formatTokens(model.contextWindow, i18n.language) })}
        </span>
        <span>
          {local
            ? t('model.free')
            : t('model.price', {
                input: formatCost(model.inputPricePerMTok, i18n.language),
                output: formatCost(model.outputPricePerMTok, i18n.language),
              })}
        </span>
      </span>
      {selected ? (
        <span className="absolute top-3 right-3 flex size-4 items-center justify-center rounded-full bg-accent text-accent-fg">
          <Check strokeWidth={2.5} className="size-3" />
        </span>
      ) : null}
    </button>
  );
}
