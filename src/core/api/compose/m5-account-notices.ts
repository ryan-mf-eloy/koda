import { accountNotice, type InboxService } from '../../inbox';
import type { IntegrationAccountDeps } from '../../integrations';
import type { Kernel } from './types';

export function accountNotices(
  k: Kernel,
  inbox: () => InboxService,
): IntegrationAccountDeps['notify'] {
  return (tx, input) => {
    // Failure events are durable, but an expiring token is still connected.
    if (input.reason !== 'token_expiring') return;
    const link = accountNotice(tx, input, 'connected', input.reason);
    if (link)
      inbox().add(
        {
          ...link,
          kind: 'notice',
          titleKey: 'inbox.token_expiring',
          coalesceKey: 'token-expiring:' + input.accountId,
          eventSeq: 0,
          at: k.clock.now(),
        },
        tx,
      );
  };
}
