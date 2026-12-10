import type { Message, SlashCommand } from '@/domain';
import { showcaseMessages } from './chat-showcase';

/** Owned by features/chat. Messages keyed by conversation id. */
export const messagesByConversation: Record<string, Message[]> = {
  'dm-rune': showcaseMessages,
};

export const slashCommands: SlashCommand[] = [];
