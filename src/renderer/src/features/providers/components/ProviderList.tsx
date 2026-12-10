import { useTranslation } from 'react-i18next';
import type { Provider } from '@/domain';
import { ScrollArea } from '@/design-system/primitives';
import { cn } from '@/shared/lib/cn';
import { enabledCount } from '../lib/models';
import { useProviders } from '../store';
import { ProviderGlyph } from './ProviderGlyph';
import { ProviderStatus } from './ProviderStatus';

export interface ProviderListProps {
  providers: Provider[];
}

/**
 * 260px list: glyph, name, status dot, enabled model count. Connected first.
 * In a narrow page it folds to a glyph rail (names stay available to screen readers and as tooltips).
 */
export function ProviderList({ providers }: ProviderListProps) {
  const { t } = useTranslation('providers');
  const selectedId = useProviders((state) => state.selectedId);
  const select = useProviders((state) => state.select);
  const groups = [
    {
      id: 'active',
      label: t('list.active'),
      items: providers.filter((p) => p.status !== 'disconnected'),
    },
    {
      id: 'available',
      label: t('list.available'),
      items: providers.filter((p) => p.status === 'disconnected'),
    },
  ].filter((group) => group.items.length);

  return (
    <ScrollArea className="w-14 shrink-0 border-r border-line @3xl:w-65">
      <nav aria-label={t('tabs.providers')} className="flex flex-col gap-4 p-2 pt-4">
        {groups.map((group) => (
          <div key={group.id} className="flex flex-col gap-0.5">
            <p className="sr-only px-2 pb-1 text-2xs font-medium text-fg-muted @3xl:not-sr-only">
              {group.label}
            </p>
            {group.items.map((provider) => {
              const selected = provider.id === selectedId;
              const count = enabledCount(provider);
              return (
                <button
                  key={provider.id}
                  type="button"
                  aria-current={selected ? 'true' : undefined}
                  title={provider.name}
                  onClick={() => select(provider.id)}
                  className={cn(
                    'relative flex h-10 items-center justify-center gap-2.5 rounded-md px-2 text-left text-sm transition-colors duration-(--duration-fast) @3xl:justify-start',
                    selected
                      ? 'bg-selected text-fg'
                      : 'text-fg-secondary hover:bg-hover hover:text-fg',
                  )}
                >
                  <ProviderGlyph provider={provider} size="sm" />
                  <span className="sr-only min-w-0 flex-1 truncate font-medium @3xl:not-sr-only">
                    {provider.name}
                  </span>
                  {provider.status !== 'disconnected' ? (
                    <span className="hidden text-xs text-fg-muted tabular @3xl:inline">
                      {t('list.models', { count })}
                    </span>
                  ) : null}
                  <ProviderStatus
                    provider={provider}
                    variant="dot"
                    className="absolute top-1.5 right-1.5 @3xl:static"
                  />
                </button>
              );
            })}
          </div>
        ))}
      </nav>
    </ScrollArea>
  );
}
