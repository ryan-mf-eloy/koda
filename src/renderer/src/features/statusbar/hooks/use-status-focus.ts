import { useEffect } from 'react';
import { matchPath, useLocation } from 'react-router';
import { coreEntityId, runCommand, isId, type Id } from '@/services';

type Focus = {
  conversationId?: Id<'cnv'>;
  worktreeId?: Id<'wtr'>;
  project?: { repoId: Id<'rep'>; number?: number; pipelineId?: string };
};

function selection(repoId: Id<'rep'>, pathname: string): Focus {
  const project = { repoId };
  if (
    ['', '/issues', '/terminal', '/pulls', '/pipelines'].some((end) =>
      matchPath('/code/:repoId' + end, pathname),
    )
  )
    return { project };
  const tree = matchPath('/code/:repoId/changes/:worktreeId', pathname)?.params.worktreeId;
  if (tree) {
    const id = coreEntityId('wtr', tree);
    return isId('wtr', id) ? { project, worktreeId: id } : {};
  }
  const pull = matchPath('/code/:repoId/pulls/:number', pathname)?.params.number;
  if (pull && /^[1-9][0-9]*$/.test(pull) && Number.isSafeInteger(Number(pull)))
    return { project: { repoId, number: Number(pull) } };
  const pipeline = matchPath('/code/:repoId/pipelines/:id', pathname)?.params.id;
  if (pipeline) {
    try {
      const id = decodeURIComponent(pipeline);
      if (id.length <= 256 && /^[^\p{Cc}]+$/u.test(id))
        return { project: { repoId, pipelineId: id } };
    } catch {
      return {};
    }
  }
  return {};
}
export function focusOf(pathname: string): Focus {
  const chat = matchPath('/chat/:conversationId', pathname)?.params.conversationId;
  if (chat) {
    const id = coreEntityId('cnv', chat);
    return isId('cnv', id) ? { conversationId: id } : {};
  }
  const project = matchPath('/code/:repoId/*', pathname)?.params.repoId;
  if (!project) return {};
  const id = coreEntityId('rep', project);
  return isId('rep', id) ? selection(id, pathname) : {};
}

/**
 * Tells the Core which conversation or worktree the window shows, on every route change (L22 §9),
 * so it samples what the person looks at first. The Core keeps one focus per window and forgets it
 * with the stream of the window, so the focus is sent again each time the connection is `live`
 * (R4666).
 */
export function useStatusFocus(clientId: string, live: boolean): void {
  const { pathname } = useLocation();
  useEffect(() => {
    if (!live) return;
    void runCommand('status.setFocus', {
      clientId,
      ...focusOf(pathname),
    }).catch(() => {});
  }, [clientId, live, pathname]);
}
