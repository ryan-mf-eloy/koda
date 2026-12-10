import type {
  Agent,
  Conversation,
  Host,
  InboxItem,
  Provider,
  Repo,
  StatusSnapshot,
  Task,
  TerminalSession,
} from '@/domain';
import { services, useResource } from '@/services';

export interface StatusData {
  status?: StatusSnapshot;
  providers: Provider[];
  agents: Agent[];
  conversations: Conversation[];
  tasks: Task[];
  inbox: InboxItem[];
  hosts: Host[];
  repos: Repo[];
  /** Terminal sessions across every worktree, with the worktree they run in. */
  terminals: (TerminalSession & { worktree: string })[];
}

const none: never[] = [];

/** Everything the status bar and its popovers read. Missing lists are empty while loading. */
export function useStatusData(): StatusData {
  const status = useResource(() => services.session.status(), []);
  const providers = useResource(() => services.providers.list(), []);
  const agents = useResource(() => services.agents.list(), []);
  const conversations = useResource(() => services.chat.conversations(), []);
  const tasks = useResource(() => services.tasks.list(), []);
  const inbox = useResource(() => services.inbox.list(), []);
  const hosts = useResource(() => services.code.hosts(), []);
  const repos = useResource(() => services.code.repos(), []);
  const terminals = useResource(async () => {
    const worktrees = (repos.data ?? []).flatMap((repo) => repo.worktrees);
    const lists = await Promise.all(worktrees.map((w) => services.code.terminals(w.id)));
    return lists.flatMap((list, i) =>
      list.map((term) => ({ ...term, worktree: worktrees[i]!.name })),
    );
  }, [repos.data]);

  return {
    status: status.data,
    providers: providers.data ?? none,
    agents: agents.data ?? none,
    conversations: conversations.data ?? none,
    tasks: tasks.data ?? none,
    inbox: inbox.data ?? none,
    hosts: hosts.data ?? none,
    repos: repos.data ?? none,
    terminals: terminals.data ?? none,
  };
}
