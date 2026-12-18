import { useEffect, useMemo } from 'react';
import type { Agent, Conversation, Host, InboxItem, Repo, Task } from '@/domain';
import {
  defaultSidebarLayout,
  services,
  useAgentViews,
  useConversationViews,
  useResource,
} from '@/services';
import { useProjects } from '@/services/code';
import { useQuery } from '@/services';
import type { Placement } from '../lib/sidebar-model';
import { useSidebarStore } from '../lib/sidebar-store';

export interface SidebarData {
  ready: boolean;
  agents: Map<string, Agent>;
  conversations: Map<string, Conversation>;
  repos: Map<string, Repo>;
  hosts: Map<string, Host>;
  inbox: InboxItem[];
  tasks: Task[];
}

const byId = <T extends { id: string }>(items: T[] | undefined) =>
  new Map((items ?? []).map((item) => [item.id, item]));

/** Where a row goes when the user has not placed it (coding sessions live under their repo). */
function placements(conversations: Conversation[], repos: Repo[]): Placement[] {
  const rows: Placement[] = [];
  for (const conversation of conversations) {
    if (conversation.kind === 'session') continue;
    rows.push({
      ref: { kind: 'conversation', conversationId: conversation.id },
      home: conversation.kind === 'dm' ? 'agents' : 'channels',
    });
  }
  for (const repo of repos) rows.push({ ref: { kind: 'repo', repoId: repo.id }, home: 'projects' });
  return rows;
}

/**
 * Everything the sidebar renders. The layout is the device's (`koda.sidebar`, seeded from the
 * renderer's default); the rows come from `agents.list` and `conversations.list` (L30 §5.10).
 * Inbox and tasks stay on the legacy reads until their milestones; a target that has
 * none (`legacy-unavailable`) shows the sidebar without them.
 */
export function useSidebarData(): SidebarData {
  const agents = useAgentViews();
  const conversations = useConversationViews();
  const repos = useProjects();
  const hosts = useQuery('code.listHosts', {});
  const inbox = useResource(() => services.inbox.list(), []);
  const tasks = useResource(() => services.tasks.list(), []);
  const seed = useSidebarStore((state) => state.seed);
  const place = useSidebarStore((state) => state.place);

  useEffect(() => seed(defaultSidebarLayout()), [seed]);

  const ready =
    agents.status === 'ready' && conversations.status === 'ready' && repos.status !== 'loading';

  useEffect(() => {
    if (ready) place(placements(conversations.data ?? [], repos.data ?? []));
  }, [ready, conversations.data, repos.data, place]);

  return useMemo(
    () => ({
      ready,
      agents: byId(agents.data),
      conversations: byId(conversations.data),
      repos: byId(repos.data),
      hosts: byId(hosts.data),
      inbox: inbox.data ?? [],
      tasks: tasks.data ?? [],
    }),
    [ready, agents.data, conversations.data, repos.data, hosts.data, inbox.data, tasks.data],
  );
}
