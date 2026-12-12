import {
  Copy,
  CornerUpLeft,
  Ellipsis,
  GitFork,
  History,
  Link2,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import {
  ConfirmDialog,
  IconButton,
  Menu,
  MenuItem,
  MenuSeparator,
  toast,
} from '@/design-system/primitives';
import type { Message } from '@/domain';
import { ON_MOCK_CORE } from '@/services';
import { cn } from '@/shared/lib/cn';
import {
  deleteMessage,
  forkFrom,
  messageText,
  reactTo,
  retryMessage,
  rewindTo,
  useChatStore,
} from '../model';
import { useChat } from '../chat-context';
import { ReactionPicker } from './ReactionPicker';

export interface MessageToolbarProps {
  message: Message;
}

/** Floating actions at a message's top right: Reply, React, Copy, Retry (agents), more. */
export function MessageToolbar({ message }: MessageToolbarProps) {
  const { t } = useTranslation('chat');
  const { conversation } = useChat();
  const [pinnedOpen, setPinnedOpen] = useState(0);
  const navigate = useNavigate();
  const busy = useChatStore((state) => state.chats[conversation.id]?.busy ?? false);
  const isLast = useChatStore(
    (state) => state.chats[conversation.id]?.messages.at(-1)?.id === message.id,
  );
  const [confirm, setConfirm] = useState<'retry' | 'rewind' | null>(null);
  const store = useChatStore.getState;
  const isAgent = message.author.kind === 'agent';
  const id = conversation.id;

  const track = (open: boolean) => setPinnedOpen((count) => Math.max(0, count + (open ? 1 : -1)));

  const copy = () => {
    void navigator.clipboard?.writeText(messageText(message));
    toast({ title: t('toolbar.copied'), tone: 'success', duration: 1800 });
  };

  return (
    <div
      className={cn(
        'absolute -top-4 right-2 z-10 flex items-center rounded-lg bg-overlay p-0.5 shadow-md',
        'pointer-events-none opacity-0 transition-opacity duration-(--duration-fast)',
        'group-focus-within/message:pointer-events-auto group-focus-within/message:opacity-100 group-hover/message:pointer-events-auto group-hover/message:opacity-100',
        pinnedOpen > 0 && 'pointer-events-auto opacity-100',
      )}
    >
      <IconButton
        label={t('toolbar.reply')}
        size="xs"
        onClick={() => store().setReplyTo(id, message.id)}
      >
        <CornerUpLeft strokeWidth={1.75} />
      </IconButton>
      <ReactionPicker
        onPick={(emoji) => {
          const mine = message.reactions?.find((reaction) => reaction.emoji === emoji)?.mine;
          void reactTo(message.id, emoji, !mine);
        }}
        onOpenChange={track}
      />
      <IconButton label={t('common:actions.copy')} size="xs" onClick={copy}>
        <Copy strokeWidth={1.75} />
      </IconButton>
      {isAgent ? (
        <IconButton
          label={t('common:actions.retry')}
          size="xs"
          onClick={() => (isLast ? void retryMessage(message.id) : setConfirm('retry'))}
          disabled={busy}
        >
          <RotateCcw strokeWidth={1.75} />
        </IconButton>
      ) : null}
      <Menu
        align="end"
        onOpenChange={track}
        trigger={
          <IconButton label={t('common:actions.more')} size="xs">
            <Ellipsis strokeWidth={1.75} />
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
        {/* Fork and rewind are the Core's (L06 §5.6): the web demo's mock serves neither. */}
        {ON_MOCK_CORE ? null : (
          <>
            <MenuItem
              icon={<GitFork strokeWidth={1.75} />}
              onSelect={() =>
                void forkFrom(message.id).then((forked) => forked && navigate(`/chat/${forked}`))
              }
            >
              {t('toolbar.fork')}
            </MenuItem>
            <MenuItem icon={<History strokeWidth={1.75} />} onSelect={() => setConfirm('rewind')}>
              {t('toolbar.rewind')}
            </MenuItem>
          </>
        )}
        <MenuSeparator />
        <MenuItem
          icon={<Trash2 strokeWidth={1.75} />}
          tone="danger"
          onSelect={() => void deleteMessage(message.id)}
        >
          {t('toolbar.delete')}
        </MenuItem>
      </Menu>
      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={t(confirm === 'rewind' ? 'toolbar.rewindTitle' : 'toolbar.retryTitle')}
        description={t(
          confirm === 'rewind' ? 'toolbar.rewindDescription' : 'toolbar.retryDescription',
        )}
        confirmLabel={t(confirm === 'rewind' ? 'toolbar.rewind' : 'common:actions.retry')}
        cancelLabel={t('common:actions.cancel')}
        tone="neutral"
        onConfirm={() => {
          if (confirm === 'rewind') void rewindTo(id, message.id, 'keep');
          else void retryMessage(message.id);
        }}
      />
    </div>
  );
}
