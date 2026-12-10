import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { SidebarSection } from '@/domain';
import { moveItem, moveSection, type SectionSort, type SidebarSectionState } from './sidebar-model';

type Flags = Record<string, true>;

interface SidebarState {
  /** User-ordered sections; `null` until seeded from the service. */
  sections: SidebarSectionState[] | null;
  /** Expanded project / worktree rows, by key. */
  expanded: Flags;
  pinned: Flags;
  muted: Flags;
  /** Manual read state per conversation id, overriding the unread count. */
  readOverride: Record<string, 'read' | 'unread'>;
  archived: Flags;
  unreadOnly: boolean;

  seed: (sections: SidebarSection[]) => void;
  toggleSection: (id: string) => void;
  setSectionCollapsed: (id: string, collapsed: boolean) => void;
  collapseOthers: (id: string) => void;
  renameSection: (id: string, name: string) => void;
  addSection: (name: string) => string;
  deleteSection: (id: string) => void;
  setSort: (id: string, sort: SectionSort) => void;
  moveSection: (id: string, toIndex: number) => void;
  moveItem: (key: string, toSectionId: string, toIndex: number) => void;
  toggleExpanded: (key: string) => void;
  setExpanded: (key: string, expanded: boolean) => void;
  togglePinned: (key: string) => void;
  toggleMuted: (key: string) => void;
  setRead: (conversationId: string, read: boolean) => void;
  archive: (key: string) => void;
  unarchive: (key: string) => void;
  setUnreadOnly: (unreadOnly: boolean) => void;
}

const toggle = (flags: Flags, key: string): Flags => {
  const next = { ...flags };
  if (next[key]) delete next[key];
  else next[key] = true;
  return next;
};

let sectionSeq = 0;

const initial = {
  sections: null,
  expanded: { 'repo:acme-web': true, 'worktree:wt-checkout': true } as Flags,
  pinned: {} as Flags,
  muted: {} as Flags,
  readOverride: {},
  archived: {} as Flags,
  unreadOnly: false,
};

/** Sidebar layout the user owns: section order, collapse, names and per-row flags. Persisted. */
export const useSidebarStore = create<SidebarState>()(
  persist(
    (set) => {
      const update = (fn: (sections: SidebarSectionState[]) => SidebarSectionState[]) =>
        set((state) => (state.sections ? { sections: fn(state.sections) } : state));
      const patch = (id: string, change: Partial<SidebarSectionState>) =>
        update((sections) => sections.map((s) => (s.id === id ? { ...s, ...change } : s)));

      return {
        ...initial,
        seed: (sections) =>
          set((state) => (state.sections ? state : { sections: sections.map((s) => ({ ...s })) })),
        toggleSection: (id) =>
          update((sections) =>
            sections.map((s) => (s.id === id ? { ...s, collapsed: !s.collapsed } : s)),
          ),
        setSectionCollapsed: (id, collapsed) => patch(id, { collapsed }),
        collapseOthers: (id) =>
          update((sections) => sections.map((s) => ({ ...s, collapsed: s.id !== id }))),
        renameSection: (id, name) => {
          const trimmed = name.trim();
          if (trimmed) patch(id, { name: trimmed });
        },
        addSection: (name) => {
          const id = `sec-custom-${Date.now().toString(36)}-${sectionSeq++}`;
          update((sections) => [
            ...sections,
            { id, name: name.trim(), kind: 'custom', collapsed: false, items: [] },
          ]);
          return id;
        },
        deleteSection: (id) =>
          update((sections) => sections.filter((s) => s.id !== id || s.kind !== 'custom')),
        setSort: (id, sort) => patch(id, { sort }),
        moveSection: (id, toIndex) => update((sections) => moveSection(sections, id, toIndex)),
        moveItem: (key, toSectionId, toIndex) =>
          update((sections) => moveItem(sections, key, toSectionId, toIndex)),
        toggleExpanded: (key) => set((state) => ({ expanded: toggle(state.expanded, key) })),
        setExpanded: (key, expanded) =>
          set((state) =>
            Boolean(state.expanded[key]) === expanded
              ? state
              : { expanded: toggle(state.expanded, key) },
          ),
        togglePinned: (key) => set((state) => ({ pinned: toggle(state.pinned, key) })),
        toggleMuted: (key) => set((state) => ({ muted: toggle(state.muted, key) })),
        setRead: (conversationId, read) =>
          set((state) => ({
            readOverride: { ...state.readOverride, [conversationId]: read ? 'read' : 'unread' },
          })),
        archive: (key) => set((state) => ({ archived: { ...state.archived, [key]: true } })),
        unarchive: (key) => set((state) => ({ archived: toggle(state.archived, key) })),
        setUnreadOnly: (unreadOnly) => set({ unreadOnly }),
      };
    },
    {
      name: 'koda.sidebar',
      version: 1,
      partialize: ({ sections, expanded, pinned, muted, readOverride, archived, unreadOnly }) => ({
        sections,
        expanded,
        pinned,
        muted,
        readOverride,
        archived,
        unreadOnly,
      }),
    },
  ),
);

/** Back to the factory layout (tests and "reset sidebar"). */
export function resetSidebarStore() {
  useSidebarStore.setState({ ...initial });
}

/** Unread count after manual read/unread overrides. */
export function effectiveUnread(
  conversationId: string,
  unread: number,
  override: SidebarState['readOverride'],
): number {
  const manual = override[conversationId];
  if (manual === 'read') return 0;
  if (manual === 'unread') return Math.max(1, unread);
  return unread;
}
