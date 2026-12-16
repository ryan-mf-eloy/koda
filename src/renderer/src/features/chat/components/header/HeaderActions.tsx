import { Download, Link2, Ellipsis, Pin, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ConfirmDialog,
  IconButton,
  Menu,
  MenuItem,
  MenuSeparator,
  toast,
} from '@/design-system/primitives';
import { coreEntityId, ON_MOCK_CORE } from '@/services';
import { clearConversation, exportConversation, setPinned as pinConversation } from '../model';
import { useChat } from '../chat-context';
import { ConversationSearch } from './ConversationSearch';
import { MembersPopover } from './MembersPopover';

/** Right side of the header: members (channels), search, pin and more. */
export function HeaderActions() {
  const { t } = useTranslation('chat');
  const { conversation } = useChat();
  const [pinned, setPinnedLocal] = useState(conversation.pinned ?? false);
  const [confirmClear, setConfirmClear] = useState(false);
  const name = conversation.kind === 'channel' ? `#${conversation.title}` : conversation.title;

  return (
    <div className="flex shrink-0 items-center gap-0.5">
      {conversation.kind === 'channel' ? <MembersPopover /> : null}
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
      <Menu
        align="end"
        trigger={
          <IconButton label={t('common:actions.more')}>
            <Ellipsis strokeWidth={1.75} />
          </IconButton>
        }
      >
        <MenuItem
          icon={<Link2 strokeWidth={1.75} />}
          onSelect={() => {
            void navigator.clipboard?.writeText(
              `koda://chat/${coreEntityId('cnv', conversation.id)}`,
            );
            toast({ title: t('toolbar.linkCopied'), duration: 1800 });
          }}
        >
          {t('header.copyLink')}
        </MenuItem>
        <MenuItem
          icon={<Download strokeWidth={1.75} />}
          onSelect={() => {
            // The mock Core serves no export: the web demo keeps its confirmation.
            if (ON_MOCK_CORE) {
              toast({ title: t('header.exported', { name }), tone: 'success' });
              return;
            }
            void exportConversation(conversation.id).then((path) => {
              if (path) toast({ title: t('header.exportedTo', { path }), tone: 'success' });
            });
          }}
        >
          {t('header.export')}
        </MenuItem>
        <MenuSeparator />
        <MenuItem
          icon={<Trash2 strokeWidth={1.75} />}
          tone="danger"
          onSelect={() => setConfirmClear(true)}
        >
          {t('header.clear')}
        </MenuItem>
      </Menu>
      <ConfirmDialog
        open={confirmClear}
        onOpenChange={setConfirmClear}
        title={t('header.clearTitle', { name })}
        description={t('header.clearDescription')}
        confirmLabel={t('header.clear')}
        cancelLabel={t('common:actions.cancel')}
        tone="danger"
        onConfirm={() => void clearConversation(conversation.id)}
      />
    </div>
  );
}
