import { Link } from 'react-router';
import { Mic, Square, Settings2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { IconButton } from '@/design-system/primitives';
import type { Dictation } from './use-dictation';
import { cn } from '@/shared/lib/cn';
import { stopRun, updateComposer, useChatStore } from '../model';
import { useChat } from '../chat-context';
import { ContextUsageButton } from '../context/ContextUsageButton';
import { AddMenu } from './AddMenu';
import { ModelPicker } from './ModelPicker';
import { PermissionMenu } from './PermissionMenu';
import { SendButton } from './SendButton';

export interface ComposerToolbarProps {
  voice: Dictation;
  onAttach: (files: readonly File[]) => void;
  onMcp?: () => void;
  onPick: () => void;
  onReference: (item: string) => void;
  onAddLink: () => void;
  sendMode: 'send' | 'queue' | 'stop';
  canSend: boolean;
  switching: boolean;
  onModelChange: (modelId: string) => void;
  onSend: () => void;
  sendKbd: string[];
}

/** Bottom row of the composer: + and permissions on the left; model, context, voice and send on the right. */
export function ComposerToolbar(props: ComposerToolbarProps) {
  const { t } = useTranslation('chat');
  const { conversation } = useChat();
  const id = conversation.id;
  const settings = useChatStore((state) => state.chats[id]?.composer);
  const { voice } = props;
  const recording = !!voice.recording;
  if (!settings) return null;

  return (
    <div className="@container flex min-w-0 items-center gap-1 px-1.5 pb-1.5">
      <AddMenu
        disabled={props.switching}
        onReference={props.onReference}
        onMcp={props.onMcp}
        onPick={props.onPick}
        onAttach={props.onAttach}
        onAddLink={props.onAddLink}
      />
      <PermissionMenu
        switching={props.switching}
        value={settings.permissionMode}
        onChange={(permissionMode) => void updateComposer(id, { permissionMode })}
      />
      <div className="min-w-0 flex-1" />
      <ModelPicker
        modelId={settings.modelId}
        effort={settings.effort}
        onModelChange={props.onModelChange}
        disabled={props.switching}
        onEffortChange={(effort) => void updateComposer(id, { effort })}
      />
      <ContextUsageButton />
      <IconButton
        label={
          recording
            ? t('composer.stopRecording')
            : voice.available && voice.supported
              ? t('composer.voice')
              : t(voice.available ? 'dictation.unsupported' : 'dictation.off')
        }
        disabled={!recording && (props.switching || !voice.available || !voice.supported)}
        onClick={voice.toggle}
        active={recording}
        className={cn(recording && 'text-danger hover:text-danger')}
      >
        {recording ? (
          <Square strokeWidth={0} className="size-3 fill-current" />
        ) : (
          <Mic strokeWidth={1.75} />
        )}
      </IconButton>
      {!voice.available ? (
        <Link
          to="/settings/providers"
          className="rounded-sm p-1 text-fg-muted hover:text-fg"
          title={t('dictation.connect')}
          aria-label={t('dictation.connect')}
        >
          <Settings2 className="size-4" />
        </Link>
      ) : null}
      <SendButton
        mode={props.sendMode}
        disabled={!props.canSend}
        onSend={props.onSend}
        onStop={() => void stopRun(id)}
        kbd={props.sendKbd}
      />
    </div>
  );
}
