import { createContext, type ContextModule } from '../../context';
import type { ConversationsModule } from '../../engine';
import type { Late } from './late';
import type { Kernel } from './types';

/**
 * Step 7 of the M3 breakdown §2.5 (package X, L07): token accounting over the context tables and
 * the `chat.slashCommands` facade over the engine's conversations (late: the engine is built
 * after this step). Every conversation runs the native runtime until CLI runtimes land (M6).
 *
 * Not wired here yet, each waiting for its producer (reported by package X):
 * - the assembler (`context.assembler(ports)`): S's `RunsRead`/`MessagesRead`/`TurnContextStore`,
 *   T's `ContextTools` and `Envelope`, G's `VisibleClasses` arrive in later steps; N builds it at
 *   step 9 with those ports;
 * - `context.estimator` for the ledger: `buildUsage` (step 3, frozen) takes no estimator yet.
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
