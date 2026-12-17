import type { Principal } from '@koda/contracts/principal';
import type { ProjectFocus } from '@koda/contracts/rpc/live';

export interface Focus {
  conversationId?: string | undefined;
  worktreeId?: string | undefined;
  project?: ProjectFocus | undefined;
}
export interface Visibility {
  visible: boolean;
  focused: boolean;
  detail?: 'memory' | null | undefined;
}
interface Viewer {
  clientId: string;
  principal: Principal;
}
export type VisibleProject = (subject: ProjectFocus) => () => void;

interface State {
  visible: boolean;
  focused: boolean;
  focus: Focus;
  detail: 'memory' | null;
  streams: number;
  lease?: { subject: ProjectFocus; release: () => void };
}
const MAX_CLIENT_STATES = 64;
function same(a: ProjectFocus, b: ProjectFocus) {
  return a.repoId === b.repoId && a.number === b.number && a.pipelineId === b.pipelineId;
}

export function clientStates(visibleProject?: VisibleProject) {
  const clients = new Map<string, State>();
  const key = ({ principal, clientId }: Viewer) => JSON.stringify([principal, clientId]);
  function state(viewer: Viewer) {
    const id = key(viewer);
    let entry = clients.get(id);
    if (entry) return entry;
    if (clients.size >= MAX_CLIENT_STATES) {
      // Unsubscribed focus can arrive before watch. Never evict a live stream.
      const idle = [...clients].find(([, s]) => s.streams === 0);
      if (idle) clients.delete(idle[0]);
    }
    entry = { visible: true, focused: true, focus: {}, detail: null, streams: 0 };
    clients.set(id, entry);
    return entry;
  }
  function update(s: State, principal: Principal) {
    const subject =
      s.streams > 0 && s.visible && principal === 'local-desktop' ? s.focus.project : undefined;
    if (subject && s.lease && same(subject, s.lease.subject)) return;
    s.lease?.release();
    delete s.lease;
    if (!subject || !visibleProject) return;
    try {
      s.lease = { subject, release: visibleProject(subject) };
    } catch {
      // A removed repository must not interrupt the status stream. Retry on the next focus update.
    }
  }
  return {
    visible(viewer: Viewer) {
      return state(viewer).visible;
    },
    watch(viewer: Viewer, input?: Visibility & { focus?: Focus | undefined }) {
      const s = state(viewer);
      if (input) {
        s.visible = input.visible;
        s.focused = input.focused;
        if (input.focus) s.focus = input.focus;
      }
      s.streams++;
      update(s, viewer.principal);
      return () => {
        if (clients.get(key(viewer)) !== s) return;
        s.streams--;
        if (s.streams !== 0) return;
        clients.delete(key(viewer));
        update(s, viewer.principal);
      };
    },
    focus(viewer: Viewer, focus: Focus) {
      const s = state(viewer);
      s.focus = focus;
      update(s, viewer.principal);
    },
    visibility(viewer: Viewer, next: Visibility) {
      const s = state(viewer);
      const becameVisible = next.visible && !s.visible;
      s.visible = next.visible;
      s.focused = next.focused;
      if (next.detail !== undefined && viewer.principal === 'local-desktop') s.detail = next.detail;
      update(s, viewer.principal);
      return becameVisible;
    },
    close() {
      for (const s of clients.values()) s.lease?.release();
      clients.clear();
    },
  };
}
