import { Copy, CornerUpLeft, Link2, MoreHorizontal, RotateCcw, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { IconButton, Menu, MenuItem, MenuSeparator, toast } from '@/design-system/primitives';
import type { Message } from '@/domain';
import { cn } from '@/shared/lib/cn';
import { messageText } from '../model';
import { useChatStore } from '../model';
import { useChat } from '../chat-context';
import { ReactionPicker } from './ReactionPicker';

export interface MessageToolbarProps {
  message: Message;
}

/** Floating actions at a message's top right: Reply, React, Copy, Retry (agents), more. */
export function MessageToolbar({ message }: MessageToolbarProps) {
  const { t } = useTranslation('chat');
  const { conversation, replyTo } = useChat();
  const [pinnedOpen, setPinnedOpen] = useState(0);
  const phase = useChatStore((state) => state.chats[conversation.id]?.phase);
  const store = useChatStore.getState;
  const isAgent = message.author.kind === 'agent';
  const id = conversation.id;

  const track = (open: boolean) => setPinnedOpen((count) => Math.max(0, count + (open ? 1 : -1)));

  const copy = () => {
    void navigator.clipboard?.writeText(messageText(message));
    toast({ title: t('toolbar.copied'), tone: 'success', duration: 1800 });
  };

  const retry = () => {
    const messages = store().chats[id]?.messages ?? [];
    const index = messages.findIndex((m) => m.id === message.id);
    const prompt = messages
      .slice(0, index)
      .reverse()
      .find((m) => m.author.kind === 'user');
    const script = replyTo(prompt ? messageText(prompt) : '');
    store().retry(id, message.id, {
      ...script,
      agentId: message.author.kind === 'agent' ? message.author.agentId : script.agentId,
    });
  };

  return (
    <div
      className={cn(
        'absolute -top-3.5 right-1 z-10 flex items-center gap-0.5 rounded-md bg-overlay p-0.5 shadow-md',
        'pointer-events-none opacity-0 transition-opacity duration-(--duration-fast)',
        'group-focus-within/message:pointer-events-auto group-focus-within/message:opacity-100 group-hover/message:pointer-events-auto group-hover/message:opacity-100',
        pinnedOpen > 0 && 'pointer-events-auto opacity-100',
      )}
    >
      <IconButton
        label={t('toolbar.reply')}
        size="sm"
        onClick={() => store().setReplyTo(id, message.id)}
      >
        <CornerUpLeft strokeWidth={1.75} />
      </IconButton>
      <ReactionPicker
        onPick={(emoji) => store().toggleReaction(id, message.id, emoji)}
        onOpenChange={track}
      />
      <IconButton label={t('common:actions.copy')} size="sm" onClick={copy}>
        <Copy strokeWidth={1.75} />
      </IconButton>
      {isAgent ? (
        <IconButton
          label={t('common:actions.retry')}
          size="sm"
          onClick={retry}
          disabled={phase !== 'idle'}
        >
          <RotateCcw strokeWidth={1.75} />
        </IconButton>
      ) : null}
      <Menu
        align="end"
        onOpenChange={track}
        trigger={
          <IconButton label={t('common:actions.more')} size="sm">
            <MoreHorizontal strokeWidth={1.75} />
          </IconButton>
        }
      >
        <MenuItem
          icon={<Link2 strokeWidth={1.75} />}
          onSelect={() => {
            void navigator.clipboard?.writeText(`koda://chat/${id}/${message.id}`);
            toast({ title: t('toolbar.linkCopied'), duration: 1800 });
          }}
        >
          {t('toolbar.copyLink')}
        </MenuItem>
        <MenuSeparator />
        <MenuItem
          icon={<Trash2 strokeWidth={1.75} />}
          tone="danger"
          onSelect={() => store().deleteMessage(id, message.id)}
        >
          {t('toolbar.delete')}
        </MenuItem>
      </Menu>
    </div>
  );
}
