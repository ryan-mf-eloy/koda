import { oc } from '@orpc/contract';
import { NotificationKindSchema, PresenceSchema } from '../entities/inbox';
import { OkResultSchema, commandInput } from './common';

/** `notifications.*` (L25 §3.2). Metadata: `team-meta.ts`. */
export const notificationsContract = {
  /** The preview of Settings → Notifications. Errors: `core.no_host`. */
  test: oc.input(commandInput({ kind: NotificationKindSchema })).output(OkResultSchema),
  /**
   * On the desktop main sends the same facts as the bridge message `presence`; this serves dev
   * attach and tests. A `windowId` belongs to the client that named it first (R4102): another one
   * is `rpc.forbidden`.
   */
  setPresence: oc.input(commandInput(PresenceSchema.shape)).output(OkResultSchema),
};
