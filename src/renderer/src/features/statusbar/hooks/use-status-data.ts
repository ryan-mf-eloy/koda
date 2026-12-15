import type {
  Agent,
  Conversation,
  Host,
  InboxItem,
  Provider,
  Repo,
  Task,
  TerminalSession,
} from '@/domain';
import {
  services,
  useQuery,
  type CoreInboxItem,
  type StatusSnapshotEntity,
  useAgentViews,
  useConversationViews,
  useProviderViews,
  useResource,
} from '@/services';
import { useStatusWatch } from './use-status-watch';

export interface StatusData {
  /** The Core's snapshot (`status.watch`); undefined until it arrives. */
  status?: StatusSnapshotEntity;
  providers: Provider[];
  agents: Agent[];
  conversations: Conversation[];
  tasks: Task[];
  inbox: InboxItem[];
  hosts: Host[];
  repos: Repo[];
  /** Terminal sessions across every worktree, with the worktree they run in. */
  terminals: (TerminalSession & { worktree: string })[];
  /** The Core's latest inbox items (`inbox.latest`); `undefined` while unread or not served. */
  latestInbox: CoreInboxItem[] | undefined;
  /** What each item is drawn from: false until a source serves it (L22 §9, AGENTS.md rule 12). */
  served: { hosts: boolean; terminals: boolean; inbox: boolean };
  /** Reads the providers' usage again (a window ran past its reset). */
  refetchProviders: () => Promise<void>;
}
const none: never[] = [];

/** Everything the status bar and its popovers read. Missing lists are empty while loading. */
export function useStatusData(): StatusData {
  const status = useStatusWatch();
  const providers = useProviderViews();
  const agents = useAgentViews();
  const conversations = useConversationViews();
  const tasks = useResource(() => services.tasks.list(), []);
  const inbox = useResource(() => services.inbox.list(), []);
  const hosts = useResource(() => services.code.hosts(), []);
  const repos = useResource(() => services.code.repos(), []);
  const latest = useQuery('inbox.latest', { count: 5 });
  const terminals = useResource(async () => {
    const worktrees = (repos.data ?? []).flatMap((repo) => repo.worktrees);
    const lists = await Promise.all(worktrees.map((w) => services.code.terminals(w.id)));
    return lists.flatMap((list, i) =>
      list.map((term) => ({ ...term, worktree: worktrees[i]!.name })),
    );
  }, [repos.data]);

  return {
    status,
    providers: providers.data ?? none,
    agents: agents.data ?? none,
    conversations: conversations.data ?? none,
    tasks: tasks.data ?? none,
    inbox: inbox.data ?? none,
    hosts: hosts.data ?? none,
    repos: repos.data ?? none,
    terminals: terminals.data ?? none,
    latestInbox: latest.data,
    served: {
      hosts: hosts.status === 'ready',
      terminals: terminals.status === 'ready',
      inbox: inbox.status === 'ready',
    },
    refetchProviders: providers.refetch,
  };
}
