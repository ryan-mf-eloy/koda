import { useEffect } from 'react';
import { matchPath, useLocation } from 'react-router';
import { coreEntityId, runCommand } from '@/services';

/** What the open screen looks at, as `status.setFocus` takes it (L22 §3.2). */
export function focusOf(pathname: string): { conversationId?: string; worktreeId?: string } {
  const chat = matchPath('/chat/:conversationId', pathname);
  if (chat?.params.conversationId) {
    const id = coreEntityId('cnv', chat.params.conversationId);
    // A route that is not a Core id (an unknown slug) names no conversation.
    return id.startsWith('cnv_') ? { conversationId: id } : {};
  }
  const changes = matchPath('/code/:repoId/changes/:worktreeId', pathname);
  return changes?.params.worktreeId ? { worktreeId: changes.params.worktreeId } : {};
}

/**
 * Tells the Core which conversation or worktree the window shows, on every route change (L22 §9),
 * so it samples what the person looks at first. The Core keeps one focus per window.
 */
export function useStatusFocus(clientId: string): void {
  const { pathname } = useLocation();
  useEffect(() => {
    void runCommand('status.setFocus', {
      clientId,
      ...(focusOf(pathname) as { conversationId?: `cnv_${string}`; worktreeId?: string }),
    }).catch(() => {});
  }, [clientId, pathname]);
}
