import { SlashCommandSchema, type SlashCommandEntity } from '@koda/contracts/entities/context';
import type { RuntimeKind } from '@koda/contracts/entities/runtime';
import { KodaError } from '../kernel';
import type { ContextFacade, ConversationsRead } from './ports';

/**
 * `chat.slashCommands({ conversationId })` (L07 §3.1, §5.10): the commands the conversation's
 * runtime supports, then the agent's user-invocable skills (L12, none before M4), then the
 * commands a CLI runtime advertises (L05, M6). At M3 (R105) `/compact` is absent (compaction is
 * M4); `/remember` (L11), `/review` (L20) and `/task` (L17) arrive with their modules.
 * `description` is a message key (`chat.slash.<id>`), translated by the renderer.
 */

interface CommandRow {
  id: string;
  /** Runtimes that support it; `all` for every runtime (L07 §5.10 "Runtimes"). */
  runtimes: 'all' | readonly RuntimeKind[];
}

const COMMANDS: readonly CommandRow[] = [
  { id: 'clear', runtimes: 'all' },
  { id: 'compact', runtimes: ['native'] },
  { id: 'remember', runtimes: 'all' },
  { id: 'model', runtimes: 'all' },
  { id: 'fork', runtimes: 'all' },
  { id: 'plan', runtimes: 'all' },
  { id: 'export', runtimes: 'all' },
  { id: 'help', runtimes: 'all' },
];

export function slashCommandsFor(runtime: RuntimeKind, compact = false): SlashCommandEntity[] {
  return COMMANDS.filter(
    (c) => c.runtimes === 'all' || c.runtimes.includes(runtime) || (compact && c.id === 'compact'),
  ).map((c) =>
    SlashCommandSchema.parse({ id: c.id, name: `/${c.id}`, description: `chat.slash.${c.id}` }),
  );
}

export function createSlashCommands(deps: {
  conversations: ConversationsRead;
  supportsCompact?: (runtime: RuntimeKind) => boolean;
}): ContextFacade {
  return {
    slashCommands({ conversationId }) {
      const conversation = deps.conversations.get(conversationId);
      if (!conversation) throw new KodaError('conversation.not_found', { detail: conversationId });
      return slashCommandsFor(conversation.runtime, deps.supportsCompact?.(conversation.runtime));
    },
  };
}
