import type { EnforcementView } from '@koda/contracts/entities/guardrails';
import type { WriteTx } from '../../db';
import type { InboxService, InboxWriter } from '../../inbox';
import type { InstallDeps } from '../../runtimes';
import type { Kernel } from './types';

export function runtimeNotices(k: Kernel, inbox: InboxService): NonNullable<InstallDeps['notice']> {
  return (key, runtime, id) => {
    const titleKey =
      key === 'provider.cli_signed_out' ? 'inbox.cli_signed_out' : 'inbox.runtime_blocked';
    k.db.write((tx) =>
      inbox.add(
        {
          href: '/providers',
          kind: 'notice',
          titleKey,
          titleParams: { runtime },
          coalesceKey: key + ':' + (id ?? runtime),
          eventSeq: 0,
          at: k.clock.now(),
        },
        tx,
      ),
    );
  };
}

export function externalRuntimeNotice(
  tx: WriteTx,
  inbox: InboxWriter,
  view: Pick<EnforcementView, 'agentId' | 'runtime' | 'target'>,
) {
  const { agentId, runtime, target } = view;
  const agent = tx.conn.prepare('select name from agents where id=?').pluck().get(agentId);
  if (typeof agent !== 'string' || runtime === 'native') return;
  inbox.add(
    {
      kind: 'failed',
      variant: 'external-runtime',
      agentId,
      href: '/agents/' + agentId + '?dialog=audience',
      titleKey: 'inbox.external_runtime_unacknowledged',
      titleParams: { agent, runtime, target },
      coalesceKey: ['external-runtime', agentId, runtime, target].join(':'),
      eventSeq: 0,
    },
    tx,
  );
}
