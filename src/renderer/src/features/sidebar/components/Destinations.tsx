import { useTranslation } from 'react-i18next';
import { cn } from '@/shared/lib/cn';
import { useDestinations } from '../hooks/use-destinations';
import { isUnder, useSidebarNav } from '../hooks/use-sidebar-nav';

/** Fixed rows under the search: Inbox, Tasks, Automations, Agents, Reports. */
export function Destinations() {
  const { t } = useTranslation('sidebar');
  const { go, pathname } = useSidebarNav();
  const destinations = useDestinations();

  return (
    <nav aria-label={t('label')} className="flex flex-col gap-px px-2">
      {destinations.map(({ id, path, icon: Icon, count, tone }) => {
        const active = isUnder(pathname, path) && !pathname.startsWith('/agents/new');
        const label = t(`destinations.${id}`);
        return (
          <button
            key={id}
            type="button"
            aria-current={active ? 'page' : undefined}
            onClick={(event) => go(path, event)}
            onAuxClick={(event) => event.button === 1 && go(path, event)}
            className={cn(
              'flex h-row items-center gap-2.5 rounded-md px-2 text-sm font-medium text-fg-secondary outline-none',
              'transition-[background-color,color] duration-(--duration-fast) ease-out',
              'hover:bg-hover hover:text-fg focus-visible:ring-2 focus-visible:ring-ring',
              active && 'bg-selected text-fg hover:bg-selected',
            )}
          >
            <Icon strokeWidth={1.75} className="size-4 shrink-0 text-fg-muted" />
            <span className="min-w-0 flex-1 truncate text-left">{label}</span>
            {count ? (
              <span
                aria-label={
                  tone === 'warning'
                    ? t('destinations.needsYou', { count })
                    : t('destinations.unread', { count })
                }
                className={cn(
                  'min-w-5 rounded-full px-1.5 text-center text-2xs leading-4.5 font-semibold tabular',
                  tone === 'warning'
                    ? 'bg-warning-soft text-warning'
                    : 'bg-active text-fg-secondary',
                )}
              >
                {count}
              </span>
            ) : null}
          </button>
        );
      })}
    </nav>
  );
}
