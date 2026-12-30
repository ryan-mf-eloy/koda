import type { WriteTx } from '../../db';
import type { ConsumedEvent, HOST_EVENTS } from './events';
import type { InboxConsumerDeps } from './ports';

type HostEvent = Extract<ConsumedEvent, { name: (typeof HOST_EVENTS)[number] }>;

const owedKey = (hostId: string) => `host-owed:${hostId}`;
const stateKey = (hostId: string) => `host:${hostId}`;

/** What a host asks of the user: its connection, its key, its bill and what Koda left there (L25 §5.2). */
export function hostItem(
  { sources, inbox }: Pick<InboxConsumerDeps, 'sources' | 'inbox'>,
  event: HostEvent,
  tx: WriteTx,
): void {
  const { hostId } = event.payload;
  const host = sources.host(hostId);
  if (!host) return;
  const common = { titleParams: { host: host.name }, eventSeq: event.seq, at: event.at };
  switch (event.name) {
    case 'host.connected':
      inbox.resolve({ coalesceKey: stateKey(hostId) }, 'closed', tx);
      if (!host.cleanupPending) inbox.resolve({ coalesceKey: owedKey(hostId) }, 'closed', tx);
      return;
    case 'host.disconnected':
      // The other reasons follow from what the user or Koda did.
      if (event.payload.reason !== 'lost' || host.archived) return;
      return void inbox.add(
        {
          ...common,
          kind: 'failed',
          titleKey: 'inbox.host_offline',
          coalesceKey: stateKey(hostId),
          href: '/code',
        },
        tx,
      );
    case 'host.key_mismatch':
      return void inbox.add(
        {
          ...common,
          kind: 'failed',
          titleKey: 'inbox.host_key_mismatch',
          coalesceKey: stateKey(hostId),
          href: '/code',
        },
        tx,
      );
    case 'usage.mirror_flagged': {
      const { reason, usageEventId } = event.payload;
      const model = sources.usedModel(usageEventId);
      if (model === undefined) return;
      return void inbox.add(
        {
          ...common,
          titleParams: { host: host.name, model },
          kind: 'failed',
          titleKey: `inbox.usage_mirror_flagged.${reason}`,
          coalesceKey: `usage-flag:${hostId}`,
          href: '/reports',
        },
        tx,
      );
    }
    case 'host.archived':
      inbox.resolve({ coalesceKey: stateKey(hostId) }, 'closed', tx);
      if (event.payload.cleanup !== 'pending' || !host.cleanupPending) return;
      inbox.add(
        {
          ...common,
          kind: 'notice',
          titleKey: 'inbox.host_cleanup_owed',
          coalesceKey: owedKey(hostId),
          href: '/settings/hosts',
        },
        tx,
      );
  }
}
