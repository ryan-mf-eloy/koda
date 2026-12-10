import { useEffect, useMemo } from 'react';
import type { Agent, Conversation, Host, InboxItem, Repo, Task } from '@/domain';
import { services, useResource } from '@/services';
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

/** Everything the sidebar renders, plus seeding the user-owned section layout. */
export function useSidebarData(): SidebarData {
  const sections = useResource(() => services.sidebar.sections(), []);
  const agents = useResource(() => services.agents.list(), []);
  const conversations = useResource(() => services.chat.conversations(), []);
  const repos = useResource(() => services.code.repos(), []);
  const hosts = useResource(() => services.code.hosts(), []);
  const inbox = useResource(() => services.inbox.list(), []);
  const tasks = useResource(() => services.tasks.list(), []);
  const seed = useSidebarStore((state) => state.seed);

  useEffect(() => {
    if (sections.status === 'ready') seed(sections.data);
  }, [sections, seed]);

  const ready =
    sections.status === 'ready' &&
    agents.status === 'ready' &&
    conversations.status === 'ready' &&
    repos.status === 'ready';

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
