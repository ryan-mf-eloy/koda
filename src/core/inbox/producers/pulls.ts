import type { WriteTx } from '../../db';
import type { NewInboxItem } from '../item-input';
import type { ConsumedEvent, PULL_EVENTS } from './events';
import type { InboxConsumerDeps } from './ports';

type PullEvent = Extract<ConsumedEvent, { name: (typeof PULL_EVENTS)[number] }>;

/** The case of a login is the forge's own choice. */
const same = (a: string, b: string | undefined) => a.toLowerCase() === b?.toLowerCase();

/**
 * Pull requests that want the user, and the merged ones of an agent (L25 §5.2, R4723). An agent
 * works on the forge with the account of the user, so that login stands for both.
 */
export function applyPull(
  { inbox, sources }: Pick<InboxConsumerDeps, 'inbox' | 'sources'>,
  event: PullEvent,
  tx: WriteTx,
): void {
  const { repoId, number } = event.payload;
  const coalesceKey = `pr:${repoId}#${number}`;
  const add = (item: Pick<NewInboxItem, 'kind' | 'titleKey'> & Partial<NewInboxItem>) =>
    inbox.add(
      {
        titleParams: { number },
        href: `/code/${repoId}/pulls/${number}`,
        coalesceKey,
        eventSeq: event.seq,
        at: event.at,
        ...item,
      },
      tx,
    );
  const settle = () => inbox.resolve({ coalesceKey }, 'closed', tx);
  switch (event.name) {
    case 'pr.review_requested': {
      if (!same(event.payload.reviewer, sources.forgeLogin?.(repoId))) return;
      if (sources.openPull(repoId, number))
        add({ kind: 'review', titleKey: 'inbox.review_requested' });
      return;
    }
    case 'pr.review_submitted': {
      const { reviewer, state } = event.payload;
      const me = sources.forgeLogin?.(repoId);
      // The user did what the item asked for.
      if (same(reviewer, me)) return void settle();
      const pull = sources.openPull(repoId, number);
      if (state !== 'changes_requested' || !pull || !same(pull.author, me)) return;
      add({
        kind: 'review',
        titleKey: 'inbox.changes_requested',
        titleParams: { number, reviewer },
      });
      return;
    }
    case 'pr.merged': {
      const { agentId } = event.payload;
      if (agentId === undefined || sources.agentName(agentId) === undefined) return void settle();
      add({ kind: 'finished', titleKey: 'inbox.pr_merged', agentId });
      return;
    }
    case 'pr.closed':
      settle();
  }
}
