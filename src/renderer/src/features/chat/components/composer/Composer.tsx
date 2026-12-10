import { Upload } from 'lucide-react';
import {
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
} from 'react';
import { useTranslation } from 'react-i18next';
import { Presence } from '@/design-system/motion';
import { Textarea } from '@/design-system/primitives';
import { cn } from '@/shared/lib/cn';
import { platform } from '@/shared/lib/platform';
import { usePreferences } from '@/shared/preferences';
import {
  canonicalMentions,
  deleteMention,
  mentionedAgents,
  splitMentions,
  pastedFiles,
  revokeAttachmentUrls,
  useChatStore,
  voiceTranscript,
  type Attachment,
} from '../model';
import { useChat } from '../chat-context';
import { attachFiles } from './AddMenu';
import { ComposerAttachments } from './ComposerAttachments';
import { ComposerMenu } from './ComposerMenu';
import { ComposerToolbar } from './ComposerToolbar';
import { MentionMirror } from './MentionMirror';
import { RecordingBar } from './RecordingBar';
import { ReplyingTo } from './ReplyingTo';
import { useComposerMenu } from './use-composer-menu';

export const composerInputId = (conversationId: string) => `composer-${conversationId}`;

export interface ComposerProps {
  /** Up-arrow in an empty composer moves focus to the pending request card. */
  onFocusPending?: () => boolean;
}

