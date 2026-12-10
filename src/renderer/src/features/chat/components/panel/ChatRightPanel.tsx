import { AgentHomePanel } from '@/features/agents';
import { RightPanelContent } from '@/shared/layout';
import { useChat } from '../chat-context';
import { ChannelPanel } from './ChannelPanel';
import { SessionPanel } from './SessionPanel';

/** Contextual side panel: the agent's Home for a dm, members + files for a channel, changes for a session. */
export function ChatRightPanel() {
  const { conversation, lead } = useChat();
  return (
    <RightPanelContent>
      {conversation.kind === 'dm' && lead ? <AgentHomePanel agentId={lead.id} /> : null}
      {conversation.kind === 'channel' ? <ChannelPanel /> : null}
      {conversation.kind === 'session' ? <SessionPanel /> : null}
    </RightPanelContent>
  );
}
