import { Check, Cpu } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Provider } from '@/domain';
import { ProviderIcon } from '@/design-system/brands';
import { cn } from '@/shared/lib/cn';

export type ProviderChoice =
  { kind: 'catalog'; provider: Provider } | { kind: 'compatible' } | { kind: 'local' };

export interface ProviderPickerGridProps {
  providers: Provider[];
  onPick: (choice: ProviderChoice) => void;
}

const tile =
  'flex h-20 flex-col items-center justify-center gap-2 rounded-lg border border-line bg-surface px-2 text-sm transition-colors duration-(--duration-fast) hover:border-line-strong hover:bg-raised active:scale-[0.98] disabled:pointer-events-none';

/** Step 1 of "Add provider": every known provider plus custom endpoints. */
export function ProviderPickerGrid({ providers, onPick }: ProviderPickerGridProps) {
  const { t } = useTranslation('providers');
  return (
    <div className="grid grid-cols-3 gap-2">
      {providers.map((provider) => {
        const added = provider.status !== 'disconnected';
        return (
          <button
            key={provider.id}
            type="button"
            disabled={added}
            onClick={() => onPick({ kind: 'catalog', provider })}
            className={cn(tile, 'relative')}
          >
            <ProviderIcon
              brand={provider.brand}
              size={22}
              label={null}
              className={cn(added && 'opacity-50')}
            />
            <span className={cn('font-medium', added && 'text-fg-muted')}>{provider.name}</span>
            {added ? (
              // Just the tick in the corner: a text label collides with the glyph on narrow tiles.
              <span
                title={t('add.added')}
                className="absolute top-2 right-2 flex size-4 items-center justify-center rounded-full bg-success-soft text-success"
              >
                <Check strokeWidth={2.5} className="size-3" aria-hidden />
                <span className="sr-only">{t('add.added')}</span>
              </span>
            ) : null}
          </button>
        );
      })}
      <button type="button" onClick={() => onPick({ kind: 'compatible' })} className={tile}>
        <ProviderIcon brand="custom" size={22} label={null} />
        <span className="text-center leading-4 font-medium">{t('add.compatible')}</span>
      </button>
      <button type="button" onClick={() => onPick({ kind: 'local' })} className={tile}>
        <Cpu strokeWidth={1.75} className="size-5.5" />
        <span className="text-center leading-4 font-medium">{t('add.local')}</span>
      </button>
    </div>
  );
}
