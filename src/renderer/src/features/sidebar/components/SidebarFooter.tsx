import { ChevronsUpDown } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router';
import { Avatar, IconButton, Tooltip } from '@/design-system/primitives';
import { services, useResource } from '@/services';
import { useFooterLinks } from '../hooks/use-footer-links';
import { isUnder } from '../hooks/use-sidebar-nav';
import { UserMenu } from './UserMenu';

/** Bottom of the expanded sidebar: utility icons, then the user chip. */
export function SidebarFooter() {
  const { t } = useTranslation('sidebar');
  const { pathname } = useLocation();
  const links = useFooterLinks();
  const user = useResource(() => services.session.user(), []);

  return (
    <div className="flex flex-col gap-1 border-t border-line px-2 pt-2 pb-2">
      <div className="flex items-center gap-0.5">
        {links.map(({ id, icon: Icon, label, path, kbd, run }) => (
          <Tooltip key={id} content={label} kbd={kbd}>
            <IconButton
              label={label}
              active={path ? isUnder(pathname, path) : false}
              onClick={(event) => run(event)}
            >
              <Icon strokeWidth={1.75} />
            </IconButton>
          </Tooltip>
        ))}
      </div>
      <UserMenu
        trigger={
          <button
            type="button"
            className="flex h-10 w-full items-center gap-2.5 rounded-md px-2 text-left transition-colors duration-(--duration-fast) outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-hover"
          >
            <span className="sr-only">{t('footer.account')}</span>
            <Avatar name={user.data?.name ?? ' '} size="lg" hue={300} />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-sm font-medium text-fg">{user.data?.name}</span>
              <span className="truncate text-2xs text-fg-muted">{user.data?.email}</span>
            </span>
            <ChevronsUpDown strokeWidth={1.75} className="size-3.5 shrink-0 text-fg-muted" />
          </button>
        }
      />
    </div>
  );
}
