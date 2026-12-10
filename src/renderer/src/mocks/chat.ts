import type { Message, SlashCommand } from '@/domain';

/** Owned by features/chat. Messages keyed by conversation id. */
export const messagesByConversation: Record<string, Message[]> = {};

export const slashCommands: SlashCommand[] = [];
