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

/** 260px list: glyph, name, status dot, enabled model count. Connected first. */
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
    <ScrollArea className="w-65 shrink-0 border-r border-line">
      <nav aria-label={t('tabs.providers')} className="flex flex-col gap-4 p-2 pt-4">
        {groups.map((group) => (
          <div key={group.id} className="flex flex-col gap-0.5">
            <p className="px-2 pb-1 text-2xs font-medium text-fg-muted">{group.label}</p>
            {group.items.map((provider) => {
              const selected = provider.id === selectedId;
              const count = enabledCount(provider);
              return (
                <button
                  key={provider.id}
                  type="button"
                  aria-current={selected ? 'true' : undefined}
                  onClick={() => select(provider.id)}
                  className={cn(
                    'flex h-10 items-center gap-2.5 rounded-md px-2 text-left text-sm transition-colors duration-(--duration-fast)',
                    selected
                      ? 'bg-selected text-fg'
                      : 'text-fg-secondary hover:bg-hover hover:text-fg',
                  )}
                >
                  <ProviderGlyph provider={provider} size="sm" />
                  <span className="min-w-0 flex-1 truncate font-medium">{provider.name}</span>
                  {provider.status !== 'disconnected' ? (
                    <span className="text-xs text-fg-muted tabular">
                      {t('list.models', { count })}
                    </span>
                  ) : null}
                  <ProviderStatus provider={provider} variant="dot" />
                </button>
              );
            })}
          </div>
        ))}
      </nav>
    </ScrollArea>
  );
}
