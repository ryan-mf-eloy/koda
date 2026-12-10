import { useTranslation } from 'react-i18next';
import type { AgentMood } from '@/domain';
import { useChatStore } from '../model';
import { useChat } from '../chat-context';

/** The agent's mood and status line, live while it replies here. */
export function useLiveStatus(): { mood: AgentMood; line?: string; live: boolean } {
  const { t } = useTranslation('chat');
  const { conversation, lead, agentById } = useChat();
  const chat = useChatStore((state) => state.chats[conversation.id]);
  const phase = chat?.phase ?? 'idle';
  const active = agentById(chat?.activeAgentId) ?? lead;
  if (phase === 'thinking')
    return { mood: 'thinking', line: t('status.thinking', { name: active?.name }), live: true };
  if (phase === 'working') {
    const work = chat?.messages.at(-1)?.blocks.find((block) => block.type === 'work');
    const call = work?.type === 'work' ? work.calls.at(-1) : undefined;
    return {
      mood: 'working',
      line: call ? `${call.label} ${call.target ?? ''}`.trim() : t('status.working'),
      live: true,
    };
  }
  if (phase === 'streaming')
    return { mood: 'speaking', line: t('status.replying', { name: active?.name }), live: true };
  return { mood: lead?.mood ?? 'idle', line: lead?.activity, live: false };
}
