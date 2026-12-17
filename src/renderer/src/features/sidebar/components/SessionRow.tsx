import { SidebarWarning } from '@/features/providers';
import { useTranslation } from 'react-i18next';
import type { AgentMood, Conversation } from '@/domain';
import { StatusGlyph, type AgentStatus } from '@/design-system/primitives';
import { useLiveMood } from '@/shared/agents';
import { formatRelative } from '@/shared/lib/format';
import { useSidebarContext } from '../hooks/sidebar-context';
import { useNow } from '@/shared/live';
import { useSidebarNav } from '../hooks/use-sidebar-nav';
import { SidebarRow } from './SidebarRow';

export interface SessionRowProps {
  session: Conversation;
}

const statusForMood: Partial<Record<AgentMood, AgentStatus>> = {
  working: 'working',
  thinking: 'working',
  speaking: 'working',
  waiting: 'needs-you',
  error: 'failed',
  success: 'done',
};

/** A coding session inside a worktree: 28px, indented, with model slug and time. */
export function SessionRow({ session }: SessionRowProps) {
  const { t, i18n } = useTranslation('sidebar');
  const { agents } = useSidebarContext();
  const { go, pathname } = useSidebarNav();
  const href = `/chat/${session.id}`;
  const agent = agents.get(session.agentIds[0] ?? '');
  const now = useNow();
  const recent = now - Date.parse(session.updatedAt) < 5 * 60_000;
  const mood = useLiveMood(agent?.id, agent?.mood ?? 'idle');
  const status: AgentStatus =
    (agent && recent ? statusForMood[mood] : undefined) ?? (recent ? 'working' : 'done');

  return (
    <SidebarRow
      active={pathname === href}
      className="h-7 gap-2 pl-11 text-xs"
      onActivate={(event) => go(href, event)}
      trailing={
        <span className="text-2xs text-fg-muted tabular">
          {formatRelative(session.updatedAt, new Date(now), i18n.language)}
        </span>
      }
    >
      <StatusGlyph status={status} size={12} label={t(`status.${status}`)} />
      <span className="min-w-0 flex-1 truncate">{session.title}</span>
      <SidebarWarning row={session} />
      {session.modelId ? (
        <span className="hidden max-w-20 shrink truncate font-mono text-2xs text-fg-muted @[17rem]:inline">
          {session.modelId}
        </span>
      ) : null}
    </SidebarRow>
  );
}
