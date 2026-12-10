import { Mic, Square } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { IconButton } from '@/design-system/primitives';
import { cn } from '@/shared/lib/cn';
import { useChatStore, type Attachment } from '../model';
import { useChat } from '../chat-context';
import { ContextUsageButton } from '../context/ContextUsageButton';
import { AddMenu } from './AddMenu';
import { ModelPicker } from './ModelPicker';
import { PermissionMenu } from './PermissionMenu';
import { SendButton } from './SendButton';

export interface ComposerToolbarProps {
  recording: boolean;
  onToggleRecording: () => void;
  onAttach: (attachments: Attachment[]) => void;
  onAddLink: () => void;
  sendMode: 'send' | 'queue' | 'stop';
  canSend: boolean;
  onSend: () => void;
  sendKbd: string[];
}

/** Bottom row of the composer: + and permissions on the left; model, context, voice and send on the right. */
export function ComposerToolbar(props: ComposerToolbarProps) {
  const { t } = useTranslation('chat');
  const { conversation } = useChat();
  const id = conversation.id;
  const settings = useChatStore((state) => state.chats[id]?.composer);
  const setComposer = useChatStore((state) => state.setComposer);
  const stop = useChatStore((state) => state.stop);
  if (!settings) return null;

  return (
    <div className="@container flex min-w-0 items-center gap-1 px-1.5 pb-1.5">
      <AddMenu onAttach={props.onAttach} onAddLink={props.onAddLink} />
      <PermissionMenu
        value={settings.permissionMode}
        onChange={(permissionMode) => setComposer(id, { permissionMode })}
      />
      <div className="min-w-0 flex-1" />
      <ModelPicker
        modelId={settings.modelId}
        effort={settings.effort}
        onModelChange={(modelId) => setComposer(id, { modelId })}
        onEffortChange={(effort) => setComposer(id, { effort })}
      />
      <ContextUsageButton />
      <IconButton
        label={props.recording ? t('composer.stopRecording') : t('composer.voice')}
        onClick={props.onToggleRecording}
        active={props.recording}
        className={cn(props.recording && 'text-danger hover:text-danger')}
      >
        {props.recording ? (
          <Square strokeWidth={0} className="size-3 fill-current" />
        ) : (
          <Mic strokeWidth={1.75} />
        )}
      </IconButton>
      <SendButton
        mode={props.sendMode}
        disabled={!props.canSend}
        onSend={props.onSend}
        onStop={() => stop(id)}
        kbd={props.sendKbd}
      />
    </div>
  );
}
