/** The inbox shell (L25 §2.2, §3, §4.1, §5.4–§5.7), M1: no producers until M7. */
export { createInbox } from './service';
export type { InboxDeps } from './context';
export { MessageKeySchema, NewInboxItemSchema } from './item-input';
export type * from './ports';
