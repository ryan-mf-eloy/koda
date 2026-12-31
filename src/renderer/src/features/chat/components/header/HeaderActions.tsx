import { Pin } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { IconButton } from '@/design-system/primitives';
import { setPinned as pinConversation } from '../model';
import { useChat } from '../chat-context';
import { JobsPopover } from '../jobs/JobsPopover';
import { ConversationMenu } from './ConversationMenu';
import { ConversationSearch } from './ConversationSearch';
import { MembersPopover } from './MembersPopover';

/** Right side of the header: members (channels), jobs, search, pin and the menu. */
export function HeaderActions() {
  const { t } = useTranslation('chat');
  const { conversation } = useChat();
  const [pinned, setPinnedLocal] = useState(conversation.pinned ?? false);

  return (
    <div className="flex shrink-0 items-center gap-0.5">
      {conversation.kind === 'channel' ? <MembersPopover /> : null}
      <JobsPopover />
      <ConversationSearch />
      <IconButton
        label={pinned ? t('header.unpin') : t('header.pin')}
        active={pinned}
        aria-pressed={pinned}
        onClick={() => {
          const next = !pinned;
          setPinnedLocal(next);
          void pinConversation(conversation.id, next).then((saved) => {
            if (!saved) setPinnedLocal(!next);
          });
        }}
      >
        <Pin strokeWidth={1.75} className={pinned ? 'fill-current' : undefined} />
      </IconButton>
      <ConversationMenu />
    </div>
  );
}
