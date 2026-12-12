import { createContext, type ContextModule } from '../../context';
import type { ConversationsModule } from '../../engine';
import type { Late } from './late';
import type { Kernel } from './types';

/**
 * Step 7 of the M3 breakdown §2.5 (package X, L07): token accounting over the context tables and
 * the `chat.slashCommands` facade over the engine's conversations (late: the engine is built
 * after this step). Every conversation runs the native runtime until CLI runtimes land (M6).
 *
 * Wired elsewhere, once their producers exist: the assembler (`context.assembler(ports)`) is built
 * by the runner at step 9 (`runner.ts`, `runner-context.ts`), and `context.estimator` reaches the
 * ledger as `compose.ts` builds usage right after this step (`buildUsage`, L21 §5.8).
 */
export function buildContext(
  k: Kernel,
  deps: { engine: Late<ConversationsModule> },
): ContextModule {
  return createContext({
    db: k.db,
    clock: k.clock,
    conversations: {
      get(conversationId) {
        const conversation = deps.engine.get().service.get(conversationId);
        return conversation ? { id: conversation.id, runtime: 'native' } : undefined;
      },
    },
  });
}
