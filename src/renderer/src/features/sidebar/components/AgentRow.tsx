import { useTranslation } from 'react-i18next';
import type { Agent } from '@/domain';
import { AgentAvatar } from '@/design-system/mascots';
import { Tag } from '@/design-system/primitives';
import { useRowDrop } from '../hooks/use-drop';
import { isUnder, useSidebarNav } from '../hooks/use-sidebar-nav';
import type { SidebarSectionState } from '../lib/sidebar-model';
import { RowMenu } from './RowMenu';
import { SidebarRow } from './SidebarRow';

export interface AgentRowProps {
  agent: Agent;
  section: SidebarSectionState;
  index: number;
  isLast: boolean;
}

/** Row pointing at an agent's home page rather than a conversation. */
export function AgentRow({ agent, section, index, isLast }: AgentRowProps) {
  const { t } = useTranslation('common');
  const { go, pathname } = useSidebarNav();
  const drop = useRowDrop(section, index);
  const href = `/agents/${agent.id}`;
  const rowKey = `agent:${agent.id}`;

  return (
    <SidebarRow
      dragKey={rowKey}
      active={isUnder(pathname, href)}
      className="h-row gap-2"
      label={agent.name}
      onActivate={(event) => go(href, event)}
      lineBefore={drop.lineBefore}
      lineAfter={isLast && drop.lineAfter}
      onDragOver={drop.onDragOver}
      onDrop={drop.onDrop}
      trailing={<span className="text-2xs text-fg-muted">{t(`mood.${agent.mood}`)}</span>}
      menu={
        <RowMenu
          rowKey={rowKey}
          itemRef={{ kind: 'agent', agentId: agent.id }}
          name={agent.name}
          href={href}
          sectionId={section.id}
        />
      }
    >
      <AgentAvatar agent={agent} size="sm" ringClassName="ring-frame" label={null} />
      <span className="truncate font-medium">{agent.name}</span>
      <Tag size="sm" className="min-w-0 shrink">
        {agent.role}
      </Tag>
    </SidebarRow>
  );
}
