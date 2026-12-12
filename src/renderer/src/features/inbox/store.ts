import { create } from 'zustand';
import type { InboxItem } from '@/domain';
import { runCommand } from '@/services';
import { holdAnswer, undoHeldAnswer } from '@/shared/lib/deferred-answers';
import { matchesFilter, setRead, type InboxFilter } from './lib/inbox-logic';

export type DecisionChoice = 'approve' | 'deny';

/** The approval a decision item stands for (L25: an item of an approval carries its `apr_` id). */
export const approvalOf = (itemId: string) => (itemId.startsWith('apr_') ? itemId : undefined);

interface InboxState {
  items: InboxItem[];
  seeded: boolean;
  filter: InboxFilter;
  selectedId?: string;
  snoozed: string[];
  /** Read items are folded away once everything is caught up, until the user asks for them. */
  showRead: boolean;
  decisions: Record<string, DecisionChoice>;
  seed: (items: InboxItem[]) => void;
  setFilter: (filter: InboxFilter) => void;
  select: (id: string | undefined) => void;
  markRead: (id: string, read?: boolean) => void;
  markAllRead: () => void;
  snooze: (id: string) => void;
  unsnooze: (id: string) => void;
  setShowRead: (showRead: boolean) => void;
  decide: (id: string, choice: DecisionChoice) => void;
  undoDecision: (id: string) => void;
}

const initial = {
  items: [] as InboxItem[],
  seeded: false,
  filter: 'all' as InboxFilter,
  selectedId: undefined,
  snoozed: [] as string[],
  showRead: true,
  decisions: {} as Record<string, DecisionChoice>,
};

/** Local inbox state, seeded once from `services.inbox.list()`. */
export const useInboxStore = create<InboxState>()((set) => ({
  ...initial,
  seed: (items) => set((state) => (state.seeded ? state : { items, seeded: true })),
  setFilter: (filter) => set({ filter, selectedId: undefined, showRead: true }),
  select: (selectedId) => set({ selectedId }),
  markRead: (id, read = true) => set((state) => ({ items: setRead(state.items, [id], read) })),
  markAllRead: () =>
    set((state) => ({
      items: setRead(
        state.items,
        state.items.filter((item) => matchesFilter(item, state.filter)).map((item) => item.id),
        true,
      ),
      showRead: false,
    })),
  snooze: (id) => set((state) => ({ snoozed: [...state.snoozed, id] })),
  unsnooze: (id) => set((state) => ({ snoozed: state.snoozed.filter((entry) => entry !== id) })),
  setShowRead: (showRead) => set({ showRead }),
  decide: (id, choice) => {
    set((state) => ({
      decisions: { ...state.decisions, [id]: choice },
      items: setRead(state.items, [id], true),
    }));
    const approvalId = approvalOf(id);
    if (!approvalId) return;
    // The first answer wins in the Core, so the answer waits for the undo window and is sent when
    // it closes (or when the person leaves, `flushHeldAnswers`). A refusal (answered elsewhere,
    // expired…) puts the item back as it was.
    holdAnswer(id, { choice }, () =>
      runCommand('approvals.answer', {
        approvalId: approvalId as `apr_${string}`,
        answer: choice === 'approve' ? 'allow-once' : 'deny',
      }).then(
        () => true,
        () => {
          set((state) => {
            const decisions = { ...state.decisions };
            delete decisions[id];
            return { decisions, items: setRead(state.items, [id], false) };
          });
          return false;
        },
      ),
    );
  },
  undoDecision: (id) => {
    // An answer already sent to the Core is final: only a held one can be taken back.
    if (approvalOf(id) && !undoHeldAnswer(id)) return;
    set((state) => {
      const decisions = { ...state.decisions };
      delete decisions[id];
      return { decisions, items: setRead(state.items, [id], false) };
    });
  },
}));

/** Test helper: back to the unseeded state. */
export function resetInboxStore(): void {
  useInboxStore.setState(initial);
}
