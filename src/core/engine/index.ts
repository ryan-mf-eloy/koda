/**
 * The engine (L06). M1: conversations only (`engine/conversations`); sessions, runs, the queue and
 * recovery arrive in M3.
 */
export { createConversations, type ConversationsModule } from './conversations/service';
export type { ConversationsDeps } from './conversations/context';
export { PURGE_AFTER_MS, PURGE_JOB_KIND } from './conversations/status';
export { emptyAgentDirectory, noJobs } from './defaults';
export type * from './ports';
