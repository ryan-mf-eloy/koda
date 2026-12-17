import { Check, Server } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { brandLabel, ProviderIcon } from '@/design-system/brands';
import { cn } from '@/shared/lib/cn';
import type { ProviderChoice } from '../lib/onboarding-reducer';

export interface ProviderCardProps {
  provider: ProviderChoice;
  selected: boolean;
  disabled?: boolean;
  connected: boolean;
  onSelect: () => void;
}

/** A selectable provider tile: glyph + name, ring when picked, tick once connected. */
export function ProviderCard({
  provider,
  selected,
  connected,
  disabled,
  onSelect,
}: ProviderCardProps) {
  const { t } = useTranslation('onboarding');
  const name = provider === 'other' ? t('connect.other') : brandLabel(provider);
  return (
    <button
      type="button"
      disabled={disabled}
      aria-pressed={selected}
      onClick={onSelect}
      className={cn(
        'relative flex h-20 flex-col items-center justify-center gap-2 rounded-lg border bg-surface text-sm transition-[border-color,background-color,transform] duration-120 outline-none focus-visible:ring-2 focus-visible:ring-line-strong active:scale-[0.98]',
        selected
          ? 'border-fg/60 bg-raised text-fg'
          : 'border-line text-fg-secondary hover:bg-hover',
      )}
    >
      {provider === 'other' ? (
        <Server strokeWidth={1.75} className="size-5" />
      ) : (
        <ProviderIcon brand={provider} size={20} label={null} color />
      )}
      <span className="font-medium">{name}</span>
      {connected ? (
        <span className="absolute top-2 right-2 flex size-4 animate-scale-in items-center justify-center rounded-full bg-success text-canvas">
          <Check strokeWidth={2.5} className="size-3" />
        </span>
      ) : null}
    </button>
  );
}
