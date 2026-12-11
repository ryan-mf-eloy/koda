import type * as z from 'zod';
import type { Principal } from '@koda/contracts/principal';
import type { KodaOutputs } from '@koda/contracts/rpc';
import type { ListInputSchema } from '@koda/contracts/rpc/conversations';
import { notImplemented, type Implementer, type MaybePromise } from './shared';

/**
 * Package P6 (L06 M1 subset): `conversations.*`. `undefined` until `core/engine` lands. `list` is
 * also the `system.boot.sidebar.conversations` part (L01 §3.3).
 */
export interface ConversationsFacade {
  /** `conversations.list` with parsed input; the boot aggregator asks for the first page. */
  list(
    input: ConversationListInput,
    principal: Principal,
  ): MaybePromise<KodaOutputs['conversations']['list']>;
}

/** `conversations.list` input after parsing (defaults applied). */
export type ConversationListInput = z.output<typeof ListInputSchema>;

export function conversationsRoutes(
  os: Implementer,
  conversations: ConversationsFacade | undefined,
) {
  void conversations; // unused until the stubs below are replaced
  return {
    conversations: {
      list: os.conversations.list.handler(notImplemented('conversations.list')),
      get: os.conversations.get.handler(notImplemented('conversations.get')),
      create: os.conversations.create.handler(notImplemented('conversations.create')),
      update: os.conversations.update.handler(notImplemented('conversations.update')),
      markRead: os.conversations.markRead.handler(notImplemented('conversations.markRead')),
      markUnread: os.conversations.markUnread.handler(notImplemented('conversations.markUnread')),
      finish: os.conversations.finish.handler(notImplemented('conversations.finish')),
      archive: os.conversations.archive.handler(notImplemented('conversations.archive')),
      reopen: os.conversations.reopen.handler(notImplemented('conversations.reopen')),
      delete: os.conversations.delete.handler(notImplemented('conversations.delete')),
    },
  };
}
