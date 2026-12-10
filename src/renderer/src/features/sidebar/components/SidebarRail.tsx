import { Plus, Search } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { AgentAvatar, AgentStack } from '@/design-system/mascots';
import { Avatar } from '@/design-system/primitives';
import { useLayout } from '@/shared/layout';
import { services, useResource } from '@/services';
import { useDestinations } from '../hooks/use-destinations';
import { useFooterLinks } from '../hooks/use-footer-links';
import { useRailConversations } from '../hooks/use-rail-conversations';
import { useSidebarContext } from '../hooks/sidebar-context';
import { isUnder, useSidebarNav } from '../hooks/use-sidebar-nav';
import { AddMenu } from './AddMenu';
import { RailButton } from './RailButton';
import { UserMenu } from './UserMenu';

const MAX_AVATARS = 8;

/** The 52px icon rail shown when the sidebar is collapsed. */
export function SidebarRail() {
  const { t } = useTranslation('sidebar');
  const { agents } = useSidebarContext();
  const { go, pathname } = useSidebarNav();
  const setSearchOpen = useLayout((state) => state.setSearchOpen);
  const toggleSidebar = useLayout((state) => state.toggleSidebar);
  const destinations = useDestinations();
  const links = useFooterLinks();
  const conversations = useRailConversations();
  const user = useResource(() => services.session.user(), []);
  const shown = conversations.slice(0, MAX_AVATARS);
  const rest = conversations.length - shown.length;

  return (
    <div className="flex h-full w-13 flex-col items-center gap-1 pt-1 pb-2">
      <RailButton label={t('search')} kbd={['mod', 'K']} onClick={() => setSearchOpen(true)}>
        <Search strokeWidth={1.75} />
      </RailButton>
      <AddMenu
        side="right"
        trigger={
          <RailButton label={t('create')}>
            <Plus strokeWidth={1.75} />
          </RailButton>
        }
      />
      <span aria-hidden className="my-1 h-px w-6 bg-line" />
      {destinations.map(({ id, path, icon: Icon, count, tone }) => (
        <RailButton
          key={id}
          label={t(`destinations.${id}`)}
          active={isUnder(pathname, path)}
          dot={count ? (tone ?? 'default') : false}
          onClick={(event) => go(path, event)}
        >
          <Icon strokeWidth={1.75} />
        </RailButton>
      ))}
      <span aria-hidden className="my-1 h-px w-6 bg-line" />
      <div className="flex min-h-0 flex-1 flex-col items-center gap-1 overflow-hidden">
        {shown.map(({ conversation, unread }) => {
          const href = `/chat/${conversation.id}`;
          const members = conversation.agentIds.flatMap((id) => agents.get(id) ?? []);
          const name =
            conversation.kind === 'channel' ? `#${conversation.title}` : conversation.title;
          return (
            <RailButton
              key={conversation.id}
              label={unread ? `${name} · ${t('row.unread', { count: unread })}` : name}
              active={pathname === href}
              dot={unread > 0 ? 'default' : false}
              onClick={(event) => go(href, event)}
            >
              {conversation.kind === 'channel' ? (
                <AgentStack agents={members} layout="cluster" size="md" />
              ) : members[0] ? (
                <AgentAvatar agent={members[0]} size="md" ringClassName="ring-frame" label={null} />
              ) : null}
            </RailButton>
          );
        })}
        {rest > 0 ? (
          <RailButton label={t('rail.more', { count: rest })} onClick={toggleSidebar}>
            <span className="text-xs font-medium text-fg-muted tabular">+{rest}</span>
          </RailButton>
        ) : null}
      </div>
      {links.map(({ id, icon: Icon, label, path, kbd, run }) => (
        <RailButton
          key={id}
          label={label}
          kbd={kbd}
          active={path ? isUnder(pathname, path) : false}
          onClick={(event) => run(event)}
        >
          <Icon strokeWidth={1.75} />
        </RailButton>
      ))}
      <UserMenu
        side="right"
        trigger={
          <RailButton label={user.data?.name ?? t('footer.account')}>
            <Avatar name={user.data?.name ?? ' '} size="md" hue={300} />
          </RailButton>
        }
      />
    </div>
  );
}
