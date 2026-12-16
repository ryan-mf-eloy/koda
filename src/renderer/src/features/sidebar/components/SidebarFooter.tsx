import { ChevronsUpDown } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Avatar } from '@/design-system/primitives';
import { useSidebarProfile } from '../hooks/use-sidebar-profile';
import { UserMenu } from './UserMenu';

/** Bottom of the expanded sidebar: the user chip; workspace utilities live in its menu. */
export function SidebarFooter() {
  const { t } = useTranslation('sidebar');
  const { user, photo } = useSidebarProfile();

  return (
    <div className="border-t border-line p-2">
      <UserMenu
        email={user?.email ?? null}
        trigger={
          <button
            type="button"
            className="flex h-10 w-full items-center gap-2.5 rounded-md px-2 text-left transition-colors duration-(--duration-fast) outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-hover"
          >
            <span className="sr-only">{t('footer.account')}</span>
            <Avatar key={photo} src={photo} name={user?.name ?? ' '} size="lg" hue={300} />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-sm font-medium text-fg">{user?.name}</span>
              {user?.email ? (
                <span className="truncate text-2xs text-fg-muted">{user.email}</span>
              ) : null}
            </span>
            <ChevronsUpDown strokeWidth={1.75} className="size-3.5 shrink-0 text-fg-muted" />
          </button>
        }
      />
    </div>
  );
}
