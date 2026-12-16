import { create } from 'zustand';
import type { InboxItem } from '@/domain';
import { readQuery, runCommand, type ApprovalAnswer } from '@/services';
import { approvalFacts, rememberApprovals } from '@/shared/lib/approval-facts';
import { holdAnswer, isUnloading, undoHeldAnswer } from '@/shared/lib/deferred-answers';
import { matchesFilter, setRead, type InboxFilter } from './lib/inbox-logic';

export type DecisionChoice = 'approve' | 'deny';

/** The approval a decision item stands for (L25: an item of an approval carries its `apr_` id). */
export const approvalOf = (itemId: string) => (itemId.startsWith('apr_') ? itemId : undefined);

const APPROVE: readonly ApprovalAnswer[] = ['allow-once', 'continue', 'extend', 'happened'];
const DENY: readonly ApprovalAnswer[] = ['deny', 'stop', 'skip'];

/**
 * The answer Approve or Deny stands for, among the options the approval offers (L09 §5.8): a tool
 * or egress approval takes allow-once and deny, a limit continue and stop, a budget extend and stop,
 * "Did this happen?" happened and skip. Until its options are known: allow-once and deny.
 */
export function answerFor(
  choice: DecisionChoice,
  options: readonly string[] | undefined,
): ApprovalAnswer {
  const fallback: ApprovalAnswer = choice === 'approve' ? 'allow-once' : 'deny';
  if (!options) return fallback;
  const wanted = choice === 'approve' ? APPROVE : DENY;
  return wanted.find((answer) => options.includes(answer)) ?? fallback;
}

/** The options of an approval: remembered by a screen that read it, else read now. */
async function optionsOf(approvalId: `apr_${string}`): Promise<readonly string[] | undefined> {
  const known = approvalFacts(approvalId);
  if (known) return known.options;
  try {
    const approval = await readQuery('approvals.get', { approvalId });
    rememberApprovals([approval]);
    return approval.options;
  } catch {
    return undefined;
  }
}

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
    const apr = approvalId as `apr_${string}`;
    const putBack = () => {
      set((state) => {
        const decisions = { ...state.decisions };
        delete decisions[id];
        return { decisions, items: setRead(state.items, [id], false) };
      });
    };
    holdAnswer(
      id,
      { choice },
      async () => {
        const leaving = isUnloading() ? { immediate: true } : undefined;
        // Known options leave no awaited hop before the send (the page may be unloading).
        const options = approvalFacts(apr)?.options ?? (await optionsOf(apr));
        const answer = answerFor(choice, options);
        return runCommand('approvals.answer', { approvalId: apr, answer }, leaving).then(
          () => true,
          () => false,
        );
      },
      { expiresAt: approvalFacts(apr)?.expiresAt, onDiscard: putBack },
    );
  },
  undoDecision: (id) => {
    // An answer already sent to the Core is final: only a held one can be taken back.
    if (approvalOf(id)) {
      undoHeldAnswer(id);
      return;
    }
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
