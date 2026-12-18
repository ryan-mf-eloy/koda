import type { Agent, Conversation, Host, InboxItem, Provider, Repo, Task } from '@/domain';
import {
  legacyEntityId,
  services,
  useQuery,
  type CoreInboxItem,
  type StatusSnapshotEntity,
  useAgentViews,
  useConversationViews,
  useProviderViews,
  useResource,
} from '@/services';
import { useProjects } from '@/services/code';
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
  terminals: { id: string; title: string; cwd: string; worktree: string; running: boolean }[];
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
  const hosts = useQuery('code.listHosts', {});
  const repos = useProjects();
  const latest = useQuery('inbox.latest', { count: 5 });
  const terminals = useQuery('code.listTerminals', {});
  const trees = new Map(
    (repos.data ?? []).flatMap((repo) => repo.worktrees.map((w) => [w.id, w.name] as const)),
  );
  const live =
    terminals.status === 'ready' && terminals.data
      ? terminals.data
          .filter((t) => t.state === 'running' || t.state === 'reattaching')
          .map(({ id, title, cwd, worktreeId, state }) => ({
            id,
            title,
            cwd,
            worktree: worktreeId ? (trees.get(legacyEntityId(worktreeId)) ?? '') : '',
            running: state === 'running',
          }))
      : none;
  return {
    status,
    providers: providers.data ?? none,
    agents: agents.data ?? none,
    conversations: conversations.data ?? none,
    tasks: tasks.data ?? none,
    inbox: inbox.data ?? none,
    hosts: hosts.data ?? none,
    repos: repos.data ?? none,
    terminals: live,
    latestInbox: latest.data,
    served: {
      hosts: hosts.status === 'ready',
      terminals: terminals.status === 'ready',
      inbox: inbox.status === 'ready',
    },
    refetchProviders: providers.refetch,
  };
}
