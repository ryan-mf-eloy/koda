import {
  SessionWarning,
  RuntimeGuarantee,
  useRuntimePolicy,
  type RuntimeTarget,
} from '@/features/providers';
import { useChatTarget } from '../use-chat-target';
import { useChat } from '../chat-context';
import { ChannelTitle } from './ChannelTitle';
import { DmTitle } from './DmTitle';
import { HeaderActions } from './HeaderActions';
import { SessionTitle } from './SessionTitle';

/** 48px header: who or what the conversation is with, live status, and actions. */
export function ChatHeader() {
  const { conversation } = useChat();
  const target = useChatTarget();
  return (
    <header className="flex h-12 shrink-0 items-center gap-3 border-b border-line pr-3 pl-5">
      <div className="@container flex min-w-0 flex-1 items-center gap-2.5">
        {conversation.kind === 'dm' ? <DmTitle /> : null}
        {conversation.kind === 'channel' ? <ChannelTitle /> : null}
        {conversation.kind === 'session' ? <SessionTitle /> : null}
        {target && <ChatGuarantee target={target} />}
        <SessionWarning
          conversationId={conversation.id}
          sessionId={target?.sessionId}
          header={conversation}
        />
      </div>
      <HeaderActions />
    </header>
  );
}

function ChatGuarantee({ target }: { target: RuntimeTarget }) {
  const policy = useRuntimePolicy(target);
  return <RuntimeGuarantee policy={policy} compact />;
}