/** The message box: text, attachments, @ and / menus, voice, model and send. */
export function Composer({ onFocusPending }: ComposerProps) {
  const { t } = useTranslation('chat');
  const { conversation, lead, replyTo, agents, members } = useChat();
  const id = conversation.id;
  const draft = useChatStore((state) => state.chats[id]?.draft ?? '');
  const busy = useChatStore((state) => (state.chats[id]?.phase ?? 'idle') !== 'idle');
  const replyToId = useChatStore((state) => state.chats[id]?.replyToId);
  const sendWith = usePreferences((state) => state.sendWith);
  const [caret, setCaret] = useState(0);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [recording, setRecording] = useState(false);
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const menu = useComposerMenu(draft, caret);
  const store = useChatStore.getState;

  const setText = (text: string, nextCaret?: number) => {
    store().setDraft(id, text);
    if (nextCaret === undefined) return;
    setCaret(nextCaret);
    requestAnimationFrame(() => input.current?.setSelectionRange(nextCaret, nextCaret));
  };
  const attach = (more: Attachment[]) => setAttachments((current) => [...current, ...more]);
  const remove = (index: number) =>
    setAttachments((current) => {
      revokeAttachmentUrls(current.slice(index, index + 1), URL.revokeObjectURL);
      return current.filter((_, i) => i !== index);
    });
  const canSend = draft.trim() !== '' || attachments.length > 0;
  const segments = splitMentions(draft, agents);
  const hasMentions = segments.some((segment) => segment.kind === 'mention');

  // Unsent previews are released with the composer; sent ones now belong to their message.
  const unsent = useRef(attachments);
  useEffect(() => {
    unsent.current = attachments;
  }, [attachments]);
  useEffect(() => () => revokeAttachmentUrls(unsent.current, URL.revokeObjectURL), []);

  const submit = () => {
    if (!canSend) return;
    const memberIds = new Set(members.map((agent) => agent.id));
    const bringIn = mentionedAgents(draft, agents)
      .filter((agent) => !memberIds.has(agent.id))
      .map((agent) => agent.id);
    store().send(id, { text: draft, attachments, replyToId, bringIn }, replyTo(draft));
    setText('', 0);
    setAttachments([]);
    store().setReplyTo(id, undefined);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (menu.onKeyDown(event, (next) => setText(next.text, next.caret))) return;
    const field = event.currentTarget;
    if (
      (event.key === 'Backspace' || event.key === 'Delete') &&
      !event.altKey &&
      !event.metaKey &&
      !event.ctrlKey &&
      field.selectionStart === field.selectionEnd
    ) {
      const next = deleteMention(draft, field.selectionStart, event.key, agents);
      if (next) {
        event.preventDefault();
        setText(next.text, next.caret);
        return;
      }
    }
    const mod = platform === 'mac' ? event.metaKey : event.ctrlKey;
    const sends = sendWith === 'enter' ? !event.shiftKey && !mod : mod;
    if (event.key === 'Enter' && !event.nativeEvent.isComposing && sends) {
      event.preventDefault();
      submit();
    } else if (event.key === 'ArrowUp' && draft === '' && onFocusPending?.()) {
      event.preventDefault();
    } else if (event.key === 'Escape') {
      if (replyToId) store().setReplyTo(id, undefined);
      else if (busy) store().stop(id);
    }
  };

  const onPaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const files = pastedFiles(event.clipboardData);
    if (files.length === 0) return;
    event.preventDefault();
    attach(attachFiles(files));
  };
  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    if (event.dataTransfer.files.length) attach(attachFiles(event.dataTransfer.files));
  };

  const toggleRecording = () => {
    if (recording)
      setText(
        draft ? `${draft} ${voiceTranscript}` : voiceTranscript,
        (draft ? draft.length + 1 : 0) + voiceTranscript.length,
      );
    setRecording(!recording);
    requestAnimationFrame(() => input.current?.focus());
  };

  const placeholder =
    conversation.kind === 'channel'
      ? t('composer.placeholderChannel', { name: conversation.title })
      : conversation.kind === 'session'
        ? t('composer.placeholderSession')
        : t('composer.placeholderDm', { name: lead?.name ?? conversation.title });

  const menuId = `${composerInputId(id)}-menu`;

  return (
    <div
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes('Files')) return;
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={onDrop}
      className={cn(
        'relative rounded-2xl border border-line-strong bg-surface shadow-md transition-[border-color,box-shadow] duration-(--duration-fast)',
        'focus-within:border-ring',
      )}
    >
      <Presence>
        {menu.open && menu.kind ? (
          <ComposerMenu
            id={menuId}
            kind={menu.kind}
            entries={menu.entries}
            activeIndex={menu.activeIndex}
            onHover={menu.setActiveIndex}
            onChoose={(entry) => {
              const next = menu.choose(entry);
              if (next) setText(next.text, next.caret);
              input.current?.focus();
            }}
          />
        ) : null}
      </Presence>
      <ReplyingTo />
      {attachments.length ? (
        <ComposerAttachments attachments={attachments} onRemove={remove} />
      ) : null}
      <div className="relative px-3.5 pt-3 pb-1">
        {recording ? (
          <RecordingBar onCancel={() => setRecording(false)} />
        ) : (
          <div className="relative">
            {hasMentions ? (
              <MentionMirror segments={segments} input={input} className="text-base" />
            ) : null}
            <Textarea
              ref={input}
              id={composerInputId(id)}
              autoGrow
              minRows={2}
              maxRows={10}
              value={draft}
              placeholder={placeholder}
              aria-label={placeholder}
              role="combobox"
              aria-expanded={menu.open}
              aria-controls={menu.open ? menuId : undefined}
              aria-activedescendant={menu.open ? `${menuId}-${menu.activeIndex}` : undefined}
              aria-autocomplete="list"
              onChange={(event) => {
                store().setDraft(id, canonicalMentions(event.target.value, agents));
                setCaret(event.target.selectionStart);
              }}
              onSelect={(event) => setCaret(event.currentTarget.selectionStart)}
              onKeyDown={onKeyDown}
              onPaste={onPaste}
              className={cn(
                'relative rounded-none border-0 bg-transparent p-0 text-base shadow-none hover:border-0 focus-visible:border-0 focus-visible:ring-0',
                hasMentions && 'text-transparent caret-fg',
              )}
            />
          </div>
        )}
      </div>
      <ComposerToolbar
        recording={recording}
        onToggleRecording={toggleRecording}
        onAttach={attach}
        onAddLink={() =>
          setText(draft ? `${draft} https://` : 'https://', (draft ? draft.length + 1 : 0) + 8)
        }
        sendMode={busy ? (canSend ? 'queue' : 'stop') : 'send'}
        canSend={canSend}
        onSend={submit}
        sendKbd={sendWith === 'enter' ? ['enter'] : ['mod', 'enter']}
      />
      {dragging ? (
        <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-info-line bg-info-soft text-sm font-medium text-info">
          <Upload strokeWidth={1.75} className="size-4" />
          {t('composer.dropFiles')}
        </div>
      ) : null}
    </div>
  );
}
