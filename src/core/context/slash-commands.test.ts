import { describe, expect, it } from 'vitest';
import { SlashCommandSchema } from '@koda/contracts/entities/context';
import { RUNTIME_KINDS } from '@koda/contracts/entities/runtime';
import { isKodaError } from '../kernel';
import { createSlashCommands, slashCommandsFor } from './slash-commands';

const CNV = 'cnv_01JM0CK0000000000000000001';

describe('chat.slashCommands (L07 §5.10)', () => {
  it('lists the commands of a native conversation, with message-key descriptions', () => {
    const facade = createSlashCommands({
      conversations: { get: (id) => (id === CNV ? { id, runtime: 'native' } : undefined) },
    });
    const commands = facade.slashCommands({ conversationId: CNV });
    expect(commands.map((c) => c.name)).toEqual([
      '/clear',
      '/compact',
      '/remember',
      '/model',
      '/fork',
      '/plan',
      '/export',
      '/help',
    ]);
    for (const command of commands) {
      expect(SlashCommandSchema.parse(command)).toEqual(command);
      expect(command.description).toBe(`chat.slash.${command.id}`);
    }
  });

  it('L07 AC 20: hides compact on runtimes without support', () => {
    for (const runtime of RUNTIME_KINDS) {
      expect(slashCommandsFor(runtime).some((c) => c.id === 'compact')).toBe(runtime === 'native');
      expect(slashCommandsFor(runtime, true).some((c) => c.id === 'compact')).toBe(true);
    }
  });

  it('fails conversation.not_found for an unknown conversation', () => {
    const facade = createSlashCommands({ conversations: { get: () => undefined } });
    try {
      facade.slashCommands({ conversationId: CNV });
      expect.unreachable();
    } catch (error) {
      expect(isKodaError(error) && error.code).toBe('conversation.not_found');
    }
  });
});
