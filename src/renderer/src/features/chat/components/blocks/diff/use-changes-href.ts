import { loadConversationView, services, useResource } from '@/services';

/** Route of the changes view for the conversation's worktree, when it has one. */
export function useChangesHref(conversationId: string | undefined): string | undefined {
  const resource = useResource(async () => {
    if (!conversationId) return undefined;
    const [conversation, repos] = await Promise.all([
      loadConversationView(conversationId),
      services.code.repos(),
    ]);
    const worktreeId = conversation?.worktreeId;
    const repo = worktreeId
      ? repos.find((candidate) => candidate.worktrees.some((wt) => wt.id === worktreeId))
      : undefined;
    return repo && worktreeId ? `/code/${repo.id}/changes/${worktreeId}` : undefined;
  }, [conversationId]);
  return resource.data;
}
