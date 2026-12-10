import { openArtifact } from '@/features/agents';
import type { Artifact, MessageAttachment } from '@/domain';
import { useChat } from '../chat-context';
import { attachmentArtifact } from './attachment-artifact';

export interface SharedFileRef {
  /** Unique within the conversation (becomes the artifact id). */
  id: string;
  attachment: MessageAttachment;
  at: string;
}

/**
 * Opens shared files in the artifact viewer, browsing the given list with prev/next. The returned
 * function gives undefined for a file the viewer cannot show.
 */
export function useOpenFile(files: SharedFileRef[]) {
  const { conversation } = useChat();
  const label = conversation.kind === 'channel' ? `#${conversation.title}` : conversation.title;
  const toArtifact = (file: SharedFileRef) =>
    attachmentArtifact(
      file.attachment,
      { conversationId: conversation.id, label, at: file.at },
      file.id,
    );
  return (file: SharedFileRef): (() => void) | undefined => {
    const artifact = toArtifact(file);
    if (!artifact) return undefined;
    return () => {
      const all = files.map(toArtifact).filter((item): item is Artifact => Boolean(item));
      openArtifact(artifact, all);
    };
  };
}
